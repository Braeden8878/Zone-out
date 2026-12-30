// Online play in the browser: the Multiplayer menu and lobby, the connection to the server, and
// playing a match the server runs.
//
// During an online match the browser doesn't run the game rules. It sends its keys and mouse to the
// server about 30 times a second, and draws the world from the server's updates (see netcode.js):
//   - your own character moves the moment you press a key (prediction). Each update says where the
//     server has you after your last input it played; your browser redoes the inputs after that one
//     from there, so the two only differ when something else moved you (a blast, a shove);
//   - everyone else is drawn a moment in the past, blended between two updates (interpolation), so
//     they move smoothly even when updates arrive unevenly. How far in the past follows your
//     connection: a steady one gets less delay;
//   - effects and sounds come from the server as events; hits, damage and pickups that are only
//     about you come only to you.

const ONLINE_SAVE = 'zoneOut.online';
const ONLINE_TOKEN = 'zoneOut.onlineToken';
const ONLINE_NAME = 'zoneOut.onlineName';

// ---- Connection and speed readout (press N in an online match) ----
// Everything a player needs to tell "my computer is slow" apart from "my connection is bad",
// measured over the last few seconds on their own computer.
const STATS_WINDOW = 5;

class NetStats {
  constructor() {
    this.frames = [];   // { at, gap, update, draw } in ms
    this.arrivals = []; // { at, bytes }
    this.pings = [];    // { at, ms }
    this.snaps = [];    // { at, size }
    this.starved = [];  // { at, out } one per frame: true when others had no newer update to blend to
  }

  trim(list, now, secs = STATS_WINDOW) {
    while (list.length && now - list[0].at > secs * 1000) list.shift();
  }

  frame(gap, update, draw) {
    const at = performance.now();
    this.frames.push({ at, gap, update, draw });
    this.trim(this.frames, at);
  }

  arrival(bytes) {
    const at = performance.now();
    this.arrivals.push({ at, bytes });
    this.trim(this.arrivals, at);
  }

  ping(ms) {
    const at = performance.now();
    this.pings.push({ at, ms });
    this.trim(this.pings, at);
  }

  snap(size) {
    const at = performance.now();
    this.snaps.push({ at, size });
    this.trim(this.snaps, at, 10);
  }

  starve(out) {
    const at = performance.now();
    this.starved.push({ at, out });
    this.trim(this.starved, at);
  }

  summary(tickRate) {
    const now = performance.now();
    for (const l of [this.frames, this.arrivals, this.pings, this.starved]) this.trim(l, now);
    this.trim(this.snaps, now, 10);
    const avg = (list, f) => list.length ? list.reduce((a, x) => a + f(x), 0) / list.length : 0;
    const secs = this.frames.length > 1 ? (now - this.frames[0].at) / 1000 : 0;
    const fps = secs > 0 ? this.frames.length / secs : 0;
    const slowest = this.frames.reduce((a, f) => Math.max(a, f.gap), 0);
    // How unevenly updates arrive: the spread of the gaps between them, and long silences.
    const gaps = [];
    for (let i = 1; i < this.arrivals.length; i++) gaps.push(this.arrivals[i].at - this.arrivals[i - 1].at);
    const expected = 1000 / (tickRate || NET.tickRate);
    const meanGap = gaps.length ? gaps.reduce((a, g) => a + g, 0) / gaps.length : 0;
    const uneven = gaps.length ? Math.sqrt(gaps.reduce((a, g) => a + (g - meanGap) ** 2, 0) / gaps.length) : 0;
    const stalls = gaps.filter(g => g > Math.max(expected * 3, 100)).length;
    const pingMs = this.pings.map(p => p.ms).sort((a, b) => a - b);
    const pct = k => pingMs.length ? pingMs[Math.min(pingMs.length - 1, Math.floor(pingMs.length * k))] : 0;
    const arrSecs = this.arrivals.length > 1 ? (now - this.arrivals[0].at) / 1000 : 0;
    return {
      fps, slowest,
      update: avg(this.frames, f => f.update),
      draw: avg(this.frames, f => f.draw),
      updatesPerSec: arrSecs > 0 ? this.arrivals.length / arrSecs : 0,
      expectedPerSec: 1000 / expected,
      uneven, stalls,
      ping: pct(0.5), pingLow: pct(0.1), pingHigh: pct(0.9),
      starved: this.starved.length ? this.starved.filter(s => s.out).length / this.starved.length : 0,
      snaps: this.snaps.length,
      kbps: arrSecs > 0 ? this.arrivals.reduce((a, x) => a + x.bytes, 0) / arrSecs / 1000 : 0,
    };
  }
}

class OnlineClient {
  constructor(game) {
    this.game = game;
    this.ws = null;
    this.connected = false;
    this.connecting = false;
    this.id = null;
    this.lobby = null;
    this.match = null;
    this.queue = [];
    this.stats = new NetStats();
    this.showStats = false;
    this.pendingOpen = null;
    this.autoRejoin = 0;
    this.saved = loadJson(ONLINE_SAVE, { name: '', server: '' });
    this.el = id => document.getElementById(id);
    this.bindUi();
    // Browsers slow a tab's frames right down when it isn't in front. Keep up with the server
    // anyway, so coming back to the tab doesn't mean replaying a backlog.
    this.lastUpdate = 0;
    // Reloaded the page while in a lobby or match: go straight back in.
    if (sessionStorage.getItem(ONLINE_TOKEN) && sessionStorage.getItem('zoneOut.onlineLobby')) {
      this.autoRejoin = 5;
      setTimeout(() => this.open(), 0);
    }
    setInterval(() => {
      const now = performance.now();
      if (!this.match || !this.game.net || now - this.lastUpdate < 250) return;
      this.game.update(Math.min(0.25, (now - this.lastUpdate) / 1000));
    }, 200);
  }

  // ---- Connection ----

