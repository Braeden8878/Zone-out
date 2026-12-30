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
    this.armedOp = null;
    this.armedBtn = null;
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
    this.disarm();
    clearInterval(this.targetTimer);
    this.targetTimer = null;
    this.targetSelect = null;
    this.targetKey = null;
    this.secretBtn = null;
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
    panel.append(this.profileControls());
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

    // Who items and quick buttons go to: you, or a teammate.
    const giveRow = el('label', 'dev-row dev-give');
    this.targetSelect = document.createElement('select');
    this.targetSelect.addEventListener('change', () => this.updateSecret());
    giveRow.append(el('span', '', 'Give to'), this.targetSelect);
    panel.append(giveRow);

    // The item spawner: a picture of every item, in tabs.
    const tabs = el('div', 'dev-tabs');
    this.grid = el('div', 'dev-grid');
    const tabList = [['weapon', 'Weapons'], ['throwable', 'Throwables'], ['consumable', 'Heals and Shields'], ['ammo', 'Ammo']];
    for (const [kind, text] of tabList) {
      const tab = el('button', 'dev-tab', text);
      tab.type = 'button';
      tab.addEventListener('click', () => {
        for (const t of tabs.children) t.classList.toggle('active', t === tab);
        this.showGrid(kind);
      });
      tabs.append(tab);
    }
    tabs.firstChild.classList.add('active');
    panel.append(tabs, this.grid);
    this.showGrid('weapon');

    const quick = el('div', 'dev-buttons');
    for (const [op, text] of [['heal', 'Full heal + shield'], ['maxAmmo', 'Max ammo'], ['stack', 'Grenades + heals']]) {
      const b = el('button', 'btn btn-tiny btn-secondary', text);
      b.addEventListener('click', () => this.run({ op, to: this.target() }));
      quick.append(b);
    }
    panel.append(quick);

    // The dev-only Mythic. Only ever for you.
    const secretItem = createWeaponItem('devSniper', MYTHIC);
    this.secretBtn = el('button', 'dev-secret');
    this.secretBtn.type = 'button';
    this.secretBtn.append(iconCanvas(secretItem, 40), el('span', '', `${WEAPONS.devSniper.name} (secret Mythic)`));
    this.secretBtn.addEventListener('click', () => this.run({ op: 'give', kind: 'weapon', id: 'devSniper', tier: MYTHIC }));
    panel.append(this.secretBtn);

    // Spawns: next to you, or (with the pin) wherever you click on the map next.
    const tele = el('button', 'btn btn-tiny btn-secondary', 'Teleport');
    tele.addEventListener('click', () => this.arm('teleport', tele, 'Teleport'));
    panel.append(tele);
    for (const [op, text] of [['supply', 'Supply drop'], ['ultimate', 'Ultimate Supply Drop'], ['boss', 'Spawn boss']]) {
      const row = el('div', 'dev-row dev-spawn');
      const here = el('button', 'btn btn-tiny btn-secondary', text);
      here.addEventListener('click', () => this.run({ op }));
      const pin = el('button', 'btn btn-tiny btn-secondary dev-pin', 'At map click');
      pin.title = 'Then click the map (M), the minimap or the screen';
      pin.addEventListener('click', () => this.arm(op, pin, 'At map click'));
      row.append(here, pin);
      panel.append(row);
    }
    const kill = el('button', 'btn btn-tiny btn-secondary', 'Kill all bots');
    kill.addEventListener('click', () => this.run({ op: 'killBots' }));
    // For trying reboots (and, online, the host's End Match): you go out like a storm elimination.
    const out = el('button', 'btn btn-tiny btn-secondary', 'Eliminate me');
    out.addEventListener('click', () => this.run({ op: 'eliminateSelf' }));
    panel.append(kill, out);

    this.mount(panel);
    this.updateNote();
    this.updateTargets();
    this.targetTimer = setInterval(() => this.updateTargets(), 1000);
  }

  // ---- Profile: your level and coins (saved on this computer; works in menus and in matches) ----

  profileControls() {
    const box = el('div', 'dev-profile');
    this.profileInfo = el('p', 'field-note dev-profile-info', '');
    const levelRow = el('div', 'dev-row dev-level');
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '1';
    input.max = '200';
    input.className = 'dev-level-input';
    input.value = String(Progress.profile.level);
    input.addEventListener('keydown', e => e.stopPropagation());
    const set = el('button', 'btn btn-tiny btn-secondary', 'Set level');
    set.type = 'button';
    set.addEventListener('click', () => this.setLevel(input.value));
    levelRow.append(el('span', '', 'Level'), input, set);
    box.append(el('span', 'field-label', 'Profile'), this.profileInfo, levelRow);
    const quick = el('div', 'dev-buttons');
    // Every level that unlocks a character, for the demo.
    for (const level of [...new Set(CHARACTER_ORDER.map(id => Progress.characterLevel(id)).filter(l => l > 1))]) {
      const b = el('button', 'btn btn-tiny btn-secondary', `Lv ${level}`);
      b.type = 'button';
      b.addEventListener('click', () => {
        input.value = String(level);
        this.setLevel(level);
      });
      quick.append(b);
    }
    box.append(quick);
    const coins = el('div', 'dev-buttons');
    for (const amount of [1000, 5000, 25000]) {
      const b = el('button', 'btn btn-tiny btn-secondary', `+${amount.toLocaleString()} coins`);
      b.type = 'button';
      b.addEventListener('click', () => {
        Progress.devAddCoins(amount);
        this.afterProfileChange();
      });
      coins.append(b);
    }
    box.append(coins);
    this.levelInput = input;
    this.updateProfileInfo();
    return box;
  }

  setLevel(value) {
    const ups = Progress.devSetLevel(value);
    // Popups only for the levels that unlock a character to buy.
    for (const up of ups) if (up.characters && up.characters.length) this.game.menus.queueLevelUp(up);
    this.afterProfileChange();
  }

  afterProfileChange() {
    const menus = this.game.menus;
    this.updateProfileInfo();
    if (this.levelInput) this.levelInput.value = String(Progress.profile.level);
    menus.renderCharacters();
    if (menus.current === 'shop') menus.renderShop();
    if (menus.current === 'menu') menus.refreshMenu();
    if (menus.current === 'pass') menus.renderPass();
  }

  updateProfileInfo() {
    if (!this.profileInfo) return;
    const p = Progress.profile;
    const next = CHARACTER_ORDER.find(id => !Progress.ownsCharacter(id) && !Progress.levelReached(id));
    this.profileInfo.textContent = `Level ${p.level}, ${p.coins.toLocaleString()} coins.${next ? ` Next character: ${CHARACTERS[next].name} at level ${Progress.characterLevel(next)}.` : ' Every character is unlockable.'}`;
  }

  // ---- Item spawner ----

  // Every item of one kind, as pictures. The secret Minigun Sniper has its own button.
  showGrid(kind) {
    const grid = this.grid;
    grid.textContent = '';
    grid.classList.remove('picking');
    let entries;
    if (kind === 'weapon') {
      entries = Object.keys(WEAPONS).filter(id => !WEAPONS[id].secret).map(id => {
        const tiers = devTiers('weapon', id);
        return { id, name: WEAPONS[id].name, item: createWeaponItem(id, clamp(4, tiers[0], tiers[tiers.length - 1])) };
      });
    } else if (kind === 'throwable') {
      entries = Object.keys(THROWABLES).map(id => ({ id, name: THROWABLES[id].name, item: createThrowableItem(id, 4, 1) }));
    } else if (kind === 'consumable') {
      entries = CONSUMABLE_ORDER.map(id => ({ id, name: CONSUMABLES[id].name, item: createConsumableItem(id, 1) }));
    } else {
      entries = Object.keys(AMMO_TYPES).map(id => ({ id, name: AMMO_TYPES[id].name, item: createAmmoItem(id, 1) }));
    }
    // The Self Revive Kit lives with the heals.
    if (kind === 'consumable') entries.push({ id: 'selfRevive', kind: 'revive', name: SELF_REVIVE.name, item: createSelfReviveItem() });
    for (const e of entries) {
      const cell = el('button', 'dev-cell');
      cell.type = 'button';
      cell.title = e.name;
      cell.append(iconCanvas(e.item, 44), el('span', '', e.name));
      cell.addEventListener('click', () => {
        const tiers = devTiers(kind, e.id);
        if (tiers) this.showRarities(kind, e, tiers);
        else this.run({ op: 'give', kind: e.kind || kind, id: e.id, to: this.target() });
      });
      grid.append(cell);
    }
    this.gridKind = kind;
  }

  // The rarities one item comes in, each in its colour. Picking one gives it.
  showRarities(kind, entry, tiers) {
    const grid = this.grid;
    grid.textContent = '';
    grid.classList.add('picking');
    const head = el('div', 'dev-pick-head');
    head.append(el('strong', '', entry.name), el('span', '', 'Pick a rarity'));
    grid.append(head);
    for (const tier of tiers) {
      const r = RARITIES[tier];
      const b = el('button', `dev-rarity${tier === MYTHIC ? ' mythic' : ''}`);
      b.type = 'button';
      b.style.setProperty('--rarity', r.color);
      const item = kind === 'weapon' ? createWeaponItem(entry.id, tier) : createThrowableItem(entry.id, tier, 1);
      b.append(iconCanvas(item, 34), el('span', '', r.name));
      b.addEventListener('click', () => {
        this.run({ op: 'give', kind, id: entry.id, tier, to: this.target() });
        this.showGrid(kind);
      });
      grid.append(b);
    }
    const back = el('button', 'btn btn-tiny btn-secondary dev-back', 'Back');
    back.addEventListener('click', () => this.showGrid(kind));
    grid.append(back);
  }

  // The teammate picked in "Give to", or '' for you.
  target() {
    return this.targetSelect ? this.targetSelect.value : '';
  }

  // Keeps the "Give to" list in step with who's on your team and still in.
  updateTargets() {
    const select = this.targetSelect;
    if (!select || !this.node) return;
    const game = this.game;
    const me = game.player;
    const names = this.inMatch() && me ? game.characters.filter(c => c !== me && c.alive && c.team === me.team).map(c => c.name) : [];
    const key = names.join('\n');
    if (key !== this.targetKey) {
      this.targetKey = key;
      const keep = select.value;
      select.textContent = '';
      select.append(new Option('Me', ''));
      for (const name of names) select.append(new Option(name, name));
      select.value = names.includes(keep) ? keep : '';
    }
    this.updateNote();
    this.updateSecret();
  }

  // The secret sniper can only go to you.
  updateSecret() {
    if (!this.secretBtn) return;
    const mine = !this.target();
    this.secretBtn.disabled = !mine;
    this.secretBtn.title = mine ? 'Only you can have it. It vanishes if you drop it or die.' : 'This one can\'t be given to teammates.';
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

  // ---- Map clicks (teleport and spawns) ----

  // The next click on the map, minimap or screen picks the spot for `op` instead of shooting.
  arm(op, button, text) {
    const again = this.teleportArmed && this.armedOp === op;
    this.disarm();
    if (again) return;
    this.teleportArmed = true;
    this.armedOp = op;
    this.armedBtn = button;
    this.armedText = text;
    button.textContent = 'Now click the map (M), minimap or screen';
    button.classList.add('armed');
  }

  disarm() {
    this.teleportArmed = false;
    if (this.armedBtn) {
      this.armedBtn.textContent = this.armedText;
      this.armedBtn.classList.remove('armed');
    }
    this.armedBtn = null;
    this.armedOp = null;
  }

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
    this.run({ op: this.armedOp || 'teleport', x: Math.round(spot.x), y: Math.round(spot.y) });
    this.disarm();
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
