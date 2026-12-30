// Zone Out multiplayer server. Serves the game to browsers, runs private lobbies with short join
// codes, and runs each lobby's match (the real game rules, see world.js) 30 times a second.
//
//   node server/server.js            (port 8080)
//   PORT=3000 node server/server.js  (any port; on Windows PowerShell: $env:PORT=3000; node server/server.js)
//
// Dev controls online need a password, set as the ZONE_OUT_DEV_PASSWORD environment variable. Without
// it they are off. The password is only ever compared here, never sent to anyone.
//
// No packages needed: just Node.js 18 or newer.

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('./ws');
const badnet = require('./badnet');
const { createSandbox, GAME_DIR } = require('./sandbox');

const PORT = Number(process.env.PORT) || Number(process.argv[2]) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const MAX_PLAYERS = 8;

// ---- Dev controls password ----

const DEV_PASSWORD = process.env.ZONE_OUT_DEV_PASSWORD || '';
const DEV_DIGEST = DEV_PASSWORD ? crypto.createHash('sha256').update(DEV_PASSWORD, 'utf8').digest() : null;
const DEV_MAX_FAILS = 5;
const DEV_LOCK_MS = 60000;
const devFails = new Map();

// Compares in constant time, and locks an address out for a minute after 5 wrong guesses.
function checkDevPassword(ip, password) {
  if (!DEV_DIGEST) return { ok: false, text: 'Dev controls are off on this server.' };
  const now = Date.now();
  const record = devFails.get(ip) || { count: 0, until: 0 };
  if (record.until > now) return { ok: false, text: 'Too many tries. Wait a minute.' };
  const given = crypto.createHash('sha256').update(typeof password === 'string' ? password.slice(0, 200) : '', 'utf8').digest();
  if (crypto.timingSafeEqual(given, DEV_DIGEST)) {
    devFails.delete(ip);
    return { ok: true };
  }
  record.count++;
  if (record.count >= DEV_MAX_FAILS) {
    record.count = 0;
    record.until = now + DEV_LOCK_MS;
  }
  devFails.set(ip, record);
  return { ok: false, text: 'Wrong password.' };
}

// The game's own tables, for checking what lobbies ask for.
const GAME = createSandbox();
const PROTOCOL = GAME.NET.protocol;
// Server updates per second: netcode.js's tickRate (20, light enough for a free hosting plan), or
// ZONE_OUT_TICK_RATE on a server with CPU to spare (30 is a little smoother).
const TICK_RATE = Math.min(60, Math.max(10, Number(process.env.ZONE_OUT_TICK_RATE) || GAME.NET.tickRate));
// The levels a match can slow its updates to on a busy host, and the longest step the rules take.
const RATES = [TICK_RATE, ...[20, 15, 12, 10].filter(r => r < TICK_RATE)];
const MAX_STEP = 0.13;
const MODES = ['solo', 'duos', 'squads'];

// ---- Static files ----

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json',
  '.woff2': 'font/woff2', '.md': 'text/plain; charset=utf-8',
};

function serveFile(req, res) {
  let url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/' || url === '') url = '/index.html';
  if (url === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
    return;
  }
  const file = path.normalize(path.join(GAME_DIR, url));
  const rel = path.relative(GAME_DIR, file);
  const type = TYPES[path.extname(file).toLowerCase()];
  // Only the game's own files: nothing outside its folder, and not the server's code.
  if (rel.startsWith('..') || path.isAbsolute(rel) || rel.split(path.sep)[0] === 'server' || rel.startsWith('.') || !type) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

// ---- Players and lobbies ----

const lobbies = new Map();
const players = new Map();
let nextPlayerId = 1;

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
function newCode() {
  for (;;) {
    let code = '';
    for (let i = 0; i < 4; i++) code += CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)];
    if (!lobbies.has(code)) return code;
  }
}

