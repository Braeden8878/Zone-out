// The dev controls panel (the cheats themselves are in dev.js).
//
// It opens from a tiny dot in the bottom left corner of the screen, styled to blend in, which asks
// for a password first:
//   - in single player, the password is hashed and compared with DEV.passwordHash in config.js;
//   - online, it goes to the server only, which compares it with its ZONE_OUT_DEV_PASSWORD
//     environment variable and answers just you. Other players never hear about it.
// Once unlocked, the panel works until the page is reloaded.

class DevPanel {
  constructor(game) {
    this.game = game;
    this.unlockedLocal = false;
    this.unlockedOnline = false;
    this.flags = { god: false, ammo: false, speed: false, radar: false };
    this.node = null;
    this.teleportArmed = false;
    this.dot = document.createElement('button');
    this.dot.className = 'dev-dot';
    this.dot.type = 'button';
    this.dot.tabIndex = -1;
    this.dot.setAttribute('aria-hidden', 'true');
    this.dot.addEventListener('click', e => {
      e.stopPropagation();
      this.dot.blur();
      this.toggle();
    });
    document.body.append(this.dot);
    // While teleport is armed, a click on the game picks the spot instead of shooting.
    game.canvas.addEventListener('mousedown', e => this.onCanvasClick(e), true);
  }

  // Online whenever you're in a lobby or an online match: then the server decides.
  get online() {
    const o = this.game.online;
    return !!(this.game.net || (o && o.lobby));
  }

  get unlocked() {
    return this.online ? this.unlockedOnline : this.unlockedLocal;
  }

  toggle() {
    if (this.node) {
      this.close();
      return;
    }
    if (this.unlocked) this.openPanel();
    else this.openLogin();
  }

  close() {
    if (this.node) this.node.remove();
    this.node = null;
    this.teleportArmed = false;
  }

  // ---- Password ----

