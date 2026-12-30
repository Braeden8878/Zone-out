// Runs inside the game's sandbox (see sandbox.js), next to the game's own scripts: it sets up one
// online match with several human players and runs it. The rules are the game's own: this file
// only feeds each player's input in, and collects what each browser needs to hear about.
//
// Feedback: the game code checks `world.player` for "is this about the person at the keyboard?".
// On the server `world.player` is whoever the code is currently acting for (`world.ctx`): the
// player whose input is being applied, whose bullet hit, who opened the chest. Toasts, hit markers,
// screen shakes and the like made while acting for someone go only to that player. Effects and
// sounds with a position go to everyone close enough to see or hear them.

function createServerMatch(opts) {
  const game = Object.create(Game.prototype);
  const personal = new Map();
  const shared = [];

  game.server = true;
  game.settings = { ...DEFAULT_SETTINGS, mode: opts.mode, boss: !!opts.boss, difficulty: opts.difficulty, fairTraits: !!opts.fair };
  game.best = { ...DEFAULT_BEST };
  game.humans = opts.players;
  game.forceMode = opts.mode;
  game.forceBoss = !!opts.boss;
  if (opts.modifier) game.forceModifier = opts.modifier;
  game.state = 'playing';
  game.spectateBar = { hidden: true };
  game.ctx = null;
  game.nobody = Object.assign(new Character('Nobody', -99999, -99999, '#ffffff', true), { alive: false, team: -99 });
  game.ended = false;
  game.endTimer = 0;
  Progress.load();

  const say = (...event) => {
    if (!game.ctx || game.ctx.humanId === undefined) return false;
    const list = personal.get(game.ctx.humanId) || [];
    list.push(event);
    personal.set(game.ctx.humanId, list);
    return true;
  };
  game.say = say;
  game.sayTo = (ch, ...event) => {
    if (!ch || ch.humanId === undefined) return;
    const list = personal.get(ch.humanId) || [];
    list.push(event);
    personal.set(ch.humanId, list);
  };

  // `world.player` and `world.focus` are whoever the code is acting for.
  Object.defineProperty(game, 'player', { get() { return game.ctx || game.nobody; }, set() {} });
  Object.defineProperty(game, 'focus', { get() { return game.ctx || game.nobody; }, set() {} });
  // Personal feedback the game sets as plain fields.
  Object.defineProperty(game, 'hitMarker', { get: () => ({ time: -9, kill: false }), set: v => v && say('hit', !!v.kill) });
  Object.defineProperty(game, 'elimBanner', { get: () => null, set: v => v && say('elim', v.name, v.left) });
  Object.defineProperty(game, 'slowMo', { get: () => null, set: v => v && say('slowmo') });
  Object.defineProperty(game, 'zoomPunch', { get: () => 0, set: v => v > 0 && say('zoom', v) });
  Object.defineProperty(game, 'hurtFlash', { get: () => 0, set() {} });
  Object.defineProperty(game, 'pendingDamage', { get: () => 0, set: v => v > 0 && say('dmg', Math.round(v)) });

  // Runs something for everyone instead of the player being acted for: dev spawns, whose
  // announcements and sounds everyone should get.
  game.asEveryone = fn => {
    const prev = game.ctx;
    game.ctx = null;
    try {
      return fn();
    } finally {
      game.ctx = prev;
    }
  };

  game.withCtx = (ch, fn) => {
    if (!ch || ch.humanId === undefined || game.ctx === ch) return fn();
    const prev = game.ctx;
    game.ctx = ch;
    try {
      return fn();
    } finally {
      game.ctx = prev;
    }
  };

  game.toast = (text, color, item) => say('toast', text, color || '#ffffff', item ? enc.args([item])[0] : null);
  game.showBanner = (text, color, sub) => {
    if (!say('banner', text, color, sub || null)) shared.push({ s: JSON.stringify(['banner', text, color, sub || null]) });
  };
  game.trackProgress = (event, data = {}, amount = 1) => say('track', event, data, amount);
  game.trackChest = tier => say('chest', tier);
  game.flushDamage = () => {};
  game.updateFocus = () => {};
  game.announceLocation = () => {};
  game.camera = {
    x: 0, y: 0, zoom: 1, trauma: 0,
    shake: amount => say('shake', netRound(amount)),
    kick: (angle, amount) => say('kick', netRound(angle), netRound(amount)),
    screenToWorld: (x, y) => ({ x, y }),
    view: () => ({ x0: -1e9, y0: -1e9, x1: 1e9, y1: 1e9 }),
    snapTo() {}, setZoom() {}, follow() {}, update() {}, resize() {}, apply() {},
    mouseLead: () => ({ x: 0, y: 0 }),
  };
  game.menus = {
    lootBox: null, merging: false, current: null,
    openLoot: box => say('loot', enc.args([box])[0]),
    checkLoot() {}, closeLoot() {}, hideAll() {}, show() {}, lootKeys() {},
  };

  // One character per human, placed so each team's humans come first in its block of slots.
  game.createCharacters = function (botCount) {
    const total = botCount + 1;
    const mode = SQUAD_MODES[this.forceMode] || SQUAD_MODES.solo;
    const size = mode.size > 1 ? mode.size : 1;
    const slots = new Array(total).fill(null);
    if (size > 1) {
      const used = new Array(mode.teams).fill(0);
      const place = h => {
        let team = Number.isInteger(h.team) && h.team >= 0 && h.team < mode.teams && used[h.team] < size ? h.team : -1;
        if (team < 0) team = used.findIndex(n => n > 0 && n < size);
        if (team < 0) team = used.findIndex(n => n < size);
        slots[team * size + used[team]] = h;
        used[team]++;
      };
      for (const h of this.humans) place(h);
    } else {
      this.humans.forEach((h, i) => { slots[i] = h; });
    }
    const taken = new Set(this.humans.map(h => h.name));
    const types = Object.keys(BOT_TYPES);
    this.characters = slots.map((h, i) => {
      if (h) {
        const melee = MELEE[h.melee] ? h.melee : this.theme.melee;
        const ch = new Character(h.name, 0, 0, h.color || SKINS[0].color, true, melee);
        ch.pattern = h.pattern || null;
        ch.cosmetics = h.cosmetics || {};
        setCharacter(ch, h.character, this.fairTraits());
        ch.humanId = h.id;
        return ch;
      }
      const color = CHARACTER_COLORS[i % CHARACTER_COLORS.length];
      const ch = new Character(makeUsername(taken), 0, 0, color, false, this.theme.melee);
      ch.botType = types[i % types.length];
      ch.brain = createBrain(ch.botType, this.difficulty);
      ch.inventory.carry = ch.botType;
      setCharacter(ch, botCharacter(ch.botType), this.fairTraits());
      const looks = randomBotLooks(ch.botType, color);
      ch.color = looks.color;
      ch.pattern = looks.pattern;
      ch.cosmetics = looks.cosmetics;
      return ch;
    });
  };

  // The match ends when one team (or one player) is left.
  game.checkMatchEnd = function (dt) {
    if (this.ended) return;
    const teams = teamsAlive(this);
    if (teams.size > 1) return;
    this.endTimer += dt;
    if (this.endTimer < 2) return;
    this.ended = true;
    this.winnerTeam = teams.size ? [...teams][0] : null;
  };

  // ---- Effects and sounds: recorded and sent to the browsers ----

  const pos = args => {
    const a = args[0];
    if (typeof a === 'number' && typeof args[1] === 'number') return [a, args[1]];
    if (a && typeof a.x === 'number') return [a.x, a.y];
    if (Array.isArray(a) && a[0] && typeof a[0].x === 'number') return [a[0].x, a[0].y];
    return null;
  };
  // Put in place after setupMatch, which gives the game a plain Effects of its own.
  const effectsRelay = new Proxy({}, {
    get(target, name) {
      if (name === 'high') return true;
      // Each browser moves its own particles along, and draws its own tracers and footsteps.
      if (name === 'update' || name === 'tracerFade' || name === 'footstep') return () => {};
      if (name === 'cull') return null;
      if (name === 'isCulled') return () => false;
      if (typeof Effects.prototype[name] !== 'function') return undefined;
      return (...args) => {
        const event = JSON.stringify(['fx', name, enc.args(args)]);
        if (name === 'damageNumber') say('raw', event);
        else shared.push({ s: event, p: pos(args), r: NET.eventRange, x: game.shooter });
      };
    },
    set() { return true; },
  });

  Sound.listenerX = -1e9;
  Sound.listenerY = -1e9;
  Sound.unlock = () => {};
  Sound.setListener = () => {};
  Sound.loop = () => {};
  Sound.setLoop = () => {};
  Sound.stopLoop = () => {};
  Sound.setBusVolume = () => {};
  Sound.play = (name, x, y, o) => {
    if (x === undefined || x === null) {
      if (!say('snd', name, o || null)) shared.push({ s: JSON.stringify(['snd', name, o || null]) });
      return;
    }
    shared.push({ s: JSON.stringify(['snd', name, netRound(x), netRound(y), o || null]), p: [x, y], r: NET.soundRange });
  };
  Sound.gun = (item, x, y) => {
    // The dev-only Minigun Sniper: everyone else hears the gun it passes for, its holder the real one.
    if (isSecretItem(item) && game.ctx && game.ctx.humanId !== undefined) {
      const shown = publicItem(item);
      shared.push({ s: JSON.stringify(['gun', { weaponId: shown.weaponId, tier: shown.tier }, netRound(x), netRound(y)]), p: [x, y], r: NET.soundRange, x: game.ctx.humanId });
      say('gun', { weaponId: item.weaponId, tier: item.tier }, netRound(x), netRound(y));
      return;
    }
    shared.push({ s: JSON.stringify(['gun', { weaponId: item.weaponId, tier: item.tier }, netRound(x), netRound(y)]), p: [x, y], r: NET.soundRange, x: game.shooter });
  };
  Sound.pickup = item => say('pickup', enc.args([item])[0]);
  Sound.chest = chest => {
    shared.push({ s: JSON.stringify(['chestSnd', netRound(chest.x), netRound(chest.y), chest.tier || null, !!chest.supply, !!chest.ultimate]), p: [chest.x, chest.y], r: NET.soundRange });
  };

  // ---- Acting for the right player ----

  // These are the game's own functions, reassigned in the shared scope all the scripts run in, so
  // every caller gets the wrapped version.
  const humanOr = ch => (ch && ch.humanId !== undefined ? ch : game.ctx);
  const baseDamage = damageCharacter;
  damageCharacter = function (world, target, amount, attacker, source) {
    return game.withCtx(humanOr(attacker), () => baseDamage(world, target, amount, attacker, source));
  };
  const baseEliminate = eliminate;
  eliminate = (world, target, attacker, source) => game.withCtx(humanOr(attacker), () => baseEliminate(world, target, attacker, source));
  const baseKnockDown = knockDown;
  knockDown = (world, ch, attacker, source) => game.withCtx(humanOr(attacker), () => baseKnockDown(world, ch, attacker, source));
  const baseDamageBoss = damageBoss;
  damageBoss = (world, amount, attacker, ...rest) => game.withCtx(humanOr(attacker), () => baseDamageBoss(world, amount, attacker, ...rest));
  const baseDefeatBoss = defeatBoss;
  defeatBoss = (world, killer, source) => game.withCtx(humanOr(killer), () => baseDefeatBoss(world, killer, source));
  const basePickUp = pickUpGroundItem;
  pickUpGroundItem = (world, ch, ...rest) => game.withCtx(humanOr(ch), () => basePickUp(world, ch, ...rest));
  const baseJumpOut = jumpOut;
  jumpOut = (world, ch) => game.withCtx(humanOr(ch), () => baseJumpOut(world, ch));
  const baseLand = land;
  land = (world, ch) => game.withCtx(humanOr(ch), () => baseLand(world, ch));
  const baseFinishRevive = finishRevive;
  finishRevive = (world, ch, reviver) => game.withCtx(humanOr(reviver), () => baseFinishRevive(world, ch, reviver));
  // A shot the shooter's browser already showed (see netPredictsShot): its flash, casing and sound
  // go to everyone else, but not back to the shooter.
  const baseFire = fireWeapon;
  fireWeapon = function (world, ch, item, ...rest) {
    if (ch.humanId === undefined || !netPredictsShot(item)) return baseFire(world, ch, item, ...rest);
    const prev = game.shooter;
    game.shooter = ch.humanId;
    try {
      return baseFire(world, ch, item, ...rest);
    } finally {
      game.shooter = prev;
    }
  };
  const baseUpdate = Character.prototype.update;
  Character.prototype.update = function (world, dt) {
    if (this.brain) {
      if (this.brain.resting) return;
      dt = Math.max(dt, this.brain.owed || 0);
      this.brain.owed = 0;
    }
    game.withCtx(this.humanId !== undefined ? this : game.ctx, () => baseUpdate.call(this, world, dt));
  };

  // Bots nobody can see take one bigger turn about seven times a second instead of twenty small
  // ones, and think a little less often. Everything near a player runs in full.
  const FAR_TURN = 0.14;
  const baseMove = Character.prototype.move;
  Character.prototype.move = function (world, dirX, dirY, dt) {
    // Bigger turns still walk in small steps, so nobody slips through a wall.
    const steps = this.brain ? Math.ceil(dt / 0.08) : 1;
    for (let i = 0; i < steps; i++) baseMove.call(this, world, dirX, dirY, dt / steps);
  };
  const baseUpdateBot = updateBot;
  updateBot = (world, bot, dt) => {
    const brain = bot.brain;
    brain.owed = (brain.owed === undefined ? -FAR_TURN * (bot.netTurn % 4) / 4 : brain.owed) + dt;
    brain.resting = bot.netFar && brain.owed < FAR_TURN;
    if (brain.resting) return;
    bot.netMoved = true;
    const before = brain.thinkTimer;
    baseUpdateBot(world, bot, Math.max(dt, brain.owed));
    if (bot.netFar && brain.thinkTimer > before) brain.thinkTimer += 0.2;
  };
  // What only a browser shows.
  updateDoors = () => {};
  updateRoofs = () => {};

  // Which bots are far from every player and from what every player is looking at.
  function markFar() {
    const spots = [];
    for (const [id, ch] of byHuman) {
      if (ch.alive) spots.push([ch.x, ch.y]);
      if (views.has(id)) spots.push(views.get(id));
    }
    const near = NET.nearRange * NET.nearRange;
    for (const ch of game.characters) {
      if (ch.humanId === undefined) ch.netFar = !spots.some(([x, y]) => distSq(x, y, ch.x, ch.y) < near);
    }
  }

  // Walls, crates and doors that break or open are sent as small change records, one per
  // obstacle (`mapChanges`), since every browser builds the same map from the seed.
  const changeOf = ob => {
    if (ob.netIndex === undefined) return null;
    if (!ob.netChange) {
      ob.netChange = { i: ob.netIndex };
      game.mapChanges.push(ob.netChange);
    }
    return ob.netChange;
  };
  const noteObstacle = ob => {
    const c = ob && changeOf(ob);
    if (!c) return;
    c.hp = ob.hp;
    c.dead = !!ob.dead;
    c.hit = ob.hitTime || 0;
    if (ob.kind === 'door') c.open = !!ob.open;
  };
  const baseDamageObstacle = damageObstacle;
  damageObstacle = (world, ob, ...rest) => {
    const r = baseDamageObstacle(world, ob, ...rest);
    noteObstacle(ob);
    return r;
  };
  const baseBreakObstacle = breakObstacle;
  breakObstacle = (world, ob, ...rest) => {
    const r = baseBreakObstacle(world, ob, ...rest);
    noteObstacle(ob);
    return r;
  };
  const baseSetDoorOpen = setDoorOpen;
  setDoorOpen = (world, door, ...rest) => {
    const r = baseSetDoorOpen(world, door, ...rest);
    if (r) noteObstacle(door);
    return r;
  };

  game.setupMatch(opts.themeId, opts.difficulty, false, opts.seed);
  game.mapChanges = [];
  game.map.obstacles.forEach((ob, i) => { ob.netIndex = i; });
  game.characters.forEach((ch, i) => { ch.netTurn = i; });
  game.humanTeams = new Set(game.characters.filter(c => c.humanId !== undefined).map(c => c.team));
  const enc = new NetEncoder(game);
  game.effects = effectsRelay;
  // Start the "already sent" record from the state everyone gets in full when they join.
  enc.encode(false);

  const byHuman = new Map();
  for (const ch of game.characters) if (ch.humanId !== undefined) byHuman.set(ch.humanId, ch);

  // ---- Input ----

  const inputs = new Map();
  const acks = new Map();
  const views = new Map();
  // Seconds of movement each player may still use (see step), and when their last input arrived.
  const credit = new Map();
  const heardAt = new Map();
  let stepCount = 0;
  let steppedAt = performance.now();

  function applyInput(ch, msg, dt) {
    Input.keys = new Set(Array.isArray(msg.k) ? msg.k : []);
    Input.pressed = new Set(Array.isArray(msg.p) ? msg.p : []);
    Input.mouseX = Number(msg.mx) || 0;
    Input.mouseY = Number(msg.my) || 0;
    Input.mouseDown = !!msg.md;
    Input.mousePressed = !!msg.mp;
    Input.middlePressed = !!msg.mm;
    Input.wheel = Number(msg.w) || 0;
    game.state = msg.menu ? 'inventory' : 'playing';
    const x = ch.x;
    const y = ch.y;
    game.withCtx(ch, () => updatePlayerControls(game, ch, dt));
    devBoostMove(game, ch, x, y);
    game.state = 'playing';
    Input.pressed.clear();
    Input.mousePressed = false;
    Input.middlePressed = false;
    Input.wheel = 0;
  }

  return {
    world: game,
    characterOf: id => byHuman.get(id),
    netIdOf: id => {
      const ch = byHuman.get(id);
      return ch ? enc.id(ch) : 0;
    },

    input(id, msg) {
      const list = inputs.get(id) || [];
      if (list.length < 90) list.push(msg);
      heardAt.set(id, performance.now());
      inputs.set(id, list);
      if (Array.isArray(msg.v) && msg.v.length === 2) views.set(id, [Number(msg.v[0]) || 0, Number(msg.v[1]) || 0]);
    },

    step(dt) {
      const now = performance.now();
      const passed = Math.min(NET.maxHeld, (now - steppedAt) / 1000);
      steppedAt = now;
      for (const [id, ch] of byHuman) {
        const list = inputs.get(id);
        // Players may move for as long as real time has passed, no longer (so speeding up a browser's
        // clock gains nothing). What a bad connection or a busy server held up is saved and played
        // when it can be: throwing it away would pull that player back.
        let left = Math.min(NET.maxHeld, (credit.get(id) || 0) + passed * 1.1);
        if (list && list.length) {
          let used = 0;
          while (used < list.length && left > 0) {
            const msg = list[used++];
            const mdt = clamp(Number(msg.dt) || 0, 0, 0.1);
            left -= mdt;
            if (ch.alive) applyInput(ch, msg, mdt);
            acks.set(id, msg.s);
          }
          list.splice(0, used);
          // Still far behind after all that: skip ahead once, instead of playing late from here on.
          let owed = list.reduce((sum, msg) => sum + (Number(msg.dt) || 0), 0);
          while (owed > 0.3) {
            const msg = list.shift();
            owed -= Number(msg.dt) || 0;
            acks.set(id, msg.s);
          }
        }
        credit.set(id, left);
      }
      stepCount++;
      if (stepCount % 5 === 1) markFar();
      game.update(dt);
      for (const ch of byHuman.values()) devStep(game, ch);
    },

    // A player's inventory or loot box action from the menus.
    command(id, cmd) {
      const ch = byHuman.get(id);
      if (!ch || !ch.alive || !cmd || typeof cmd.op !== 'string') return;
      if (cmd.box !== undefined) cmd.box = game.lootBoxes.find(b => enc.id(b) === cmd.box) || null;
      game.withCtx(ch, () => runPlayerCommand(game, ch, cmd));
    },

    // Dev controls. The server has already checked this player's dev password. Returns the
    // player's cheat flags, which go back to that player only.
    dev(id, cmd) {
      const ch = byHuman.get(id);
      if (!ch || !cmd) return null;
      game.withCtx(ch, () => runDevCommand(game, ch, cmd));
      return { god: !!ch.devGod, ammo: !!ch.devAmmo, speed: !!ch.devSpeed };
    },

    // Everything that happened this tick, as one message string per player.
    collect(ids) {
      const delta = JSON.stringify(enc.encode(false));
      const out = new Map();
      for (const id of ids) {
        const ch = byHuman.get(id);
        const view = views.get(id) || (ch ? [ch.x, ch.y] : [0, 0]);
        const events = [];
        for (const e of shared) {
          if (e.x !== undefined && e.x === id) continue;
          if (e.p) {
            const dx = e.p[0] - view[0];
            const dy = e.p[1] - view[1];
            if (dx * dx + dy * dy > e.r * e.r) continue;
          }
          events.push(e.s);
        }
        const mine = (personal.get(id) || []).map(ev => (ev[0] === 'raw' ? ev[1] : JSON.stringify(ev)));
        // The dev-only Minigun Sniper: what everyone's updates show as a plain sniper, its holder's
        // browser turns back into the real thing (slot, id, rarity, magazine, charges).
        if (ch && ch.alive) {
          ch.inventory.weapons.forEach((w, i) => {
            if (isSecretItem(w)) mine.push(JSON.stringify(['secret', i, w.weaponId, w.tier, w.ammoInMag, w.reserve]));
          });
        }
        // Exactly where you are and how fast you're going once the inputs up to `ack` are played, for
        // your browser to redo the ones after it (see reconcile in online.js). `h` is how long that
        // last input waited here, so ping doesn't count it.
        const at = ch ? [ch.x, ch.y, ch.vx, ch.vy, ch.kbx, ch.kby].map(v => Math.round(v * 100) / 100) : [];
        const held = heardAt.has(id) ? Math.round(performance.now() - heardAt.get(id)) : 0;
        out.set(id, `{"t":"s","time":${Math.round(game.time * 1000) / 1000},"ack":${acks.get(id) || 0},"h":${held},"me":[${at.join(',')}],"d":${delta},"e":[${events.join(',')}],"p":[${mine.join(',')}]}`);
      }
      shared.length = 0;
      personal.clear();
      return out;
    },

    // The whole current state, for someone joining or coming back mid-match.
    full() {
      return JSON.stringify(enc.encode(true));
    },

    summary() {
      return {
        ended: game.ended,
        winnerTeam: game.winnerTeam,
        time: game.time,
        alive: game.aliveCount(),
      };
    },
  };
}