  serverUrl() {
    let typed = (this.saved.server || '').trim().replace(/\/+$/, '');
    const secure = location.protocol === 'https:';
    if (typed) {
      if (/^https?:\/\//.test(typed)) typed = typed.replace(/^http/, 'ws');
      if (!/^wss?:\/\//.test(typed)) typed = `${secure ? 'wss' : 'ws'}://${typed}`;
      return /\/ws$/.test(typed) ? typed : `${typed}/ws`;
    }
    if (location.protocol.startsWith('http')) return `${secure ? 'wss' : 'ws'}://${location.host}/ws`;
    return `ws://localhost:${NET.defaultPort}/ws`;
  }

  connect(then) {
    if (this.connected) {
      if (then) then();
      return;
    }
    this.pendingOpen = then || null;
    if (this.connecting) return;
    this.connecting = true;
    this.setStatus('Connecting...');
    let ws;
    try {
      ws = new WebSocket(this.serverUrl());
    } catch (err) {
      this.connecting = false;
      this.setStatus(`Could not connect to ${this.serverUrl()}. Check the server address.`, true);
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.connecting = false;
      this.connected = true;
      this.hello();
      this.setStatus('Connected');
      const next = this.pendingOpen;
      this.pendingOpen = null;
      if (next) next();
    };
    ws.onmessage = e => {
      this.lastMessageAt = performance.now();
      if (this.match && typeof e.data === 'string' && e.data.startsWith('{"t":"s"')) this.stats.arrival(e.data.length);
      this.onMessage(e.data);
    };
    ws.onclose = () => {
      const was = this.connected;
      this.connected = false;
      this.connecting = false;
      this.ws = null;
      if (this.match) this.setStatus('Connection lost. Trying to reconnect...', true);
      else this.setStatus(was ? 'Disconnected from the server.' : `Could not reach a server at ${this.serverUrl()}.`, true);
      // In a match, keep trying: the server keeps your character for you.
      if (this.match || this.lobby || this.autoRejoin-- > 0) {
        clearTimeout(this.retry);
        this.retry = setTimeout(() => this.connect(), 1500);
      }
      this.render();
    };
  }

  hello() {
    const game = this.game;
    const skin = game.currentSkin();
    this.send({
      t: 'hello', protocol: NET.protocol, token: sessionStorage.getItem(ONLINE_TOKEN) || null,
      name: this.playerName(), color: skin.color, pattern: skin.pattern || null,
      cosmetics: game.playerCosmetics(), melee: Progress.equipped('melee') || null,
      character: Progress.character(),
    });
  }

  send(msg) {
    if (this.ws && this.connected) this.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }

  playerName() {
    const typed = (this.el('mp-name').value || this.saved.name || '').trim().slice(0, 16);
    return typed || 'Player';
  }

  onMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch (err) {
      return;
    }
    switch (msg.t) {
      case 'welcome':
        this.id = msg.id;
        sessionStorage.setItem(ONLINE_TOKEN, msg.token);
        break;
      case 'lobby':
        this.lobby = msg;
        sessionStorage.setItem('zoneOut.onlineLobby', msg.code);
        // The server has taken everyone back to the lobby: the results screen stays up until you
        // press Back to Lobby.
        if (msg.state === 'lobby' && this.match && this.match.ended) this.closeMatch(this.game.state === 'ended' ? 'results' : 'lobby');
        this.render();
        break;
      case 'left':
        this.lobby = null;
        sessionStorage.removeItem('zoneOut.onlineLobby');
        this.render();
        break;
      case 'error':
        this.setStatus(msg.text, true);
        if (this.game.state === 'playing' && this.match) this.game.toast(msg.text, '#ff8a8a');
        break;
      case 'start':
        this.startMatch(msg);
        break;
      case 'full':
      case 's':
        if (this.match) {
          msg.arrived = performance.now() / 1000;
          this.queue.push(msg);
          this.measurePing(msg);
        }
        break;
      case 'sv':
        if (this.match) this.match.server = msg;
        break;
      case 'end':
        this.onEnd(msg);
        break;
      case 'devAuth':
        this.game.devPanel.onAuth(msg);
        break;
      case 'devState': {
        // Your own cheat flags: only you are told (the speed boost is part of your prediction).
        const me = this.match && this.game.player;
        if (me && msg.flags) {
          me.devGod = !!msg.flags.god;
          me.devAmmo = !!msg.flags.ammo;
          me.devSpeed = !!msg.flags.speed;
        }
        break;
      }
      default:
    }
  }

  setStatus(text, bad = false) {
    const node = this.el('mp-status');
    node.textContent = text;
    node.classList.toggle('bad', bad);
  }

  // ---- The Multiplayer menu and lobby ----

  bindUi() {
    const name = this.el('mp-name');
    // This tab's own name first, so a refresh brings back the name you had in this tab.
    name.value = sessionStorage.getItem(ONLINE_NAME) || this.saved.name || '';
    name.addEventListener('change', () => {
      this.saved.name = name.value.trim().slice(0, 16);
      saveJson(ONLINE_SAVE, this.saved);
      sessionStorage.setItem(ONLINE_NAME, this.saved.name);
      if (this.connected) this.hello();
    });
    const server = this.el('mp-server');
    server.value = this.saved.server || '';
    server.addEventListener('change', () => {
      this.saved.server = server.value.trim();
      saveJson(ONLINE_SAVE, this.saved);
      if (this.ws) this.ws.close();
    });
    const code = this.el('mp-code');
    code.addEventListener('input', () => { code.value = code.value.toUpperCase().replace(/[^A-Z]/g, ''); });
    code.addEventListener('keydown', e => {
      if (e.key === 'Enter') this.handleAction('mp-join');
    });
    const map = this.el('mp-map');
    map.append(new Option('Random map', 'random'));
    for (const [id, theme] of Object.entries(MAP_THEMES)) map.append(new Option(`${theme.name} (${theme.label})`, id));
    map.addEventListener('change', () => this.send({ t: 'settings', map: map.value }));
  }

  open() {
    this.game.menus.show('multiplayer');
    this.render();
    this.connect(() => this.render());
  }

  // Menu buttons. Returns true when the button was an online one.
  handleAction(action, button) {
    const game = this.game;
    const inMatch = !!this.match;
    switch (action) {
      case 'mp-open':
        this.open();
        return true;
      case 'mp-back':
        if (this.lobby) this.leave();
        this.lobby = null;
        game.menus.show('menu');
        return true;
      case 'mp-create':
        this.saveName();
        this.connect(() => {
          this.hello();
          this.send({ t: 'create' });
        });
        return true;
      case 'mp-join': {
        const code = this.el('mp-code').value.trim().toUpperCase();
        if (code.length !== 4) {
          this.setStatus('Type the 4-letter code from your host.', true);
          return true;
        }
        this.saveName();
        this.connect(() => {
          this.hello();
          this.send({ t: 'join', code });
        });
        return true;
      }
      case 'mp-leave':
        this.leave();
        this.lobby = null;
        this.render();
        return true;
      case 'mp-ready': {
        const me = this.me();
        this.send({ t: 'ready', ready: !(me && me.ready) });
        return true;
      }
      case 'mp-start':
        if (this.lobby && this.lobby.state === 'playing') this.send({ t: 'resume' });
        else this.send({ t: 'start' });
        return true;
      case 'mp-set': {
        const key = button.dataset.key;
        const value = key === 'boss' || key === 'fair' ? button.dataset.value === 'on' : button.dataset.value;
        this.send({ t: 'settings', [key]: value });
        return true;
      }
      case 'mp-team':
        this.send({ t: 'team', team: Number(button.dataset.team) });
        return true;
      // Buttons from the single player screens that mean something else online.
      case 'again':
      case 'spectate-again':
        if (!inMatch && !this.afterMatch) return false;
        game.menus.closeLevelUp(true);
        this.closeMatch('lobby');
        return true;
      case 'main-menu':
      case 'quit':
        if (!inMatch && !this.afterMatch) return false;
        game.menus.closeLevelUp(true);
        this.leave();
        this.lobby = null;
        this.closeMatch('menu');
        return true;
      case 'spectate-results':
        if (!inMatch) return false;
        game.finishMatch(false);
        return true;
      case 'mp-end-match':
        if (!inMatch || !this.canEndMatch()) return false;
        this.send({ t: 'endMatch' });
        game.toast('Ending the match...', '#ffd23f');
        return true;
      default:
        return false;
    }
  }

  // The host may end the match early once every human player is out (bots can take ages).
  canEndMatch() {
    const m = this.match;
    if (!m || !m.info || !m.info.host || m.end || this.game.state === 'ended') return false;
    const humans = this.game.characters.filter(c => c.isPlayer);
    return humans.length > 0 && humans.every(c => !c.alive);
  }

  leave() {
    this.send({ t: 'leave' });
    sessionStorage.removeItem('zoneOut.onlineLobby');
  }

  saveName() {
    this.saved.name = this.playerName();
    saveJson(ONLINE_SAVE, this.saved);
    sessionStorage.setItem(ONLINE_NAME, this.saved.name);
  }

  me() {
    return this.lobby && this.lobby.players.find(p => p.id === this.id);
  }

  isHost() {
    return !!this.lobby && this.lobby.hostId === this.id;
  }

  render() {
    const lobby = this.lobby;
    this.el('mp-home').hidden = !!lobby;
    this.el('mp-lobby').hidden = !lobby;
    if (!lobby) return;
    const host = this.isHost();
    const me = this.me();
    this.el('mp-lobby-code').textContent = lobby.code;
    this.el('mp-count').textContent = `(${lobby.players.length}/${lobby.maxPlayers})`;
    this.game.menus.renderCharacters();
    const list = this.el('mp-player-list');
    list.textContent = '';
    for (const p of lobby.players) {
      const row = el('li', 'mp-player');
      if (p.id === this.id) row.classList.add('me');
      const dot = el('span', 'mp-dot');
      dot.style.background = p.color;
      row.append(dot, el('span', 'mp-player-name', p.name));
      const info = CHARACTERS[p.character];
      if (info) {
        const tag = el('span', 'mp-tag mp-char', info.name);
        tag.style.setProperty('--accent', info.color);
        row.append(tag);
      }
      if (lobby.teams) row.append(el('span', 'mp-tag', `Team ${p.team + 1}`));
      if (p.id === lobby.hostId) row.append(el('span', 'mp-tag mp-host', 'Host'));
      else row.append(el('span', `mp-tag ${p.ready ? 'mp-ready' : 'mp-waiting'}`, p.ready ? 'Ready' : 'Not ready'));
      if (!p.connected) row.append(el('span', 'mp-tag mp-waiting', 'Offline'));
      list.append(row);
    }
    // Team picker for Duos and Squads.
    const teamField = this.el('mp-team-field');
    teamField.hidden = !lobby.teams;
    const teams = this.el('mp-teams');
    teams.textContent = '';
    for (let t = 0; t < lobby.teams; t++) {
      const count = lobby.players.filter(p => p.team === t).length;
      const b = el('button', 'seg', `Team ${t + 1} (${count}/${lobby.teamSize})`);
      b.dataset.action = 'mp-team';
      b.dataset.team = t;
      b.classList.toggle('selected', !!me && me.team === t);
      teams.append(b);
    }
    // Settings: the host changes them, everyone sees them.
    const s = lobby.settings;
    for (const seg of this.el('mp-settings').querySelectorAll('[data-action="mp-set"]')) {
      const key = seg.dataset.key;
      const value = key === 'boss' || key === 'fair' ? (s[key] ? 'on' : 'off') : s[key];
      seg.classList.toggle('selected', seg.dataset.value === value);
      seg.disabled = !host;
    }
    const map = this.el('mp-map');
    map.value = s.map;
    map.disabled = !host;
    const mode = SQUAD_MODES[s.mode];
    const bots = mode.size > 1 ? mode.teams * mode.size : CONFIG.botCount + 1;
    const notes = [
      `${mode.desc}`,
      `${DIFFICULTIES[s.difficulty].desc}`,
      s.boss ? BOSS.desc : null,
      s.fair ? `Fair Traits: ${FAIR_TRAITS_NOTE.on}` : null,
      `Empty spots fill with bots: ${bots} players in all.`,
      host ? null : 'Only the host can change these.',
    ];
    this.el('mp-settings-note').textContent = notes.filter(Boolean).join(' ');
    const ready = this.el('mp-ready');
    ready.hidden = host || lobby.state === 'playing';
    ready.textContent = me && me.ready ? 'Not Ready' : 'Ready';
    ready.classList.toggle('btn-play', !(me && me.ready));
    ready.classList.toggle('btn-secondary', !!(me && me.ready));
    const start = this.el('mp-start');
    const waiting = lobby.players.filter(p => p.id !== lobby.hostId && !p.ready).length;
    if (lobby.state === 'playing') {
      start.hidden = false;
      start.disabled = false;
      start.textContent = 'Return to Match';
    } else {
      start.hidden = !host;
      start.disabled = waiting > 0;
      start.textContent = waiting > 0 ? `Waiting for ${waiting}...` : 'Start Match';
    }
    if (this.connected) this.setStatus(lobby.state === 'playing' ? 'A match is in progress.' : host ? 'You are the host. Start when everyone is ready.' : 'Waiting for the host to start.');
  }

  // Round trip time, measured as each update arrives: from sending an input to the first update
  // that includes it.
  measurePing(msg) {
    const m = this.match;
    if (msg.t !== 's' || !msg.ack || msg.ack === m.pingAck) return;
    const sent = m.sentAt.get(msg.ack);
    m.pingAck = msg.ack;
    if (sent === undefined) return;
    const rtt = Math.max(1, performance.now() - sent - (msg.h || 0));
    m.ping = m.ping === null ? rtt : m.ping + (rtt - m.ping) * 0.1;
    this.stats.ping(rtt);
  }

  // ---- Starting and leaving a match ----

  startMatch(info) {
    const game = this.game;
    this.queue = [];
    // Back after a dropped connection, still in the same match: keep the map, take a fresh state.
    const same = this.match;
    if (same && same.ready && same.info.seed === info.seed && same.info.themeId === info.themeId) {
      same.info = info;
      same.waiting = true;
      same.pred = null;
      same.sent = [];
      same.late = [];
      same.clock = null;
      this.decoder = new NetDecoder(game);
      this.setStatus('Connected');
      return;
    }
    this.match = {
      info, ready: false, ended: false, seq: 0, sent: [], acc: null, pred: null, smooth: { x: 0, y: 0 },
      late: [], clock: null, delay: NET.minDelay + 0.03, server: null,
      offset: null, lastTime: 0, lastSent: 0, inv: '', box: '', prev: null, end: null,
      shots: [], shot: { cool: 0, pending: [], buffered: -9, item: null }, acked: 0, sentAt: new Map(), ping: null,
      tickRate: info.tick || NET.tickRate,
    };
    this.stats = new NetStats();
    this.afterMatch = false;
    game.matchToken++;
    game.clearTransientState();
    game.state = 'loading';
    game.menus.showLoading(MAP_THEMES[info.themeId], info.seed);
    const token = game.matchToken;
    setTimeout(() => {
      if (token !== game.matchToken || !this.match || this.match.info !== info) return;
      this.setupWorld(info);
    }, 60);
  }

  // Builds the same map as the server (from the seed), then fills in everything else from the
  // server's state.
  setupWorld(info) {
    const game = this.game;
    game.forceMode = info.mode;
    game.forceBoss = false;
    game.forceModifier = info.modifier;
    game.setupMatch(info.themeId, info.difficulty, false, info.seed);
    delete game.forceMode;
    delete game.forceBoss;
    delete game.forceModifier;
    game.map.obstacles.forEach((ob, i) => { ob.netIndex = i; });
    game.mapChanges = [];
    game.net = this;
    this.decoder = new NetDecoder(game);
    this.match.ready = true;
    this.match.waiting = true;
    game.state = 'loading';
  }

  // The first full state has arrived: drop in.
  enterMatch() {
    const game = this.game;
    const m = this.match;
    m.waiting = false;
    game.player = this.decoder.ref('characters', m.info.you) || game.characters[0];
    game.focus = game.player;
    game.camera.snapTo(game.player.x, game.player.y);
    game.camera.setZoom(game.player.dropState ? 0.45 : 1, true);
    game.time = m.lastTime;
    game.lastLocation = null;
    if (m.resumed) {
      if (game.state === 'loading') game.state = 'playing';
    } else if (m.info.time > 5) {
      // Joining (or reloading into) a match that's already going.
      game.beginDrop();
      game.banner = null;
    } else {
      game.beginDrop();
    }
    m.resumed = true;
    m.prev = this.snapshotOfMe();
    this.setButtonLabels(true);
    // Dev cheats you had on carry into the new match (only if you've unlocked them).
    game.devPanel.sendFlags();
  }

  // Play Again means "back to the lobby" online.
  setButtonLabels(online) {
    for (const node of document.querySelectorAll('[data-action="again"], [data-action="spectate-again"]')) {
      node.textContent = online ? 'Back to Lobby' : 'Play Again';
    }
  }

  // Leaves the online match in this browser. `next` is where to go: 'lobby', 'menu', or
  // 'results' (stay on the results screen, whose buttons still lead back to the lobby).
  closeMatch(next) {
    const game = this.game;
    this.match = null;
    this.queue = [];
    game.net = null;
    game.devRadar = false;
    this.game.devPanel.disarm();
    this.afterMatch = next === 'results';
    this.setButtonLabels(this.afterMatch);
    game.startDemo();
    if (next === 'lobby') {
      game.menus.show('multiplayer');
      this.render();
    } else if (next === 'menu') {
      game.menus.show('menu');
    }
  }

  onEnd(msg) {
    const m = this.match;
    if (!m) return;
    m.ended = true;
    if (msg.aborted) {
      this.closeMatch('lobby');
      return;
    }
    m.end = { at: performance.now(), winnerTeam: msg.winnerTeam, winners: msg.winners || [] };
  }

  // ---- The match, every frame ----

  update(dt) {
    const game = this.game;
    const m = this.match;
    this.lastUpdate = performance.now();
    if (!m || !m.ready) return;
    if (this.queue.length) {
      const before = m.clock === null ? null : this.sampleAll(m.clock);
      this.applyQueue();
      if (before && !m.waiting) this.keepSmooth(before);
    }
    if (m.waiting) return;
    const now = performance.now() / 1000;
    // The server's clock, as best we can tell.
    game.time = Math.max(game.time, m.offset === null ? m.lastTime : now + m.offset);
    this.sendInput(dt);
    this.moveMe(dt);
    this.predictShot(dt);
    this.moveShots(dt);
    this.runClock(dt);
    this.interpolate(m.clock, dt);
    this.stats.starve(m.lastTime < m.clock);
    this.animate(dt);
    for (const b of game.bullets) {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.travelled += b.speed * dt;
    }
    game.itemBuckets.rebuild(game.items);
    game.charBuckets.rebuild(game.characters.filter(c => c.isGrounded()));
    updateDoors(game, dt);
    if (game.state === 'looting') game.menus.checkLoot();
    game.effects.update(dt);
    game.updateFocus(dt);
    updateRoofs(game.map, game.focus.isGrounded() ? game.focus : null, dt);
    game.hurtFlash = Math.max(0, game.hurtFlash - dt * 1.5);
    game.toasts = game.toasts.filter(t => game.time - t.time < 2.6);
    game.interactable = null;
    game.reviveTarget = null;
    game.rebootTarget = null;
    const me = game.player;
    if (me.isGrounded()) {
      game.interactable = findInteractable(game, me);
      if (isTeamMode(game)) game.reviveTarget = nearbyDownedMate(game, me);
      if (isTeamMode(game) && !game.reviveTarget) game.rebootTarget = rebootTargetFor(game, me);
      game.announceLocation();
      game.updateBuildingEntry();
    }
    game.checkMythics();
    game.damageFlushTimer += dt;
    if (game.damageFlushTimer > 1) game.flushDamage();
    if (m.end && performance.now() - m.end.at > 1500 && game.state !== 'ended') {
      const won = m.end.winnerTeam !== null && m.end.winnerTeam === me.team;
      game.finishMatch(won);
    }
  }

  applyQueue() {
    const m = this.match;
    if (!this.queue.length) return;
    const game = this.game;
    const msgs = this.queue;
    this.queue = [];
    for (const msg of msgs) {
      // Put the last real positions back, so updates that don't mention them leave them right.
      for (const o of [game.player, ...this.others()]) if (o && o.netLast) Object.assign(o, o.netLast);
      if (msg.t === 'full') {
        this.decoder.apply(msg.d);
        m.lastTime = msg.time;
        if (m.waiting) this.enterMatch();
        for (const ch of game.characters) ch.netBuf = [];
      } else {
        if (m.waiting) continue;
        this.decoder.apply(msg.d);
        m.lastTime = msg.time;
      }
      const offset = msg.time - msg.arrived;
      m.late.push({ at: msg.arrived, offset, time: msg.time });
      while (m.late.length > 2 && msg.arrived - m.late[0].at > 5) m.late.shift();
      m.offset = m.offset === null || Math.abs(offset - m.offset) > 1 ? offset : m.offset + (offset - m.offset) * 0.05;
      this.afterUpdate(msg);
    }
  }

  // Bookkeeping after each update from the server.
  afterUpdate(msg) {
    const game = this.game;
    const m = this.match;
    // Your dev-only Minigun Sniper arrives looking like a plain sniper (like everyone else sees
    // it); the server tells just you what it really is.
    if (msg.p && game.player && game.player.inventory) {
      for (const e of msg.p) {
        if (e[0] !== 'secret') continue;
        const w = game.player.inventory.weapons[e[1]];
        if (w && WEAPONS[e[2]]) Object.assign(w, { weaponId: e[2], tier: e[3], ammoInMag: e[4], reserve: e[5] });
      }
    }
    for (const ch of game.characters) {
      ch.netLast = { x: ch.x, y: ch.y, aim: ch.aim };
      const buf = ch.netBuf || (ch.netBuf = []);
      buf.push({ t: msg.time, x: ch.x, y: ch.y, aim: ch.aim });
      while (buf.length > 30) buf.shift();
      if (ch.prevX === undefined) {
        // Fields the server doesn't send: the browser keeps its own.
        ch.prevX = ch.x;
        ch.prevY = ch.y;
        ch.vx = ch.vy = ch.lean = 0;
        ch.kbx = ch.kby = 0;
        ch.walkPhase = Math.random() * TAU;
        ch.stepCount = 0;
        ch.slotChangeTime = 0;
        ch.netSlot = ch.inventory ? ch.inventory.active : -1;
      }
      // The hotbar pops when the held slot changes.
      if (ch.inventory && ch.inventory.active !== ch.netSlot) {
        ch.netSlot = ch.inventory.active;
        ch.slotChangeTime = performance.now() / 1000;
      }
    }
    const boss = game.boss;
    if (boss) {
      if (!boss.isGrounded) boss.isGrounded = function () { return this.awake && this.alive; };
      boss.netLast = { x: boss.x, y: boss.y, aim: boss.aim };
      const buf = boss.netBuf || (boss.netBuf = []);
      buf.push({ t: msg.time, x: boss.x, y: boss.y, aim: boss.aim });
      while (buf.length > 30) buf.shift();
    }
    this.applyMapChanges();
    const me = game.player;
    for (const k of game.killFeed) k.mine = !!me && (k.killer === me.name || k.victim === me.name);
    // Your own position: compare with what we predicted when we sent that input.
    if (msg.t === 's' && msg.ack) m.acked = msg.ack;
    if (msg.t === 's' && me && m.pred && msg.me && msg.me.length) this.reconcile(msg.ack, msg.me);
    for (const list of [game.flight ? [game.flight] : [], game.grenades]) {
      for (const o of list) {
        const buf = o.netBuf || (o.netBuf = []);
        o.netLast = { x: o.x, y: o.y };
        if (o.z !== undefined) o.netLast.z = o.z;
        buf.push({ t: msg.time, ...o.netLast, aim: 0 });
        while (buf.length > 30) buf.shift();
      }
    }
    if (msg.e) for (const e of msg.e) this.playEvent(e);
    if (msg.p) for (const e of msg.p) this.playEvent(e);
    this.deriveFeedback();
    this.refreshMenus();
  }

  applyMapChanges() {
    const game = this.game;
    const obstacles = game.map.obstacles;
    for (const c of game.mapChanges) {
      const ob = obstacles[c.i];
      if (!ob) continue;
      if (c.hp !== undefined && c.hp !== null) ob.hp = c.hp;
      if (c.hit) ob.hitTime = c.hit;
      if (ob.kind === 'door' && c.open !== undefined && ob.open !== c.open && !ob.dead) {
        ob.open = c.open;
        ob.solid = !c.open;
        ob.toggleTime = game.time;
      }
      if (c.dead && !ob.dead) {
        ob.dead = true;
        game.map.grid.remove(ob);
      }
    }
  }

  // Inventory and loot box screens redraw when what they show changes.
  refreshMenus() {
    const game = this.game;
    const menus = game.menus;
    const m = this.match;
    const me = game.player;
    if (!me) return;
    if (menus.current === 'inventory' && !menus.merging) {
      const inv = JSON.stringify(me.inventory);
      if (inv !== m.inv) menus.renderInventory();
      m.inv = inv;
    }
    if (menus.current === 'loot' && menus.lootBox) {
      const box = JSON.stringify(menus.lootBox.items);
      if (box !== m.box) menus.renderLoot();
      m.box = box;
    }
  }

  // ---- Input and your own movement ----

  // Which way your keys point, and everything else held down: an input covers a stretch of time in
  // which this didn't change.
  heldKeys() {
    const game = this.game;
    const menuOpen = game.state !== 'playing';
    const keys = menuOpen ? [...Input.keys].filter(k => /^Key[WASD]$/.test(k)) : [...Input.keys];
    return { keys, menu: menuOpen, down: Input.mouseDown && !menuOpen, id: `${keys.join()}|${menuOpen}|${Input.mouseDown}` };
  }

  // Gathers frames up into about 30 inputs a second: enough for the server, and half the work and
  // data of one per frame. Any change (a key, a click) goes out at once.
  sendInput(dt) {
    const m = this.match;
    const held = this.heldKeys();
    m.flushed = false;
    if (m.acc && m.acc.held.id !== held.id) this.flushInput();
    // The server takes at most a tenth of a second per input, so a slow frame is sent in parts.
    let left = Math.min(dt, 0.5);
    let fresh = true;
    do {
      const acc = m.acc || (m.acc = { dt: 0, held, p: new Set(), mp: false, mm: false, w: 0 });
      if (fresh) {
        for (const k of Input.pressed) acc.p.add(k);
        acc.mp = Input.mousePressed && !held.menu;
        acc.mm = Input.middlePressed;
        acc.w = Input.wheel;
        fresh = false;
      }
      const part = Math.min(left, 0.1 - acc.dt);
      acc.dt += part;
      left -= part;
      if (acc.dt >= 1 / 31 || acc.p.size || acc.mp || acc.mm || acc.w) this.flushInput();
    } while (left > 0.0001);
  }

  flushInput() {
    const game = this.game;
    const m = this.match;
    const acc = m.acc;
    const mouse = game.camera.screenToWorld(Input.mouseX, Input.mouseY);
    const cam = game.focus || game.player;
    m.flushed = true;
    m.acc = null;
    m.seq++;
    const msg = {
      t: 'i', s: m.seq, dt: Math.round(acc.dt * 10000) / 10000, k: acc.held.keys,
      p: [...acc.p], mx: Math.round(mouse.x), my: Math.round(mouse.y),
      md: acc.held.down, mp: acc.mp, mm: acc.mm, w: acc.w,
      menu: acc.held.menu, v: [Math.round(cam.x), Math.round(cam.y)],
    };
    if (game.devPanel.teleportArmed) {
      msg.md = false;
      msg.mp = false;
    }
    this.send(msg);
    // Kept until the server has played it, to redo on top of the server's answer.
    m.sent.push({ s: m.seq, dt: msg.dt, k: msg.k });
    if (m.sent.length > 120) m.sent.shift();
    if (m.pred) this.stepMe(m.pred, msg.dt, msg.k);
    m.sentAt.set(m.seq, performance.now());
    if (m.sentAt.size > 300) m.sentAt.delete(m.sentAt.keys().next().value);
  }

  // Moves `at` (a position, speed and knockback) by one input, exactly as the server does it.
  stepMe(at, dt, keys) {
    const game = this.game;
    const me = game.player;
    let dx = 0;
    let dy = 0;
    if (keys.includes('KeyW')) dy -= 1;
    if (keys.includes('KeyS')) dy += 1;
    if (keys.includes('KeyA')) dx -= 1;
    if (keys.includes('KeyD')) dx += 1;
    const len = Math.hypot(dx, dy) || 1;
    Object.assign(me, at);
    const wet = me.walk(game, dx / len, dy / len, dt);
    if (me.devSpeed && !me.downed) {
      const body = { x: at.x + (me.x - at.x) * DEV.speedBoost, y: at.y + (me.y - at.y) * DEV.speedBoost };
      resolveCollisions(game.map, body, me.radius);
      me.x = clamp(body.x, 0, game.map.size);
      me.y = clamp(body.y, 0, game.map.size);
    }
    for (const key of ['x', 'y', 'vx', 'vy', 'kbx', 'kby']) at[key] = me[key];
    return wet;
  }

  // Your own character moves at once from your keys, the same way the server will move it.
  moveMe(dt) {
    const game = this.game;
    const m = this.match;
    const me = game.player;
    const predicting = me.alive && me.isGrounded() && !isFrozen(game, me);
    if (!predicting) {
      // From here on you're drawn like everyone else, a moment behind: slide over to that.
      const at = m.pred && m.clock !== null && this.sample(me.netBuf, m.clock);
      if (at) me.netSlide = { x: me.prevX - at.x, y: me.prevY - at.y };
      m.pred = null;
      return;
    }
    if (!m.pred) {
      const from = me.netLast || me;
      m.pred = { x: from.x, y: from.y, vx: 0, vy: 0, kbx: 0, kby: 0 };
      // Landing: go on from where you were drawn, not from where the server already has you.
      const gap = { x: me.prevX - from.x, y: me.prevY - from.y };
      m.smooth = Math.hypot(gap.x, gap.y) < NET.snapDistance ? gap : { x: 0, y: 0 };
    }
    // Where the inputs so far put you, plus the part of the next one that has already gone by.
    const at = { ...m.pred };
    let wet = false;
    if (m.acc && m.acc.dt > 0) wet = this.stepMe(at, m.acc.dt, m.acc.held.keys);
    Object.assign(me, at);
    me.stride(game, dt, wet);
    // Whatever the server changed fades in over a few frames.
    const fade = Math.exp(-dt * 12);
    m.smooth.x *= fade;
    m.smooth.y *= fade;
    me.x += m.smooth.x;
    me.y += m.smooth.y;
    me.prevX = me.x;
    me.prevY = me.y;
    if (game.state === 'playing') {
      const mouse = game.camera.screenToWorld(Input.mouseX, Input.mouseY);
      me.aim = angleTo(me.x, me.y, mouse.x, mouse.y);
    }
  }

  // The server's answer: start from where it has you and redo the inputs it hasn't played yet.
  reconcile(ack, [x, y, vx, vy, kbx, kby]) {
    const m = this.match;
    const me = this.game.player;
    const drawn = { x: me.x, y: me.y };
    const was = m.pred;
    const at = { x, y, vx, vy, kbx, kby };
    m.sent = m.sent.filter(i => i.s > ack);
    for (const i of m.sent) this.stepMe(at, i.dt, i.k);
    me.x = drawn.x;
    me.y = drawn.y;
    m.pred = at;
    const ex = at.x - was.x;
    const ey = at.y - was.y;
    const off = Math.hypot(ex, ey);
    // Big enough to notice: you were pulled back to where the server says you are.
    if (off > 12) this.stats.snap(off);
    if (off < NET.snapDistance) {
      m.smooth.x -= ex;
      m.smooth.y -= ey;
    } else {
      m.smooth.x = m.smooth.y = 0;
    }
  }

  // ---- Drawing everyone else ----

  // How far behind the server to draw others: long enough that most updates arrive in time.
  pickDelay() {
    const late = this.match.late;
    if (late.length < 8) return null;
    const best = Math.max(...late.map(l => l.offset));
    const lateness = late.map(l => best - l.offset).sort((a, b) => a - b);
    const gaps = late.slice(1).map((l, i) => l.time - late[i].time).sort((a, b) => a - b);
    const most = list => list[Math.floor((list.length - 1) * 0.9)];
    return { best, delay: clamp(most(lateness) + most(gaps) + 0.012, NET.minDelay, NET.maxDelay) };
  }

  // The moment being drawn. It runs a touch faster or slower to stay the right distance behind the
  // server, and never skips, so an uneven connection changes others' speed a little instead of
  // making them jump.
  runClock(dt) {
    const m = this.match;
    const pick = this.pickDelay();
    const now = performance.now() / 1000;
    if (pick) m.delay += clamp(pick.delay - m.delay, -dt * 0.03, dt * 0.25);
    const target = pick ? now + pick.best - m.delay : m.lastTime - m.delay;
    if (m.clock === null || Math.abs(target - m.clock) > 1) m.clock = target;
    else m.clock += dt * (1 + clamp((target - m.clock) * 2, -0.15, 0.15));
    // With nothing newer to go on, others carry on the way they were going for a moment, then wait.
    m.clock = Math.min(m.clock, m.lastTime + 0.2);
  }

  // Where an object was at time `t`, from the updates about it.
  sample(buf, t) {
    if (!buf || !buf.length) return null;
    const b = buf[buf.length - 1];
    if (t >= b.t) {
      const prev = buf.length > 1 ? buf[buf.length - 2] : b;
      const span = b.t - prev.t;
      const k = span > 0 ? (t - b.t) / span : 0;
      return { x: b.x + (b.x - prev.x) * k, y: b.y + (b.y - prev.y) * k, z: b.z, aim: b.aim };
    }
    let i = buf.length - 1;
    while (i > 0 && buf[i - 1].t > t) i--;
    if (i === 0) return buf[0];
    const from = buf[i - 1];
    const to = buf[i];
    const k = (t - from.t) / (to.t - from.t || 1);
    // Teleports and respawns aren't walked.
    if (Math.hypot(to.x - from.x, to.y - from.y) > 400) return from;
    return { x: lerp(from.x, to.x, k), y: lerp(from.y, to.y, k), z: lerp(from.z || 0, to.z || 0, k), aim: from.aim + angleDiff(from.aim, to.aim) * k };
  }

  // Everyone and everything the server moves smoothly.
  others() {
    const game = this.game;
    const list = game.characters.filter(ch => ch !== game.player || !this.match.pred);
    if (game.boss) list.push(game.boss);
    if (game.flight) list.push(game.flight);
    return list.concat(game.grenades);
  }

  sampleAll(t) {
    return new Map(this.others().map(o => [o, this.sample(o.netBuf, t)]));
  }

  // A late update can show that someone turned while we guessed they'd carry on. Slide them over
  // instead of jumping.
  keepSmooth(before) {
    for (const [o, was] of before) {
      const is = was && this.sample(o.netBuf, this.match.clock);
      if (!is) continue;
      const dx = was.x - is.x;
      const dy = was.y - is.y;
      if (Math.abs(dx) + Math.abs(dy) < 0.05) continue;
      const slide = o.netSlide || (o.netSlide = { x: 0, y: 0 });
      const far = Math.hypot(slide.x + dx, slide.y + dy) > 250;
      slide.x = far ? 0 : slide.x + dx;
      slide.y = far ? 0 : slide.y + dy;
    }
  }

  interpolate(t, dt) {
    const fade = Math.exp(-dt * 9);
    for (const o of this.others()) {
      const at = this.sample(o.netBuf, t);
      if (!at) continue;
      o.x = at.x;
      o.y = at.y;
      if (o.aim !== undefined) o.aim = at.aim;
      if (o.z !== undefined && at.z !== undefined) o.z = at.z;
      if (!o.netSlide) continue;
      o.netSlide.x *= fade;
      o.netSlide.y *= fade;
      o.x += o.netSlide.x;
      o.y += o.netSlide.y;
    }
  }

  // Walking animation, lean and footsteps for everyone the browser doesn't move itself.
  animate(dt) {
    const game = this.game;
    const me = game.player;
    if (dt <= 0) return;
    for (const ch of game.characters) {
      if (ch === me && this.match.pred) continue;
      const px = ch.prevX === undefined ? ch.x : ch.prevX;
      const py = ch.prevY === undefined ? ch.y : ch.prevY;
      const k = Math.min(1, dt * 14);
      ch.vx = (ch.vx || 0) + ((ch.x - px) / dt - (ch.vx || 0)) * k;
      ch.vy = (ch.vy || 0) + ((ch.y - py) / dt - (ch.vy || 0)) * k;
      if (Math.hypot(ch.x - px, ch.y - py) > 300) ch.vx = ch.vy = 0;
      ch.prevX = ch.x;
      ch.prevY = ch.y;
      if (!ch.alive) continue;
      const moving = Math.hypot(ch.vx, ch.vy);
      const leanTarget = clamp(ch.vx / CONFIG.moveSpeed, -1, 1) * 0.12;
      ch.lean = (ch.lean || 0) + (leanTarget - (ch.lean || 0)) * Math.min(1, dt * 10);
      if (ch.isGrounded() && moving > 30) {
        ch.walkPhase = (ch.walkPhase || 0) + dt * moving * 0.05;
        const step = Math.floor(ch.walkPhase / Math.PI);
        if (step !== ch.stepCount) {
          ch.stepCount = step;
          footstep(game, ch, moving);
        }
      }
    }
  }

  // ---- Your own shots, shown at once ----

  // Fires your gun in your own browser the moment you click, with the same timing rules as the
  // server, so the flash, sound, recoil and bullet don't wait for a round trip. Only plain bullet
  // guns (see netPredictsShot). The server still decides what's hit; its hit markers and damage
  // numbers arrive as usual.
  predictShot(dt) {
    const game = this.game;
    const m = this.match;
    const me = game.player;
    const s = m.shot;
    s.cool -= dt;
    // Shots the server has caught up with no longer count against the magazine.
    s.pending = s.pending.filter(seq => seq > m.acked);
    if (Input.mousePressed) s.buffered = game.time;
    if (game.state !== 'playing' || game.showBigMap || game.devPanel.teleportArmed) return;
    if (!me.alive || !me.isGrounded() || me.downed || isFrozen(game, me)) return;
    const item = me.currentWeapon();
    // (Compared by slot and weapon: the server's updates can replace the item object itself.)
    const held = `${me.inventory.active}:${item.weaponId || item.meleeId}:${item.tier}`;
    if (held !== s.item) {
      // Switching weapons takes a moment, as on the server.
      s.item = held;
      s.cool = Math.max(s.cool, CONFIG.weaponSwitchTime || 0);
      s.pending = [];
    }
    if (!netPredictsShot(item) || me.isReloading() || me.aimingThrow) return;
    const stats = getWeaponStats(item.weaponId, item.tier);
    // A click just before the gun is ready still counts, as on the server.
    const wants = stats.auto ? Input.mouseDown : game.time - s.buffered < 0.25;
    if (!wants || s.cool > 0 || item.ammoInMag - s.pending.length <= 0) return;
    s.buffered = -9;
    s.cool = 1 / stats.fireRate;
    s.pending.push(m.flushed ? m.seq : m.seq + 1);
    // The real firing code, pointed at a list of shots that only exist in this browser.
    const local = Object.create(game);
    local.bullets = m.shots;
    fireWeapon(local, me, item);
  }

  // Predicted shots fly on their own until they reach a wall, someone, or their range.
  moveShots(dt) {
    const game = this.game;
    const m = this.match;
    const me = game.player;
    m.shots = m.shots.filter(b => {
      const px = b.x;
      const py = b.y;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.travelled += b.speed * dt;
      const wall = firstSolidOnSegment(game.map, px, py, b.x, b.y);
      if (wall) {
        b.x = px + (b.x - px) * wall.t;
        b.y = py + (b.y - py) * wall.t;
        game.effects.tracerFade(b);
        return false;
      }
      for (const c of game.characters) {
        if (c === me || !c.alive || !c.isGrounded() || sameTeam(me, c)) continue;
        if (distSq(b.x, b.y, c.x, c.y) < (c.radius + 4) ** 2) {
          game.effects.tracerFade(b);
          return false;
        }
      }
      if (b.travelled >= b.range) {
        game.effects.tracerFade(b);
        return false;
      }
      return true;
    });
  }

  // What to draw as bullets: the server's, minus your own predicted ones (yours are drawn from
  // this browser's copies instead).
  bulletView() {
    const game = this.game;
    const m = this.match;
    if (!m) return game;
    const me = game.player;
    const bullets = game.bullets.filter(b => !(b.owner === me && netPredictsShot({ kind: 'weapon', weaponId: b.weaponId, tier: b.tier })));
    return { bullets: bullets.concat(m.shots), time: game.time, effects: game.effects };
  }

  // ---- Connection status in the corner ----

  // Your ping, top left under the counters, and a notice when the connection drops.
  drawStatus(ctx) {
    const game = this.game;
    const m = this.match;
    if (!m || m.waiting) return;
    const silent = performance.now() - (this.lastMessageAt || 0);
    const lost = !this.connected || silent > 1500;
    ctx.save();
    ctx.font = `800 12px ${FONT_BODY}`;
    ctx.textBaseline = 'top';
    if (lost) {
      const text = this.connected ? 'Connection is lagging...' : 'Connection lost. Reconnecting...';
      ctx.font = `900 16px ${FONT_BODY}`;
      const w = ctx.measureText(text).width + 28;
      const x = (game.width - w) / 2;
      ctx.fillStyle = 'rgba(31, 29, 43, 0.85)';
      roundRectPath(ctx, x, 70, w, 32, 10);
      ctx.fill();
      ctx.fillStyle = '#ffd23f';
      ctx.textAlign = 'center';
      ctx.fillText(text, game.width / 2, 78);
    } else if (m.ping !== null) {
      const ms = Math.round(m.ping);
      ctx.fillStyle = ms < 120 ? 'rgba(255, 255, 255, 0.75)' : ms < 250 ? '#ffd23f' : '#ff8a8a';
      ctx.textAlign = 'left';
      ctx.fillText(this.showStats ? `${ms} ms` : `${ms} ms   (N: connection stats)`, 16, 52);
    }
    ctx.restore();
    if (this.showStats) this.drawStats(ctx);
  }

  // The N key panel: frame rate and drawing time (this computer), then ping, how evenly updates
  // arrive and how often you get pulled back (the connection), and a one-line verdict.
  drawStats(ctx) {
    const s = this.stats.summary(this.match.server ? this.match.server.goal : this.match.tickRate);
    const r = Math.round;
    const lines = [
      ['This computer', null],
      [`${r(s.fps)} FPS, slowest frame ${r(s.slowest)} ms`, s.fps < 40 || s.slowest > 150],
      [`Drawing ${s.draw.toFixed(1)} ms, game ${s.update.toFixed(1)} ms per frame`, s.draw + s.update > 20],
      ['Connection', null],
      [`Ping ${r(s.ping)} ms (${r(s.pingLow)} to ${r(s.pingHigh)})`, s.pingHigh > 200],
      [`Updates ${r(s.updatesPerSec)} of ${r(s.expectedPerSec)} a second`, s.updatesPerSec < s.expectedPerSec * 0.8],
      [`Uneven by ${r(s.uneven)} ms, ${s.stalls} long gaps`, s.stalls > 0 || s.uneven > 25],
      [`Others' moves guessed on ${r(s.starved * 100)}% of frames`, s.starved > 0.15],
      [`Pulled back ${s.snaps} times (last 10 s)`, s.snaps > 3],
      [`Download ${r(s.kbps)} KB/s, others drawn ${r(this.match.delay * 1000)} ms back`, false],
    ];
    const sv = this.match.server;
    if (sv) {
      lines.push(['Server', null],
        [`${sv.rate} updates a second (aiming for ${sv.goal})`, sv.rate < sv.goal * 0.85],
        [`${sv.tick} ms of work each, worst ${sv.worst}`, false],
        [`Match running at ${r(sv.speed * 100)}% speed`, sv.speed < 0.93]);
    }
    let verdict;
    if (s.fps < 40 && s.fps > 0) verdict = s.draw > 12 ? 'This computer is slow to draw. Try Graphics: Low in Settings.' : 'This computer is struggling. Close other tabs and apps.';
    else if (sv && (sv.speed < 0.93 || sv.rate < sv.goal * 0.8)) verdict = 'The server is struggling to keep up. It is not you.';
    else if (s.stalls > 0 || s.starved > 0.15 || s.updatesPerSec < s.expectedPerSec * 0.8) verdict = 'Updates arrive late or in bursts: the connection is the problem.';
    else if (s.snaps > 3 || s.uneven > 25) verdict = 'The connection is uneven, so you get pulled back.';
    else if (s.ping > 150) verdict = 'Smooth, but far from the server (high ping).';
    else verdict = 'Looks healthy.';
    const game = this.game;
    ctx.save();
    ctx.font = `800 12px ${FONT_BODY}`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    const lineH = 17;
    const w = Math.max(300, ctx.measureText(verdict).width + 24);
    const h = lines.length * lineH + 40;
    const x = 12;
    const y = 72;
    ctx.fillStyle = 'rgba(31, 29, 43, 0.85)';
    roundRectPath(ctx, x, y, w, h, 10);
    ctx.fill();
    lines.forEach(([text, bad], i) => {
      ctx.font = bad === null ? `900 11px ${FONT_BODY}` : `800 12px ${FONT_BODY}`;
      ctx.fillStyle = bad === null ? '#b9aee0' : bad ? '#ff8a8a' : '#ffffff';
      ctx.fillText(bad === null ? text.toUpperCase() : text, x + 12, y + 10 + i * lineH);
    });
    ctx.font = `900 12px ${FONT_BODY}`;
    ctx.fillStyle = '#ffd23f';
    ctx.fillText(verdict, x + 12, y + 14 + lines.length * lineH);
    ctx.restore();
    void game;
  }

  command(cmd) {
    const out = { ...cmd };
    if (out.box) out.box = out.box.netId;
    this.send({ t: 'cmd', cmd: out });
    return true;
  }

  // ---- Events from the server ----

  playEvent(e) {
    const game = this.game;
    const d = v => this.decoder.value(v);
    switch (e[0]) {
      case 'fx': {
        const fn = game.effects[e[1]];
        if (typeof fn === 'function') fn.apply(game.effects, e[2].map(d));
        break;
      }
      case 'snd':
        if (typeof e[2] === 'number') {
          Sound.play(e[1], e[2], e[3], e[4] || undefined);
          if (e[1] === 'explosion') addNoise(game, e[2], e[3], 'boom', null);
          else if (e[1] === 'doorOpen' || e[1] === 'doorClose') addNoise(game, e[2], e[3], 'door', this.nearest(e[2], e[3]));
        } else {
          Sound.play(e[1], undefined, undefined, e[2] || undefined);
        }
        break;
      case 'gun': {
        const shooter = this.nearest(e[2], e[3]);
        if (shooter && shooter === game.player) Sound.gun(e[1], e[2], e[3]);
        else Sound.gun(e[1], e[2], e[3]);
        addNoise(game, e[2], e[3], 'shot', shooter);
        break;
      }
      case 'chestSnd':
        Sound.chest({ x: e[1], y: e[2], tier: e[3], supply: e[4], ultimate: e[5] });
        break;
      case 'banner':
        game.showBanner(e[1], e[2], e[3] || undefined);
        break;
      case 'toast':
        game.toast(e[1], e[2], e[3] ? d(e[3]) : null);
        break;
      case 'hit':
        game.hitMarker = { time: game.time, kill: !!e[1] };
        break;
      case 'elim':
        game.elimBanner = { name: e[1], time: game.time, left: e[2] };
        break;
      case 'zoom':
        game.zoomPunch = Math.max(game.zoomPunch, e[1]);
        break;
      case 'shake':
        game.camera.shake(e[1]);
        break;
      case 'kick':
        game.camera.kick(e[1], e[2]);
        break;
      case 'track':
        Game.prototype.trackProgress.call(game, e[1], e[2] || {}, e[3]);
        break;
      case 'chest':
        Game.prototype.trackChest.call(game, e[1]);
        break;
      case 'dmg':
        game.pendingDamage += e[1];
        break;
      case 'loot': {
        const box = d(e[1]);
        if (box && game.state === 'playing') game.menus.openLoot(box);
        break;
      }
      case 'pickup':
        Sound.pickup(d(e[1]));
        break;
      default:
    }
  }

  nearest(x, y) {
    let best = null;
    let bestD = 60 * 60;
    for (const ch of this.game.characters) {
      if (!ch.alive) continue;
      const dd = distSq(x, y, ch.x, ch.y);
      if (dd < bestD) {
        bestD = dd;
        best = ch;
      }
    }
    return best;
  }

  snapshotOfMe() {
    const game = this.game;
    const me = game.player;
    const mates = isTeamMode(game) ? teammatesOf(game, me) : [];
    return {
      hp: me.health + me.shield,
      shield: me.shield,
      alive: me.alive,
      downed: !!me.downed,
      mates: new Map(mates.map(c => [c, { downed: !!(c.alive && c.downed), alive: c.alive }])),
      pings: new Set(game.pings.map(p => `${p.by && p.by.name}|${p.time}`)),
      teamOut: isTeamMode(game) && game.teamPlacement && game.teamPlacement.has(me.team),
      bossNear: false,
    };
  }

  // Feedback the server can't send just to you, worked out from what changed: getting hurt,
  // knocked down, a teammate going down or getting back up, their pings, your team going out.
  deriveFeedback() {
    const game = this.game;
    const m = this.match;
    const me = game.player;
    const prev = m.prev;
    const now = this.snapshotOfMe();
    m.prev = now;
    if (!prev || !me) return;
    if (me.alive && now.hp < prev.hp - 0.5) {
      const amount = prev.hp - now.hp;
      game.hurtFlash = Math.min(0.8, game.hurtFlash + 0.15 + amount / 80);
      game.camera.shake(4 + amount / 8);
      Sound.play(prev.shield > 0 && now.shield > 0 ? 'shieldHit' : 'hurt');
      if (prev.shield > 0 && now.shield <= 0) Sound.play('shieldBreak');
    }
    if (now.downed && !prev.downed) {
      Sound.play('knocked');
      game.showBanner('Knocked down!', '#ff6b6b', 'Crawl to safety. A teammate can revive you before you bleed out.');
    }
    if (!now.downed && prev.downed && me.alive) {
      Sound.play('revived');
      game.toast('You are back up!', SQUADS.myTeamColor);
    }
    for (const [c, was] of prev.mates) {
      const is = now.mates.get(c);
      if (!is) continue;
      if (is.downed && !was.downed) {
        Sound.play('knocked', c.x, c.y);
        game.toast(`${c.name} is down! Hold E next to them to revive.`, '#ff8a8a');
      } else if (!is.downed && was.downed && is.alive) {
        Sound.play('revived');
        game.toast(`${c.name} is back up`, SQUADS.myTeamColor);
      }
    }
    for (const p of game.pings) {
      const key = `${p.by && p.by.name}|${p.time}`;
      if (prev.pings.has(key) || !p.by || p.team !== me.team) continue;
      Sound.play('ping');
      if (p.by !== me) game.toast(`${p.by.name}: ${p.label}${p.kind === 'enemy' ? '!' : ''}`, teamColor(game, p.team));
    }
    if (now.teamOut && !prev.teamOut && !me.alive) {
      game.showBanner('Your team is out', '#ff6b6b', `Placed #${game.teamPlacement.get(me.team)} of ${game.teamCount} teams.`);
    }
    const boss = game.boss;
    if (boss && boss.awake && boss.alive && me.isGrounded()) {
      const near = dist(me.x, me.y, boss.x, boss.y) < BOSS.warnRange;
      if (near && !m.bossNear) {
        game.toast(`${boss.name} is close!`, '#ff5a5f');
        Sound.play('bossAlert');
      }
      m.bossNear = near;
    }
  }
}