function cleanName(name) {
  const s = String(name || '').replace(/[^\w \-.!?']/g, '').trim().slice(0, 16);
  return s || 'Player';
}

function cleanColor(c) {
  return /^#[0-9a-fA-F]{6}$/.test(c || '') ? c : '#ffd23f';
}

function cleanLooks(hello) {
  const cosmetics = {};
  const ids = new Set(GAME.COSMETICS.map(c => c.id));
  for (const type of ['hat', 'backpack', 'glider', 'emote']) {
    const id = hello.cosmetics && hello.cosmetics[type];
    if (typeof id === 'string' && ids.has(id)) cosmetics[type] = id;
  }
  const melee = typeof hello.melee === 'string' && GAME.MELEE[hello.melee] ? hello.melee : null;
  const pattern = typeof hello.pattern === 'string' && /^[\w-]{1,20}$/.test(hello.pattern) ? hello.pattern : null;
  // Characters are unlocked offline (like cosmetics), so any real character id is accepted.
  const character = typeof hello.character === 'string' && GAME.CHARACTERS[hello.character] ? hello.character : 'scout';
  return { color: cleanColor(hello.color), pattern, cosmetics, melee, character };
}

function send(player, msg) {
  const text = typeof msg === 'string' ? msg : JSON.stringify(msg);
  const socket = player.socket;
  if (socket && socket.open) socket.send(text);
}

function teamSlots(lobby) {
  const mode = GAME.SQUAD_MODES[lobby.settings.mode];
  if (!mode || mode.size <= 1) return { teams: 0, size: 1 };
  return { teams: Math.min(mode.teams, 4), size: mode.size };
}

// Puts everyone on a team with room, keeping their pick when it still fits.
function fixTeams(lobby) {
  const { teams, size } = teamSlots(lobby);
  const used = new Array(teams).fill(0);
  for (const p of lobby.players) {
    if (!teams) {
      p.team = null;
      continue;
    }
    if (!(Number.isInteger(p.team) && p.team >= 0 && p.team < teams && used[p.team] < size)) {
      p.team = used.findIndex(n => n < size);
    }
    if (p.team >= 0) used[p.team]++;
  }
}

function lobbyView(lobby) {
  const { teams, size } = teamSlots(lobby);
  return {
    t: 'lobby',
    code: lobby.code,
    hostId: lobby.hostId,
    state: lobby.match ? 'playing' : 'lobby',
    settings: lobby.settings,
    teams,
    teamSize: size,
    maxPlayers: MAX_PLAYERS,
    players: lobby.players.map(p => ({
      id: p.id, name: p.name, team: p.team, ready: p.ready, color: p.looks.color, character: p.looks.character, connected: !!(p.socket && p.socket.open),
    })),
  };
}

function broadcastLobby(lobby) {
  const view = JSON.stringify(lobbyView(lobby));
  for (const p of lobby.players) send(p, view);
}

function leaveLobby(player) {
  const lobby = player.lobby;
  if (!lobby) return;
  player.lobby = null;
  lobby.players = lobby.players.filter(p => p !== player);
  if (!lobby.players.length) {
    if (lobby.match) lobby.match.stop();
    lobbies.delete(lobby.code);
    return;
  }
  if (lobby.hostId === player.id) lobby.hostId = lobby.players[0].id;
  fixTeams(lobby);
  broadcastLobby(lobby);
}

function uniqueName(lobby, name) {
  const taken = new Set(lobby.players.map(p => p.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (let n = 2; ; n++) {
    const next = `${name.slice(0, 13)}${n}`;
    if (!taken.has(next.toLowerCase())) return next;
  }
}

// ---- Matches ----

class MatchRunner {
  constructor(lobby) {
    this.lobby = lobby;
    const s = lobby.settings;
    const themes = Object.keys(GAME.MAP_THEMES);
    this.themeId = s.map !== 'random' && GAME.MAP_THEMES[s.map] ? s.map : themes[crypto.randomInt(themes.length)];
    this.seed = crypto.randomInt(1, 999999);
    this.sandbox = createSandbox();
    this.players = lobby.players.slice();
    const started = Date.now();
    this.match = this.sandbox.createServerMatch({
      players: this.players.map(p => ({
        id: p.id, name: p.name, team: p.team, color: p.looks.color, pattern: p.looks.pattern,
        cosmetics: p.looks.cosmetics, melee: p.looks.melee, character: p.looks.character,
      })),
      mode: s.mode, difficulty: s.difficulty, boss: s.boss, fair: !!s.fair, themeId: this.themeId, seed: this.seed,
    });
    console.log(`[${lobby.code}] match started: ${s.mode}, ${s.difficulty}${s.boss ? ', boss' : ''}${s.fair ? ', fair traits' : ''}, ${this.themeId}, ${this.players.length} players (${Date.now() - started} ms to set up)`);
    this.ended = false;
    this.endSent = false;
    this.running = true;
    this.last = performance.now();
    this.due = this.last;
    this.rate = TICK_RATE;
    this.pace = { at: performance.now(), sent: 0, good: 0, needGood: 4 };
    for (const p of this.players) this.sendStart(p);
    this.health = { at: performance.now(), ticks: 0, busy: 0, worst: 0, time: this.match.world.time };
    this.loop();
  }

  // How the server is keeping up, once a second: sent to the players (the N panel shows it).
  reportHealth(ms) {
    const h = this.health;
    h.ticks++;
    h.busy += ms;
    h.worst = Math.max(h.worst, ms);
    const now = performance.now();
    const secs = (now - h.at) / 1000;
    if (secs < 1) return;
    const time = this.match.world.time;
    const round = (v, d = 10) => Math.round(v * d) / d;
    const msg = { t: 'sv', rate: round(h.ticks / secs), goal: this.rate, tick: round(h.busy / h.ticks, 100), worst: round(h.worst), speed: round((time - h.time) / secs, 100) };
    this.health = { at: now, ticks: 0, busy: 0, worst: 0, time };
    for (const p of this.players) send(p, msg);
  }

  info(player) {
    const w = this.match.world;
    return {
      t: 'start', themeId: this.themeId, seed: this.seed, mode: this.lobby.settings.mode,
      difficulty: this.lobby.settings.difficulty, boss: !!this.lobby.settings.boss, modifier: w.modifier || 'none',
      you: this.match.netIdOf(player.id), time: w.time, host: this.lobby.hostId === player.id,
      tick: TICK_RATE,
    };
  }

  // The match info, then the whole current state. Also used when someone reconnects.
  sendStart(player) {
    if (!player.socket || !player.socket.open) return;
    send(player, this.info(player));
    send(player, `{"t":"full","time":${this.match.world.time},"d":${this.match.full()}}`);
    player.stale = false;
  }

  loop() {
    if (!this.running) return;
    const now = performance.now();
    if (now >= this.due - 1) {
      // Updates follow a fixed beat, so a timer that fires a little late doesn't push back the rest.
      const every = 1000 / this.rate;
      this.due = now - this.due > every ? now + every : this.due + every;
      // When the server is late, the match takes a longer step instead of losing the time: fewer
      // updates, but never slow motion. Only a long freeze (over half a second) is let go.
      const passed = Math.min((now - this.last) / 1000, 0.5);
      this.last = now;
      const steps = Math.max(1, Math.ceil(passed / MAX_STEP));
      badnet.work(() => this.tick(passed / steps, steps));
      this.keepPace();
    }
    this.timer = setTimeout(() => this.loop(), Math.max(1, this.due - performance.now()));
  }

  // Finds the most updates a second this host can send evenly. An overloaded host (a free plan's
  // share of a CPU runs out mid-second) sends in bursts, which looks far worse than fewer, evenly
  // spaced updates. Drops a level when updates keep coming late, and tries the next one up after a
  // while without trouble, waiting longer each time that fails.
  keepPace() {
    const p = this.pace;
    p.sent++;
    const secs = (performance.now() - p.at) / 1000;
    if (secs < 2) return;
    const kept = p.sent / secs / this.rate;
    p.at = performance.now();
    p.sent = 0;
    const level = RATES.indexOf(this.rate);
    if (kept < 0.88 && level < RATES.length - 1) {
      this.rate = RATES[level + 1];
      if (p.raised) p.needGood = Math.min(60, p.needGood * 2);
      p.raised = false;
      p.good = 0;
    } else if (kept > 0.95) {
      p.good++;
      if (p.good >= p.needGood && level > 0) {
        this.rate = RATES[level - 1];
        p.raised = true;
        p.good = 0;
      }
    } else {
      p.good = 0;
    }
  }

  tick(dt, steps) {
    const began = performance.now();
    try {
      for (let i = 0; i < steps; i++) this.match.step(dt);
    } catch (err) {
      console.error(`[${this.lobby.code}] match error:`, err);
    }
    const live = this.players.filter(p => p.socket && p.socket.open);
    const out = this.match.collect(live.map(p => p.id));
    for (const p of live) {
      const buffered = p.socket.buffered;
      // A connection that can't keep up skips updates, then gets the whole state once it has caught up.
      if (buffered > 1024 * 1024) {
        p.stale = true;
        continue;
      }
      if (p.stale) {
        if (buffered > 64 * 1024) continue;
        send(p, `{"t":"full","time":${this.match.world.time},"d":${this.match.full()}}`);
        p.stale = false;
        continue;
      }
      send(p, out.get(p.id));
    }
    this.reportHealth(performance.now() - began);
    const summary = this.match.summary();
    if (summary.ended && !this.endSent) {
      this.endSent = true;
      const w = this.match.world;
      const winners = w.characters.filter(c => c.team === summary.winnerTeam).map(c => c.name);
      const msg = { t: 'end', winnerTeam: summary.winnerTeam, winners, time: w.time };
      for (const p of this.players) send(p, msg);
      console.log(`[${this.lobby.code}] match over after ${Math.round(w.time)}s. Winners: ${winners.join(', ') || 'nobody'}`);
      // Keep the world running a few seconds for the winning moment, then back to the lobby.
      setTimeout(() => this.finish(), 4000);
    }
  }

  // Every human's character is out (bots may still be fighting).
  humansOut() {
    const humans = this.match.world.characters.filter(c => c.humanId !== undefined);
    return humans.length > 0 && humans.every(c => !c.alive);
  }

  endNow(by) {
    const w = this.match.world;
    if (w.ended) return;
    w.ended = true;
    w.winnerTeam = null;
    console.log(`[${this.lobby.code}] ${by.name} ended the match (every player was out)`);
  }

  input(player, msg) {
    this.match.input(player.id, msg);
  }

  command(player, cmd) {
    this.match.command(player.id, cmd);
  }

  finish() {
    if (!this.running) return;
    this.stop();
    const lobby = this.lobby;
    if (lobby.match === this) {
      lobby.match = null;
      for (const p of lobby.players) p.ready = false;
      // Players who left during the match are gone for good now.
      lobby.players = lobby.players.filter(p => p.socket && p.socket.open);
      if (!lobby.players.length) {
        lobbies.delete(lobby.code);
        return;
      }
      if (!lobby.players.some(p => p.id === lobby.hostId)) lobby.hostId = lobby.players[0].id;
      fixTeams(lobby);
      broadcastLobby(lobby);
    }
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
  }
}

// ---- Messages from browsers ----

function onMessage(player, raw) {
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch (err) {
    return;
  }
  if (!msg || typeof msg.t !== 'string') return;
  const lobby = player.lobby;
  const isHost = lobby && lobby.hostId === player.id;
  switch (msg.t) {
    case 'i':
      if (lobby && lobby.match) lobby.match.input(player, msg);
      return;
    case 'cmd':
      if (lobby && lobby.match && msg.cmd) lobby.match.command(player, msg.cmd);
      return;
    case 'endMatch':
      // Only the host, and only once every human in the match is out.
      if (isHost && lobby.match && lobby.match.humansOut()) lobby.match.endNow(player);
      return;
    case 'devAuth': {
      // The answer goes to this player only. Nobody else hears about it.
      const result = checkDevPassword(player.ip, msg.password);
      if (result.ok) player.dev = true;
      send(player, { t: 'devAuth', ok: result.ok, text: result.text || null });
      return;
    }
    case 'dev': {
      if (!player.dev || !lobby || !lobby.match || !msg.cmd) return;
      const flags = lobby.match.match.dev(player.id, msg.cmd);
      if (flags) send(player, { t: 'devState', flags });
      return;
    }
    case 'hello':
      if (msg.protocol !== PROTOCOL) send(player, { t: 'error', text: 'Your game is a different version from the server. Refresh the page.' });
      // Names and looks are locked in once a match starts.
      if (lobby && lobby.match) return;
      player.looks = cleanLooks(msg);
      if (lobby) {
        const others = { players: lobby.players.filter(p => p !== player) };
        player.name = uniqueName(others, cleanName(msg.name));
        broadcastLobby(lobby);
      } else {
        player.name = cleanName(msg.name);
      }
      return;
    case 'create': {
      if (lobby) leaveLobby(player);
      const code = newCode();
      const created = {
        code, hostId: player.id, players: [], match: null,
        settings: { mode: 'solo', difficulty: 'normal', boss: false, fair: false, map: 'random' },
      };
      lobbies.set(code, created);
      player.lobby = created;
      player.ready = false;
      player.team = 0;
      created.players.push(player);
      fixTeams(created);
      console.log(`[${code}] lobby created by ${player.name}`);
      broadcastLobby(created);
      return;
    }
    case 'join': {
      const code = String(msg.code || '').toUpperCase().replace(/[^A-Z]/g, '');
      const target = lobbies.get(code);
      if (!target) {
        send(player, { t: 'error', text: `No lobby with the code ${code || '(empty)'}. Check the code with your host.` });
        return;
      }
      if (target === lobby) return;
      if (target.match) {
        send(player, { t: 'error', text: 'That lobby is in a match right now. Join when it is back in the lobby.' });
        return;
      }
      if (target.players.length >= MAX_PLAYERS) {
        send(player, { t: 'error', text: `That lobby is full (${MAX_PLAYERS} players).` });
        return;
      }
      if (lobby) leaveLobby(player);
      player.name = uniqueName(target, player.name);
      player.lobby = target;
      player.ready = false;
      player.team = null;
      target.players.push(player);
      fixTeams(target);
      console.log(`[${code}] ${player.name} joined`);
      broadcastLobby(target);
      return;
    }
    case 'leave':
      leaveLobby(player);
      send(player, { t: 'left' });
      return;
    case 'settings': {
      if (!isHost || lobby.match) return;
      const s = lobby.settings;
      if (MODES.includes(msg.mode)) s.mode = msg.mode;
      if (GAME.DIFFICULTIES[msg.difficulty]) s.difficulty = msg.difficulty;
      if (typeof msg.boss === 'boolean') s.boss = msg.boss;
      if (typeof msg.fair === 'boolean') s.fair = msg.fair;
      if (msg.map === 'random' || GAME.MAP_THEMES[msg.map]) s.map = msg.map;
      fixTeams(lobby);
      broadcastLobby(lobby);
      return;
    }
    case 'team': {
      if (!lobby || lobby.match) return;
      const { teams, size } = teamSlots(lobby);
      const team = Number(msg.team);
      if (!Number.isInteger(team) || team < 0 || team >= teams) return;
      if (lobby.players.filter(p => p !== player && p.team === team).length >= size) {
        send(player, { t: 'error', text: 'That team is full.' });
        return;
      }
      player.team = team;
      broadcastLobby(lobby);
      return;
    }
    case 'ready':
      if (!lobby || lobby.match) return;
      player.ready = !!msg.ready;
      broadcastLobby(lobby);
      return;
    case 'start': {
      if (!isHost || lobby.match) return;
      const waiting = lobby.players.filter(p => p.id !== lobby.hostId && !p.ready);
      if (waiting.length) {
        send(player, { t: 'error', text: `Waiting for ${waiting.map(p => p.name).join(', ')} to be ready.` });
        return;
      }
      fixTeams(lobby);
      try {
        lobby.match = new MatchRunner(lobby);
      } catch (err) {
        console.error(`[${lobby.code}] could not start the match:`, err);
        lobby.match = null;
        send(player, { t: 'error', text: 'The server could not start the match. See the server window for details.' });
        return;
      }
      broadcastLobby(lobby);
      return;
    }
    case 'abort':
      // The host can end a match early and bring everyone back to the lobby.
      if (isHost && lobby.match) {
        for (const p of lobby.players) send(p, { t: 'end', aborted: true });
        lobby.match.finish();
      }
      return;
    case 'resume':
      if (lobby && lobby.match) lobby.match.sendStart(player);
      return;
    default:
  }
}

// ---- Start up ----

const server = http.createServer(serveFile);
const wss = new WebSocketServer(server, '/ws');

wss.on('connection', socket => {
  let player = null;
  socket.once('message', first => {
    let msg = null;
    try {
      msg = JSON.parse(first);
    } catch (err) {
      // ignore
    }
    // Coming back after a dropped connection: the token picks up the same player.
    if (msg && msg.t === 'hello' && msg.token) {
      for (const p of players.values()) {
        if (p.token === msg.token && (!p.socket || !p.socket.open)) {
          player = p;
          break;
        }
      }
    }
    if (!player) {
      player = { id: nextPlayerId++, token: crypto.randomBytes(12).toString('hex'), name: 'Player', looks: cleanLooks({}), lobby: null, ready: false, team: null };
      players.set(player.id, player);
    }
    player.socket = socket;
    player.stale = false;
    onMessage(player, first);
    player.ip = socket.ip || 'unknown';
    send(player, { t: 'welcome', id: player.id, token: player.token, protocol: PROTOCOL });
    if (player.lobby) {
      broadcastLobby(player.lobby);
      if (player.lobby.match) player.lobby.match.sendStart(player);
    }
    socket.on('message', raw => badnet.work(() => onMessage(player, raw)));
    socket.on('close', () => {
      const lobby = player.lobby;
      if (!lobby) {
        players.delete(player.id);
        return;
      }
      // In a match your character stays (and you can reconnect). In the lobby you leave after a moment.
      if (lobby.match) {
        broadcastLobby(lobby);
        return;
      }
      setTimeout(() => {
        if (!player.socket || !player.socket.open) {
          leaveLobby(player);
          players.delete(player.id);
        }
      }, 15000);
      broadcastLobby(lobby);
    });
  });
});

badnet.listen(server, PORT, HOST, () => {
  const addresses = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) addresses.push(a.address);
  }
  console.log('Zone Out server is running.');
  console.log(`  On this computer:      http://localhost:${PORT}`);
  for (const a of addresses) console.log(`  On the same Wi-Fi:     http://${a}:${PORT}`);
  console.log(`  Dev controls:          ${DEV_DIGEST ? 'on (password set in ZONE_OUT_DEV_PASSWORD)' : 'off (set ZONE_OUT_DEV_PASSWORD to turn them on)'}`);
  console.log(`  Updates per second:    ${TICK_RATE}`);
  if (badnet.describe()) console.log(`  BAD CONNECTION TEST:   ${badnet.describe()}`);
  console.log('Press Ctrl+C to stop.');
});