  openLogin() {
    this.close();
    const box = el('form', 'dev-panel dev-login');
    box.append(el('h3', '', 'Password'));
    const input = document.createElement('input');
    input.type = 'password';
    input.className = 'mp-input';
    input.autocomplete = 'off';
    const note = el('p', 'field-note', '');
    const row = el('div', 'dev-row');
    const ok = el('button', 'btn btn-tiny', 'Unlock');
    ok.type = 'submit';
    const cancel = el('button', 'btn btn-tiny btn-secondary', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', () => this.close());
    row.append(ok, cancel);
    box.append(input, note, row);
    box.addEventListener('submit', e => {
      e.preventDefault();
      const password = input.value;
      input.value = '';
      if (!password) return;
      if (this.online) {
        if (!this.game.online.connected) {
          note.textContent = 'Not connected to the server.';
          return;
        }
        note.textContent = 'Checking...';
        this.game.online.send({ t: 'devAuth', password });
        return;
      }
      if (devPasswordMatches(password)) {
        this.unlockedLocal = true;
        this.openPanel();
      } else {
        note.textContent = 'Wrong password.';
      }
    });
    box.addEventListener('keydown', e => {
      if (e.key === 'Escape') this.close();
    });
    this.loginNote = note;
    this.mount(box);
    input.focus();
  }

  // The server's answer to an online password.
  onAuth(msg) {
    if (msg.ok) {
      this.unlockedOnline = true;
      this.openPanel();
      // Flags you turned on before (single player or an earlier match) carry over.
      this.sendFlags();
    } else if (this.node && this.loginNote) {
      this.loginNote.textContent = msg.text || 'Wrong password.';
    }
  }

  // ---- The panel ----

  openPanel() {
    this.close();
    const game = this.game;
    const panel = el('div', 'dev-panel');
    panel.append(el('h3', '', 'Dev Controls'), el('p', 'field-note dev-note', ''));
    const toggles = [['god', 'God mode'], ['ammo', 'Infinite ammo'], ['speed', 'Speed boost'], ['radar', 'See everyone on the map']];
    for (const [op, text] of toggles) {
      const row = el('label', 'dev-row');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = this.flags[op];
      box.addEventListener('change', () => {
        this.flags[op] = box.checked;
        if (op === 'radar') game.devRadar = box.checked;
        else this.run({ op, on: box.checked });
      });
      row.append(box, el('span', '', text));
      panel.append(row);
    }
    const give = el('div', 'dev-row dev-give');
    const weapon = document.createElement('select');
    for (const [id, w] of Object.entries(WEAPONS)) weapon.append(new Option(w.name, id));
    const tier = document.createElement('select');
    RARITIES.forEach((r, i) => tier.append(new Option(r.name, i)));
    const giveBtn = el('button', 'btn btn-tiny', 'Give');
    giveBtn.addEventListener('click', () => this.run({ op: 'give', weaponId: weapon.value, tier: Number(tier.value) }));
    give.append(weapon, tier, giveBtn);
    panel.append(give);
    const tele = el('button', 'btn btn-tiny btn-secondary', 'Teleport');
    tele.addEventListener('click', () => {
      this.teleportArmed = !this.teleportArmed;
      tele.textContent = this.teleportArmed ? 'Now click the map (M), minimap or screen' : 'Teleport';
    });
    this.teleBtn = tele;
    const supply = el('button', 'btn btn-tiny btn-secondary', 'Spawn supply drop');
    supply.addEventListener('click', () => this.run({ op: 'supply' }));
    const kill = el('button', 'btn btn-tiny btn-secondary', 'Kill all bots');
    kill.addEventListener('click', () => this.run({ op: 'killBots' }));
    panel.append(tele, supply, kill);
    this.mount(panel);
    this.updateNote();
  }

  mount(node) {
    node.addEventListener('mousedown', e => e.stopPropagation());
    document.getElementById('overlay').append(node);
    this.node = node;
  }

  inMatch() {
    const game = this.game;
    if (game.net) return !!(game.online.match && !game.online.match.waiting);
    return !game.demo && ['playing', 'inventory', 'paused', 'looting'].includes(game.state);
  }

  updateNote() {
    if (!this.node) return;
    const note = this.node.querySelector('.dev-note');
    if (note) note.textContent = this.inMatch() ? (this.online ? 'Online match' : 'Single player') : 'Start a match to use these.';
  }

  // Runs a command: on the server online, or right here in single player.
  run(cmd) {
    this.updateNote();
    if (!this.inMatch()) return;
    const game = this.game;
    if (game.net) game.online.send({ t: 'dev', cmd });
    else runDevCommand(game, game.player, cmd);
  }

  // Online: the server's copy of your flags (it starts each match with them off).
  sendFlags() {
    if (!this.game.net || !this.unlockedOnline) return;
    for (const op of ['god', 'ammo', 'speed']) if (this.flags[op]) this.game.online.send({ t: 'dev', cmd: { op, on: true } });
    this.game.devRadar = this.flags.radar;
  }

  // Single player: your flags apply to whoever you're playing this match.
  applyFlags(ch) {
    if (!this.unlockedLocal || this.online) return;
    ch.devGod = this.flags.god;
    ch.devAmmo = this.flags.ammo;
    ch.devSpeed = this.flags.speed;
    this.game.devRadar = this.flags.radar;
  }

  // ---- Teleport ----

  onCanvasClick(e) {
    if (!this.teleportArmed || e.button !== 0 || !this.inMatch()) return;
    // Stops the game's own mouse handler on the canvas too, so the click doesn't also shoot.
    e.stopImmediatePropagation();
    e.preventDefault();
    const game = this.game;
    const size = game.map.size;
    let spot;
    if (game.showBigMap) {
      const s = Math.min(game.width - 80, game.height - 110);
      spot = { x: ((e.clientX - (game.width - s) / 2) / s) * size, y: ((e.clientY - 60) / s) * size };
    } else {
      const ms = game.player.dropState === 'bus' ? 280 : 200;
      const mx = game.width - ms - 14;
      const my = 14;
      if (e.clientX >= mx && e.clientX <= mx + ms && e.clientY >= my && e.clientY <= my + ms) {
        spot = { x: ((e.clientX - mx) / ms) * size, y: ((e.clientY - my) / ms) * size };
      } else {
        spot = game.camera.screenToWorld(e.clientX, e.clientY);
      }
    }
    this.run({ op: 'teleport', x: Math.round(spot.x), y: Math.round(spot.y) });
    this.teleportArmed = false;
    if (this.teleBtn) this.teleBtn.textContent = 'Teleport';
    game.showBigMap = false;
  }
}

// Dev radar: every living character on the minimap and the big map, for the dev player only.
function drawDevRadar(ctx, game, x, y, size) {
  if (!game.devRadar || game.demo) return;
  const s = size / game.map.size;
  for (const ch of game.characters) {
    if (!ch.alive || ch === game.player) continue;
    ctx.fillStyle = ch.isPlayer ? '#ffffff' : '#ff5a5f';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    circlePath(ctx, x + ch.x * s, y + ch.y * s, ch.isPlayer ? 4 : 3);
    ctx.fill();
    ctx.stroke();
  }
}
