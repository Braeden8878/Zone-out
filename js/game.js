// The match itself (loading, the drop, damage, eliminations, win and lose) plus the main loop.

const STORAGE_SETTINGS = 'zoneOut.settings';
const STORAGE_BEST = 'zoneOut.best';
// Graphics levels, from best looking to fastest. Auto moves between them by itself, watching the
// frame rate; High is always level 0 and Low always LOW_LEVEL. `effects` is glows, footprints,
// extra smoke and the simple colour grade; `fx` lists which effects of the graphics layer
// (graphics.js) may run, on top of their own switches in Settings; `maxDpr` caps the drawing
// resolution (1 = one canvas pixel per screen pixel on a normal screen).
const GRAPHICS_LEVELS = [
  { effects: true, maxDpr: 2, label: 'Full detail', fx: ['terrain', 'lighting', 'shadows', 'water', 'atmosphere', 'post'] },
  { effects: true, maxDpr: 1, label: 'Full detail, standard resolution', fx: ['terrain', 'lighting', 'shadows', 'water', 'atmosphere', 'post'] },
  { effects: true, maxDpr: 1, label: 'Full detail, no post effects', fx: ['terrain', 'lighting', 'shadows', 'water', 'atmosphere'] },
  { effects: false, maxDpr: 1, label: 'Reduced detail', fx: ['terrain'] },
  { effects: false, maxDpr: 0.8, label: 'Reduced detail, 80% resolution', fx: ['terrain'] },
  { effects: false, maxDpr: 0.65, label: 'Reduced detail, 65% resolution', fx: ['terrain'] },
];
const LOW_LEVEL = 3;
// Auto: below `slowFps` (averaged over `window` seconds) it steps down a level; after `goodWindows`
// windows in a row at `fastFps` or more it tries one level up again, but never back to a level
// that was too slow in the last `retryAfter` seconds.
const AUTO_GRAPHICS = { window: 2, slowFps: 45, fastFps: 57, goodWindows: 4, retryAfter: 90, hitch: 250 };

const DEFAULT_SETTINGS = {
  volume: 0.7, sfxVolume: 1, musicVolume: 0.6, ambientVolume: 0.25, uiVolume: 0.8, quality: 'auto', autoLevel: 0, qualityChosen: false,
  // One switch per effect in graphics.js.
  gfxTerrain: true, gfxLighting: true, gfxShadows: true, gfxWater: true, gfxAtmosphere: true, gfxPost: true,
  showFps: false, difficulty: 'normal', mode: 'solo', boss: false, fairTraits: false, skin: 'sunny',
};
const DEFAULT_BEST = { matches: 0, wins: 0, bestPlacement: 0, mostKills: 0, mostDamage: 0, longestSurvival: 0, totalKills: 0 };

function loadJson(key, fallback) {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key) || '{}') };
  } catch (err) {
    return { ...fallback };
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    // Private browsing can block storage; the game still works without saving.
  }
}

class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.camera = new Camera();
    this.settings = loadJson(STORAGE_SETTINGS, DEFAULT_SETTINGS);
    // Graphics used to default to High: anyone who never picked one gets Auto now.
    if (!this.settings.qualityChosen) this.settings.quality = 'auto';
    this.perf = { at: 0, frames: 0, sum: 0, hitch: false, good: 0, failed: {}, lastChange: 0 };
    this.best = loadJson(STORAGE_BEST, DEFAULT_BEST);
    Progress.load();
    this.applyAudioSettings();
    // Slow motion for the winning kill: 1 is normal speed.
    this.timeScale = 1;
    this.slowMo = null;
    // The last map played, so the next match never repeats it, and a counter that cancels
    // a pending match load if a newer one starts.
    this.lastThemeId = null;
    this.matchToken = 0;
    this.state = 'menu';
    this.showBigMap = false;
    this.fps = 60;
    this.frameCount = 0;
    this.fpsTimer = 0;
    this.lastTime = performance.now();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.menus = new Menus(this);
    // Online play (online.js). `net` is set only while an online match is on.
    this.online = new OnlineClient(this);
    // Dev controls behind a password (devPanel.js), in single player and online.
    this.devPanel = new DevPanel(this);
    this.net = null;
    this.spectateBar = document.getElementById('spectate-bar');
    this.spectateEnd = document.getElementById('spectate-end');
    this.startDemo();
    this.menus.show('menu');
    requestAnimationFrame(t => this.frame(t));
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2, GRAPHICS_LEVELS[this.graphicsLevel()].maxDpr);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.camera.resize(this.width, this.height);
  }

  saveSettings() {
    saveJson(STORAGE_SETTINGS, this.settings);
  }

  applyAudioSettings() {
    const s = this.settings;
    Sound.setBusVolume('master', s.volume);
    Sound.setBusVolume('sfx', s.sfxVolume);
    Sound.setBusVolume('music', s.musicVolume);
    Sound.setBusVolume('ambient', s.ambientVolume);
    Sound.setBusVolume('ui', s.uiVolume);
  }

  get highQuality() {
    return GRAPHICS_LEVELS[this.graphicsLevel()].effects;
  }

  // Which of GRAPHICS_LEVELS is in use right now.
  graphicsLevel() {
    const q = this.settings.quality;
    if (q === 'high') return 0;
    if (q === 'low') return LOW_LEVEL;
    return clamp(Math.round(this.settings.autoLevel || 0), 0, GRAPHICS_LEVELS.length - 1);
  }

  // Auto graphics: watches how long frames really take and steps the level down when the game
  // runs slowly, or back up when there is room to spare. The level is saved, so a slow computer
  // starts at the right one next time.
  updateAutoGraphics(gapMs) {
    const p = this.perf;
    if (this.settings.quality !== 'auto' || document.hidden || this.state === 'loading') {
      p.at = 0;
      return;
    }
    const now = performance.now();
    if (!p.at) {
      Object.assign(p, { at: now, frames: 0, sum: 0, hitch: false });
      return;
    }
    p.frames++;
    p.sum += gapMs;
    // A single long pause (loading a map, a tab switch) says nothing about speed.
    if (gapMs > AUTO_GRAPHICS.hitch) p.hitch = true;
    if (now - p.at < AUTO_GRAPHICS.window * 1000) return;
    const fps = p.frames / (p.sum / 1000);
    const hitch = p.hitch;
    Object.assign(p, { at: now, frames: 0, sum: 0, hitch: false });
    if (hitch) return;
    const level = this.graphicsLevel();
    if (fps < AUTO_GRAPHICS.slowFps && level < GRAPHICS_LEVELS.length - 1) {
      p.failed[level] = now;
      p.good = 0;
      this.setAutoLevel(level + 1);
    } else if (fps >= AUTO_GRAPHICS.fastFps && level > 0) {
      p.good++;
      const failed = p.failed[level - 1];
      if (p.good >= AUTO_GRAPHICS.goodWindows && (!failed || now - failed > AUTO_GRAPHICS.retryAfter * 1000)) {
        p.good = 0;
        this.setAutoLevel(level - 1);
      }
    } else {
      p.good = 0;
    }
  }

  setAutoLevel(level) {
    this.settings.autoLevel = level;
    this.perf.lastChange = performance.now();
    // Judge the new level on its own frames only.
    this.perf.at = 0;
    this.saveSettings();
    this.resize();
    if (this.menus && this.menus.current === 'settings') this.menus.refreshMenu();
  }

  skinUnlocked(skin, stats = this.best) {
    if (skin.owned) return Progress.owns(skin.id);
    return !skin.unlock || stats[skin.unlock.stat] >= skin.unlock.value;
  }

  currentSkin() {
    const skin = SKINS.find(s => s.id === this.settings.skin);
    return skin && this.skinUnlocked(skin) ? skin : SKINS[0];
  }

  // ---- Match setup ----

  setupMatch(themeId, difficultyId, demo, seed) {
    this.demo = demo;
    this.difficulty = difficultyId;
    this.map = generateMap(themeId, seed, demo ? CONFIG.demoWorldSize : CONFIG.worldSize);
    this.theme = this.map.theme;
    this.chests = this.map.chests;
    setLootTheme(themeId);
    this.grenades = [];
    this.clouds = [];
    this.shotPings = [];
    this.lootBoxes = [];
    this.vortices = [];
    this.ultimateDrops = [];
    this.ultimate = createUltimatePlan();
    this.endgameAnnounced = false;
    this.spectateHint = true;
    this.effects = new Effects();
    this.items = [];
    this.bullets = [];
    this.explosions = [];
    this.killFeed = [];
    this.toasts = [];
    this.banner = null;
    this.elimBanner = null;
    this.hitMarker = { time: -9, kill: false };
    this.hurtFlash = 0;
    this.slowMo = null;
    this.timeScale = 1;
    this.zoomPunch = 0;
    // Eased HUD values so bars slide instead of jumping.
    this.hud = null;
    this.demoCam = { timer: 0, target: null };
    this.stormTick = 0;
    this.hazardTick = 0;
    this.pendingDamage = 0;
    this.damageFlushTimer = 0;
    // Everything the results screen and challenges need from this match.
    this.matchStats = { chests: {}, killsByWeapon: {}, challengeXp: 0, challengeCoins: 0, themeId, startProgress: null };
    this.seenMythic = new WeakSet();
    this.endTimer = 0;
    this.time = 0;
    this.lastLocation = null;
    this.interactable = null;
    this.supplyDrops = [];
    this.supplyCount = 0;
    this.nextSupplyAt = SUPPLY_DROP.firstAt;
    this.bonusSupplyAt = 0;
    this.rotationClaims = new Map();
    resetMythics(this);
    // Boss Mode (forceBoss lets a test turn it on or off).
    setupBoss(this, !demo && (this.forceBoss !== undefined ? this.forceBoss : !!this.settings.boss));
    this.itemBuckets = new Buckets(400);
    this.charBuckets = new Buckets(800);
    this.zone = new Zone(this.map.size);
    // A random match modifier (Night, Double Loot, ...) for some real matches.
    // `forceModifier` lets a test pick one: a modifier id, or 'none'.
    const forced = this.forceModifier;
    this.modifier = demo ? null : forced ? (forced === 'none' ? null : forced) : pickModifier();
    applyModifier(this);
    const floorRolls = hasModifier(this, 'doubleLoot') ? 2 : 1;
    for (const spot of this.map.lootSpots) {
      for (let roll = 0; roll < floorRolls; roll++) {
        for (const item of rollLooseLoot(spot.source || 'floor')) {
          const p = nearestWalkable(this.map, spot.x + rand(-14, 14), spot.y + rand(-14, 14));
          spawnGroundItem(this, item, p.x, p.y, false);
        }
      }
    }
    this.itemBuckets.rebuild(this.items);
    // Solo, Duos or Squads (forceMode lets a test pick one). The menu's background match is Solo.
    const modeId = demo ? 'solo' : this.forceMode || this.settings.mode || 'solo';
    const mode = SQUAD_MODES[modeId] || SQUAD_MODES.solo;
    this.createCharacters(squadPlayerCount(mode, demo) - (demo ? 0 : 1), !demo);
    setupTeams(this, modeId);
    setupReboots(this);
    setupMatchEvents(this);
    this.navBudget = NAV.perFrame;
    this.playerBuilding = null;
    if (demo) {
      this.flight = null;
      this.placeOnGround();
    } else {
      this.flight = createFlight(this.map);
      for (const ch of this.characters) boardFlight(ch, this.flight);
      planBotLandings(this, this.characters.filter(c => c.brain));
      groupTeamLandings(this);
    }
    this.focus = this.player.alive ? this.player : this.characters[0];
    this.camera.snapTo(this.focus.x, this.focus.y);
    this.camera.setZoom(demo ? 1 : 0.45, true);
  }

  createCharacters(botCount, withPlayer) {
    const taken = new Set();
    const types = Object.keys(BOT_TYPES);
    const skin = this.currentSkin();
    const total = botCount + (withPlayer ? 1 : 0);
    this.characters = [];
    for (let i = 0; i < total; i++) {
      const isPlayer = withPlayer && i === 0;
      const name = isPlayer ? 'You' : makeUsername(taken);
      const color = isPlayer ? skin.color : CHARACTER_COLORS[i % CHARACTER_COLORS.length];
      const melee = isPlayer ? Progress.equipped('melee') || this.theme.melee : this.theme.melee;
      const ch = new Character(name, 0, 0, color, isPlayer, melee);
      if (isPlayer) {
        ch.pattern = skin.pattern || null;
        ch.cosmetics = this.playerCosmetics();
        setCharacter(ch, Progress.character(), this.fairTraits());
      } else {
        ch.botType = types[i % types.length];
        ch.brain = createBrain(ch.botType, this.difficulty);
        ch.inventory.carry = ch.botType;
        setCharacter(ch, botCharacter(ch.botType), this.fairTraits());
        const looks = randomBotLooks(ch.botType, color);
        ch.color = looks.color;
        ch.pattern = looks.pattern;
        ch.cosmetics = looks.cosmetics;
      }
      this.characters.push(ch);
    }
    // In demo mode there is no player, but the HUD code still expects one, so keep a dead stand-in.
    this.player = withPlayer ? this.characters[0] : Object.assign(new Character('You', 0, 0, skin.color, true), { alive: false });
  }

  // Fair Traits: every character plays the same (a setting; not in the menu's background match).
  fairTraits() {
    return !!this.settings.fairTraits;
  }

  playerCosmetics() {
    return {
      hat: Progress.equipped('hat'),
      backpack: Progress.equipped('backpack'),
      glider: Progress.equipped('glider'),
      emote: Progress.equipped('emote'),
    };
  }

  // The menu's background match skips the flight and starts everyone on the ground.
  placeOnGround() {
    const spots = pickSpreadSpots(this.map, this.characters.length, 500, () => true);
    this.characters.forEach((ch, i) => {
      Object.assign(ch, spots[i % spots.length]);
      ch.landedTime = -999;
    });
  }

  startDemo() {
    this.matchToken++;
    this.clearTransientState();
    this.setupMatch(pick(Object.keys(MAP_THEMES)), 'normal', true, randInt(1, 999999));
    this.state = 'menu';
  }

  // A random theme, never the one just played.
  pickTheme() {
    const options = Object.keys(MAP_THEMES).filter(id => id !== this.lastThemeId);
    return pick(options);
  }

  // Drops anything a previous match left on screen or in the menus.
  clearTransientState() {
    this.showBigMap = false;
    this.endTimer = 0;
    this.banner = null;
    this.elimBanner = null;
    this.menus.lootBox = null;
    this.menus.merging = false;
    this.spectateBar.hidden = true;
    document.body.classList.remove('aiming');
    Input.keys.clear();
    Input.pressed.clear();
    Input.mouseDown = false;
    this.camera.trauma = 0;
  }

  // Shows the loading screen with the new map's name, then builds a brand new random layout
  // behind it. Used by Drop In and by every Play Again button.
  prepareMatch() {
    const themeId = this.pickTheme();
    const seed = randInt(1, 999999);
    const token = ++this.matchToken;
    this.lastThemeId = themeId;
    this.clearTransientState();
    this.state = 'loading';
    this.menus.showLoading(MAP_THEMES[themeId], seed);
    setTimeout(() => {
      if (token !== this.matchToken) return;
      const started = performance.now();
      this.setupMatch(themeId, this.settings.difficulty, false, seed);
      const wait = Math.max(0, 1600 - (performance.now() - started));
      setTimeout(() => {
        if (token === this.matchToken) this.beginDrop();
      }, wait);
    }, 80);
  }

  beginDrop() {
    this.state = 'playing';
    this.showBigMap = false;
    this.menus.hideAll();
    this.matchStats.startProgress = { level: Progress.profile.level, xp: Progress.profile.xp };
    this.showBanner(this.theme.name, '#ffd23f', `${this.theme.label}. Press SPACE to jump out.`);
  }

  // ---- Progression hooks (the real match only, never the menu's background match) ----

  trackProgress(event, data = {}, amount = 1) {
    if (this.demo) return;
    questEvent(this, event, data, amount);
    for (const done of Progress.track(event, data, amount)) {
      this.matchStats.challengeXp += done.reward.xp;
      this.matchStats.challengeCoins += done.reward.coins;
      this.toast(`Challenge done: ${done.def.text}  +${done.reward.coins} coins`, '#5fd25b');
      Sound.play('challenge');
      for (const up of done.levelUps) {
        this.toast(`Level up! You reached level ${up.level}`, '#ffd23f');
        for (const id of up.characters || []) this.toast(`New character to unlock: ${CHARACTERS[id].name} (in the Shop)`, CHARACTERS[id].color);
      }
    }
  }

  trackChest(tier) {
    if (this.demo) return;
    this.matchStats.chests[tier] = (this.matchStats.chests[tier] || 0) + 1;
    this.trackProgress('chest', { tier });
  }

  // An inventory or loot box action from the menus: run here, or sent to the server online.
  playerCommand(cmd) {
    if (this.net) return this.net.command(cmd);
    return runPlayerCommand(this, this.player, cmd);
  }

  // ---- Feedback helpers used by other systems ----

  toast(text, color = '#ffffff', item = null) {
    this.toasts.push({ text, color, item, time: this.time });
    if (this.toasts.length > 5) this.toasts.shift();
  }

  showBanner(text, color, sub) {
    this.banner = { text, color, sub, time: this.time };
  }

  addKillFeed(text, mine, parts = {}) {
    this.killFeed.push({ text, mine, time: this.time, ...parts });
    if (this.killFeed.length > 5) this.killFeed.shift();
  }

  aliveCount() {
    return this.characters.reduce((n, c) => n + (c.alive ? 1 : 0), 0);
  }

  // ---- Main loop ----

  frame(now) {
    requestAnimationFrame(t => this.frame(t));
    // The first frame can be stamped a moment before the game started; time never runs backward.
    const gapMs = Math.max(0, now - this.lastTime);
    const realDt = Math.min(0.05, gapMs / 1000);
    this.lastTime = now;
    this.updateAutoGraphics(gapMs);
    this.updateSlowMo(realDt);
    const dt = realDt * this.timeScale;
    this.frameCount++;
    this.fpsTimer += dt;
    if (this.fpsTimer >= 0.5) {
      this.fps = Math.round(this.frameCount / this.fpsTimer);
      this.frameCount = 0;
      this.fpsTimer = 0;
    }
    this.handleGlobalKeys();
    // Online the server keeps going while your pause menu is open.
    const t0 = performance.now();
    if (this.net ? this.state !== 'loading' || this.online.match : this.state !== 'paused' && this.state !== 'loading') this.update(dt);
    const t1 = performance.now();
    this.render(dt, realDt);
    if (this.net && this.online.match) {
      const gap = this.lastFrameAt ? now - this.lastFrameAt : 16;
      this.online.stats.frame(gap, t1 - t0, performance.now() - t1);
    }
    this.lastFrameAt = now;
    AudioDirector.update(this);
    Input.endFrame();
  }

  // The winning kill plays out in slow motion for a moment, then eases back to full speed.
  updateSlowMo(realDt) {
    const s = this.slowMo;
    if (!s) {
      this.timeScale = 1;
      return;
    }
    s.t += realDt;
    const k = s.t / s.dur;
    if (k >= 1) {
      this.slowMo = null;
      this.timeScale = 1;
      return;
    }
    this.timeScale = k < 0.35 ? 0.22 : 0.22 + 0.78 * smoothstep((k - 0.35) / 0.65);
  }

  handleGlobalKeys() {
    const inMatch = !this.demo && this.player.alive;
    if (Input.wasPressed('Escape')) {
      if (this.state === 'inventory') this.menus.closeInventory();
      else if (this.state === 'looting') this.menus.closeLoot();
      else if (this.showBigMap && this.state === 'playing') this.showBigMap = false;
      else if (this.state === 'playing' && !this.demo) this.menus.openPause();
      else if (this.state === 'paused') this.menus.back();
      else if (this.state === 'menu' && this.menus.current !== 'menu') this.menus.show('menu');
    }
    if ((Input.wasPressed('Tab') || Input.wasPressed('KeyI')) && inMatch && this.player.isGrounded()) {
      if (this.state === 'playing') this.menus.openInventory();
      else if (this.state === 'inventory') this.menus.closeInventory();
    }
    if (Input.wasPressed('KeyM') && this.state === 'playing' && !this.demo) this.showBigMap = !this.showBigMap;
    if (Input.wasPressed('KeyN') && this.net) this.net.showStats = !this.net.showStats;
    if (this.state === 'looting') {
      if (Input.wasPressed('KeyE')) {
        this.menus.closeLoot();
        Input.consume('KeyE');
      }
      else this.menus.lootKeys();
    }
    if (this.isSpectating() && this.state === 'playing' && !this.showBigMap) {
      if (Input.wasPressed('ArrowRight') || Input.mousePressed) this.cycleSpectate(1);
      if (Input.wasPressed('ArrowLeft')) this.cycleSpectate(-1);
    }
  }

  isSpectating() {
    return !this.demo && !this.player.alive && this.state !== 'ended';
  }

  // Left/Right or a click moves the camera through everyone still alive.
  cycleSpectate(direction) {
    const alive = this.characters.filter(c => c.alive);
    if (!alive.length) return;
    const at = alive.indexOf(this.focus);
    this.focus = alive[(at + direction + alive.length) % alive.length];
    this.spectateHint = false;
  }

  update(dt) {
    if (this.net) {
      this.online.update(dt);
      return;
    }
    this.time += dt;
    this.navBudget = NAV.perFrame;
    processExplosions(this);
    updateDrop(this, dt);
    this.charBuckets.rebuild(this.characters.filter(c => c.isGrounded()));
    if (this.player.alive && !this.demo) {
      const px = this.player.x;
      const py = this.player.y;
      this.devPanel.applyFlags(this.player);
      updatePlayerControls(this, this.player, dt);
      devBoostMove(this, this.player, px, py);
    }
    for (const ch of this.characters) {
      if (!ch.isGrounded()) continue;
      if (ch.brain) updateBot(this, ch, dt);
      ch.update(this, dt);
    }
    this.separateCharacters();
    updateBullets(this, dt);
    updateGrenades(this, dt);
    updateClouds(this, dt);
    updateVortices(this, dt);
    updateMythics(this, dt);
    updateSquads(this, dt);
    updateReboots(this, dt);
    updateAbilities(this, dt);
    updateBoss(this, dt);
    updateLootBoxes(this);
    if (!this.demo) devStep(this, this.player);
    updateUltimateDrops(this, dt);
    this.shotPings = this.shotPings.filter(pg => this.time - pg.time < 1.2);
    updateGroundItems(this, dt);
    updateSupplyDrops(this, dt);
    if (this.bonusSupplyAt && this.time >= this.bonusSupplyAt) {
      this.bonusSupplyAt = 0;
      spawnSupplyDrop(this, true);
    }
    updateDoors(this, dt);
    updateMatchEvents(this, dt);
    this.updateBuildingEntry();
    if (this.state === 'looting') this.menus.checkLoot();
    this.effects.update(dt);
    this.updateZone(dt);
    this.updateFocus(dt);
    updateRoofs(this.map, this.focus.isGrounded() ? this.focus : null, dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.5);
    this.killFeed = this.killFeed.filter(k => this.time - k.time < 6);
    this.toasts = this.toasts.filter(t => this.time - t.time < 2.6);
    this.interactable = null;
    this.rebootTarget = !this.demo && this.player.isGrounded() ? rebootTargetFor(this, this.player) : null;
    if (!this.demo && this.player.isGrounded()) {
      this.interactable = findInteractable(this, this.player);
      this.announceLocation();
    }
    this.updateHazards(dt);
    this.checkMythics();
    this.damageFlushTimer += dt;
    if (this.damageFlushTimer > 1) this.flushDamage();
    this.checkMatchEnd(dt);
  }

  // Stepping into a building gives you a moment: anyone inside has to react to you first,
  // while the roof fades away almost at once.
  updateBuildingEntry() {
    const p = this.player;
    if (this.demo || !p.isGrounded()) return;
    // Walking into a high loot location shows its name. It shows again only after you leave.
    const site = (this.map.highLoot || []).find(l => Math.abs(p.x - l.x) < HIGH_LOOT.halfSize && Math.abs(p.y - l.y) < HIGH_LOOT.halfSize);
    if (site && site !== this.playerSite) {
      this.showBanner(site.name, HIGH_LOOT.color, 'High loot zone: Rare and Epic chests inside. Expect company.');
      Sound.play('supply');
      this.trackProgress('highLoot', { name: site.name });
    }
    this.playerSite = site || null;
    const b = buildingAt(this.map, p.x, p.y);
    if (b && b !== this.playerBuilding) {
      for (const ch of this.characters) {
        if (!ch.brain || !ch.isGrounded()) continue;
        if (ch.brain.target === p || pointInRect(ch.x, ch.y, b.x, b.y, b.w, b.h)) {
          ch.brain.reaction = Math.max(ch.brain.reaction, 0.55);
        }
      }
    }
    this.playerBuilding = b;
  }

  // Lava burns anyone standing in it, straight to health like the storm.
  updateHazards(dt) {
    if (!this.map.hazards.length) return;
    this.hazardTick += dt;
    if (this.hazardTick < HAZARDS.lava.tick) return;
    this.hazardTick -= HAZARDS.lava.tick;
    for (const ch of this.characters) {
      if (!ch.isGrounded() || hazardAt(this.map, ch.x, ch.y) !== 'lava') continue;
      this.effects.burst(ch.x, ch.y, { count: 6, speed: [40, 120], life: [0.3, 0.6], size: [3, 6], colors: ['#ff8a3d', '#ffd23f', '#5a4a46'], lift: 60 });
      damageCharacter(this, ch, HAZARDS.lava.dps * HAZARDS.lava.tick, null, 'Lava');
    }
  }

  flushDamage() {
    this.damageFlushTimer = 0;
    if (this.pendingDamage > 0) this.trackProgress('damage', {}, this.pendingDamage);
    this.pendingDamage = 0;
  }

  // Counts a Mythic weapon the first time it lands in your inventory, however you got it.
  checkMythics() {
    if (this.demo || !this.player.alive) return;
    for (const item of this.player.inventory.weapons) {
      if (!isMythicItem(item) || this.seenMythic.has(item)) continue;
      this.seenMythic.add(item);
      this.trackProgress('mythic', { weaponId: item.weaponId });
    }
  }

  // Soft push so characters never stand inside each other.
  separateCharacters() {
    const list = this.characters.filter(c => c.isGrounded());
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        const min = a.radius + b.radius;
        const d2 = distSq(a.x, a.y, b.x, b.y);
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2) || 1;
        const push = (min - d) / 2;
        const nx = (b.x - a.x) / d;
        const ny = (b.y - a.y) / d;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
      }
    }
  }

  updateZone(dt) {
    const alive = this.aliveCount();
    this.zone.setSpeed(alive, this.characters.length);
    if (!this.demo && !this.endgameAnnounced && alive <= ENDGAME.players && alive > 1 && this.time >= ENDGAME.notBefore) {
      this.endgameAnnounced = true;
      this.showBanner(`${alive} players left!`, '#ff8a3d', 'Everyone is on the hunt now, and the storm is moving fast.');
    }
    const event = this.zone.update(dt);
    if (event && !this.demo) {
      const next = ZONE_PHASES[Math.min(this.zone.phase, ZONE_PHASES.length - 1)];
      if (event === 'shrinking') {
        this.showBanner('The zone is shrinking!', this.theme.storm.edge, `Get inside the white circle. Storm damage: ${next.dps} per second.`);
        Sound.play('zone');
      } else if (event === 'next') {
        this.showBanner(`Phase ${this.zone.phase + 1} of ${ZONE_PHASES.length}`, '#ffffff', `The next circle is marked. It starts closing in ${formatTime(this.zone.timeLeft())}.`);
        // A bonus supply drop between phases keeps the middle of the match busy.
        if (SUPPLY_DROP.betweenPhases.includes(this.zone.phase)) this.bonusSupplyAt = this.time + 6;
      } else if (event === 'closed') {
        this.showBanner('The zone has fully closed!', this.theme.storm.edge, 'Last one standing wins.');
        Sound.play('zone');
      }
    }
    const left = this.zone.timeLeft();
    if (!this.demo && this.zone.state === 'waiting' && left < 10 && left + dt >= 10) {
      this.showBanner('Zone shrinks in 10 seconds', '#ffd23f');
    }
    this.stormTick += dt;
    if (this.stormTick < CONFIG.stormTick) return;
    this.stormTick -= CONFIG.stormTick;
    for (const ch of this.characters) {
      if (ch.isGrounded() && !this.zone.isInside(ch.x, ch.y)) {
        // A Jumper's first few seconds outside are free.
        if (stormGraceActive(ch)) continue;
        damageCharacter(this, ch, this.zone.dps * (this.zone.surge ? MATCH_EVENTS.surge.damage : 1), null, 'Storm');
      }
    }
  }

  // Follows the player, or after death spectates whoever got them. When the person
  // being watched is knocked out, the camera moves on to whoever got them.
  updateFocus(dt) {
    // Back from a reboot: the camera returns to you.
    if (!this.demo && this.player.alive && this.focus !== this.player) this.focus = this.player;
    if (!this.focus || !this.focus.alive) {
      // In Duos and Squads you watch your teammates first.
      const mate = isTeamMode(this) && this.characters.find(c => c.alive && c.team === this.player.team && c !== this.player);
      let next = mate || (this.focus && this.focus.killer ? this.focus.killer : this.player.killer);
      // Two players can knock each other out (a bullet still flying after its shooter died),
      // so the chain of killers can loop: follow it a limited number of steps.
      for (let hops = 0; next && !next.alive && next.killer && hops < this.characters.length; hops++) next = next.killer;
      this.focus = next && next.alive ? next : this.characters.find(c => c.alive) || this.focus;
    }
    if (this.demo) this.updateDemoCamera(dt);
    const f = this.focus;
    let zoom = 1;
    if (f.dropState === 'bus') zoom = 0.45;
    // The view starts wide when you jump and closes in smoothly as the ground comes up.
    else if (f.dropState === 'glide') zoom = 0.5 + (1 - f.altitude) * 0.45 - (f.diving ? 0.04 : 0);
    else if (f === this.player && publicWeaponId(f.currentWeapon().weaponId) === 'sniper') zoom = CONFIG.sniperZoom;
    else if (this.demo) zoom = 0.9;
    else if (hasModifier(this, 'sniper')) zoom = 0.85;
    // Marksmen see wider while holding a sniper or rifle.
    const held = f === this.player && f.isGrounded() ? f.currentWeapon() : null;
    if (held && held.weaponId && weaponGroup(held.weaponId) === 'precision') zoom *= trait(f, 'precisionView');
    this.zoomPunch = Math.max(0, this.zoomPunch - dt * 1.2);
    this.camera.setZoom(zoom * (1 + this.zoomPunch * 0.3));
    let lead = { x: 0, y: 0 };
    if (f === this.player && f.isGrounded() && this.state === 'playing') lead = this.camera.mouseLead(Input.mouseX, Input.mouseY);
    const lift = f.dropState === 'glide' ? f.altitude * 140 : 0;
    this.camera.follow(f.x + lead.x, f.y - lift + lead.y, dt, this.demo ? 1.6 : 8);
    this.camera.update(dt);
    Sound.setListener(f.x, f.y);
  }

  // The menu's background match: the camera drifts after whoever is in the thick of a fight,
  // moving on every few seconds.
  updateDemoCamera(dt) {
    const cam = this.demoCam;
    cam.timer -= dt;
    if (cam.timer > 0 && this.focus && this.focus.alive) return;
    cam.timer = 7;
    const alive = this.characters.filter(c => c.alive);
    if (!alive.length) return;
    const busy = alive.filter(c => this.time - c.lastHurt < 3 || this.time - c.revealedUntil < 0);
    this.focus = pick(busy.length ? busy : alive);
  }

  announceLocation() {
    const loc = locationAt(this.map, this.player.x, this.player.y);
    // High loot locations announce themselves (in gold) from updateBuildingEntry.
    if (loc && loc !== this.lastLocation && !loc.highLoot) this.showBanner(loc.name, '#ffffff', this.theme.name);
    this.lastLocation = loc;
  }

  checkMatchEnd(dt) {
    const alive = this.aliveCount();
    if (this.demo) {
      if (alive <= 1 || this.time > 240) {
        this.endTimer += dt;
        if (this.endTimer > 3) this.startDemo();
      }
      return;
    }
    if (this.state === 'ended') return;
    // After dying you can spectate for as long as you like; the results only
    // come up on their own once someone has won. In Duos and Squads the last team wins.
    let won = this.player.alive && alive === 1;
    let others = alive;
    if (isTeamMode(this)) {
      const teams = teamsAlive(this);
      won = teams.size === 1 && teams.has(this.player.team);
      others = teams.size;
    }
    if (!won && others > 1) return;
    this.endTimer += dt;
    if (this.endTimer > (won ? 1.5 : 3)) this.finishMatch(won);
  }

  // Saves the result and unlocks. showResults is false when leaving straight for a new match.
  finishMatch(won, showResults = true) {
    const p = this.player;
    if (won) p.placement = 1;
    const teamMode = isTeamMode(this);
    if (teamMode && !won) p.placement = this.teamPlacement.get(p.team) || teamsAlive(this).size;
    const result = {
      won,
      placement: p.placement,
      total: teamMode ? this.teamCount : this.characters.length,
      // Placement XP is scaled so a team placement is worth the same as the solo equivalent.
      rankScale: teamMode ? this.characters.length / this.teamCount : 1,
      mode: this.squad.name,
      kills: p.kills,
      damage: Math.round(p.damageDealt),
      survived: won ? this.time : p.deathTime,
      killer: p.killer ? p.killer.name : null,
      map: this.theme.name,
    };
    const best = this.best;
    const before = { ...best };
    const newBest = {
      placement: !best.bestPlacement || result.placement < best.bestPlacement,
      kills: result.kills > best.mostKills,
      damage: result.damage > best.mostDamage,
      survived: result.survived > best.longestSurvival,
    };
    best.matches++;
    best.totalKills += result.kills;
    if (won) best.wins++;
    if (newBest.placement) best.bestPlacement = result.placement;
    if (newBest.kills) best.mostKills = result.kills;
    if (newBest.damage) best.mostDamage = result.damage;
    if (newBest.survived) best.longestSurvival = Math.round(result.survived);
    saveJson(STORAGE_BEST, best);
    result.unlocked = SKINS.filter(s => !s.owned && !this.skinUnlocked(s, before) && this.skinUnlocked(s, best)).map(s => s.name);
    this.flushDamage();
    const ms = this.matchStats;
    if (!ms.startProgress) ms.startProgress = { level: Progress.profile.level, xp: Progress.profile.xp };
    result.progress = Progress.awardMatch(result, ms);
    this.state = 'ended';
    this.showBigMap = false;
    if (!showResults) return;
    Sound.play(won ? 'victory' : 'defeat');
    this.menus.showEnd(result, newBest);
  }

  // ---- Rendering ----

  render(dt, realDt = dt) {
    const ctx = this.ctx;
    const high = this.highQuality;
    Gfx.begin(this);
    updateHitSplit(this, realDt);
    CharFx.beginFrame(this);
    CharWarm.step(this);
    this.effects.high = high;
    this.hudDt = realDt;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.theme.outside;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.camera.apply(ctx, this.dpr);
    const view = this.camera.view(60);
    this.effects.cull = this.camera.view(CONFIG.effectCullMargin);
    const map = this.map;
    const viewer = !this.demo && this.player.isGrounded() ? this.player : null;
    if (Gfx.on('terrain')) {
      drawTerrain(ctx, this, view);
      drawDecals(ctx, map, view, this.time, 'live');
    } else {
      drawMapGround(ctx, map, view);
      drawDecals(ctx, map, view, this.time);
    }
    if (Gfx.on('atmosphere')) drawGroundFog(ctx, this, view);
    this.effects.drawGround(ctx, view);
    drawFloors(ctx, map, view, this.time);
    const obstacles = map.grid.query(view.x0 - 80, view.y0 - 80, view.x1 + 80, view.y1 + 80);
    if (Gfx.on('shadows')) drawSunShadows(ctx, this, view, obstacles);
    drawObstacleBases(ctx, obstacles, map, this.time);
    drawRebootStations(ctx, this, view);
    drawChests(ctx, this, view);
    drawLootBoxes(ctx, this, view, viewer);
    drawGroundItems(ctx, this, view, viewer);
    drawRebootCards(ctx, this, view);
    drawBossGround(ctx, this);
    this.drawCharacters(ctx, view);
    // Online, your own predicted shots stand in for the server's copies of them.
    drawBullets(ctx, this.net ? this.net.bulletView() : this, view);
    drawGrenades(ctx, this, view);
    drawVortices(ctx, this, view);
    drawMythics(ctx, this, view);
    drawPings(ctx, this);
    this.effects.drawWorld(ctx, view);
    drawCanopies(ctx, obstacles, this.theme, this.focus.isGrounded() ? this.focus : null, this.time);
    if (high) this.drawGlows(ctx, view);
    this.effects.drawLights(ctx, view);
    drawClouds(ctx, this, view);
    // Hiding in a bush: you still see yourself, faded, on top of the leaves.
    if (viewer && isInBush(map, viewer.x, viewer.y)) {
      ctx.globalAlpha = 0.55;
      viewer.draw(ctx, this.time);
      ctx.globalAlpha = 1;
    }
    drawRoofs(ctx, map, view, this.time);
    drawRoofOpenings(ctx, map, view, this.time, this.characters.filter(c => c.isGrounded()));
    // The boss is a giant: it stands over roofs and trees.
    drawBoss(ctx, this, view);
    drawUltimateDrops(ctx, this, view);
    if (viewer && viewer.aimingThrow) {
      const mouse = this.camera.screenToWorld(Input.mouseX, Input.mouseY);
      drawThrowAim(ctx, viewer, mouse.x, mouse.y, this.time, this);
    }
    drawStorm(ctx, this.zone, this.theme, view, this.time);
    drawFallingSupplyDrops(ctx, this, view);
    drawHighLootGround(ctx, this);
    drawGliders(ctx, this, view);
    drawFlight(ctx, this);
    if (!this.demo) drawBountyMark(ctx, this);
    if (Gfx.on('lighting')) drawLighting(ctx, this);
    else if (hasModifier(this, 'night')) drawNight(ctx, this);
    this.effects.drawNumbers(ctx);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const post = Gfx.on('post') && Post.ready();
    // The WebGL pass does its own grading.
    if (high && !post) drawColorGrade(ctx, this.map.themeId, this.width, this.height);
    if (Gfx.on('atmosphere')) drawWeather(ctx, this, dt);
    else this.effects.drawAmbient(ctx, this.theme.ambient || (this.theme.snow ? 'snow' : null), this.width, this.height, dt);
    if (this.focus && this.focus.diving) drawSpeedLines(ctx, this.width, this.height, this.time);
    if (post) {
      Post.draw(ctx, this);
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    } else drawVignette(ctx, this.width, this.height);
    Gfx.end();
    const showHud = !this.demo && ['playing', 'inventory', 'paused'].includes(this.state);
    if (showHud) drawHud(ctx, this, this.width, this.height);
    if (showHud && this.net) this.net.drawStatus(ctx);
    document.body.classList.toggle('aiming', this.state === 'playing' && !this.demo && this.player.isGrounded() && !this.showBigMap);
    this.spectateBar.hidden = !(this.isSpectating() && this.state === 'playing');
    // Online, the host can end the match once every human player is out.
    if (!this.spectateBar.hidden) this.spectateEnd.hidden = !(this.net && this.net.canEndMatch());
  }

  // Steady glows: lava pools and Mythic or Legendary loot on the ground.
  drawGlows(ctx, view) {
    ctx.globalCompositeOperation = 'lighter';
    for (const hz of this.map.hazards) {
      if (hz.type !== 'lava' || !inView(hz.bounds, view)) continue;
      const r = Math.max(hz.rx, hz.ry) * 1.9;
      ctx.globalAlpha = 0.5 + Math.sin(this.time * 2 + hz.phase) * 0.15;
      ctx.drawImage(lightSprite('#ff6a1f'), hz.x - r, hz.y - r, r * 2, r * 2);
    }
    for (const gi of this.items) {
      const tier = gi.item.tier;
      if (tier === undefined || tier < 4 || gi.x < view.x0 || gi.x > view.x1 || gi.y < view.y0 || gi.y > view.y1) continue;
      const r = tier === MYTHIC ? 90 : 60;
      ctx.globalAlpha = 0.55 + Math.sin(this.time * 3 + gi.x) * 0.2;
      ctx.drawImage(lightSprite(RARITIES[tier].color), gi.x - r, gi.y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  drawCharacters(ctx, view) {
    const visible = this.characters.filter(c => c.isGrounded()
      && c.x > view.x0 - 60 && c.x < view.x1 + 60 && c.y > view.y0 - 60 && c.y < view.y1 + 60);
    visible.sort((a, b) => a.y - b.y);
    for (const ch of visible) {
      drawTeamMarker(ctx, this, ch);
      // A still Ghost fades to see-through (still visible, never gone).
      const alpha = ghostAlpha(this, ch);
      if (alpha < 1) ctx.globalAlpha = alpha;
      ch.draw(ctx, this.time);
      ctx.globalAlpha = 1;
    }
    for (const ch of visible) drawTeamLabels(ctx, this, ch);
    for (const ch of visible) drawReviveRing(ctx, this, ch);
    for (const ch of visible) {
      if (ch !== this.focus && this.time - ch.lastHurt < 2.5 && this.isVisibleToFocus(ch)) ch.drawHealthBar(ctx);
    }
  }

  // Health bars should not give away someone hiding under a roof or in a bush.
  isVisibleToFocus(ch) {
    const building = buildingAt(this.map, ch.x, ch.y);
    if (building && building.roofAlpha > 0.5) return false;
    return !isInBush(this.map, ch.x, ch.y) || dist(ch.x, ch.y, this.focus.x, this.focus.y) < 140;
  }
}

// ---- Damage and eliminations ----

// Feedback (a sound, a message) meant for one human player. Online the server sends it to just
// that player's browser; in single player it only plays when it is about you.
function forPlayer(world, ch, fn) {
  if (world.withCtx) world.withCtx(ch, fn);
  else if (ch === world.player) fn();
}

function damageCharacter(world, target, amount, attacker, source) {
  if (!target.isGrounded() || target.devGod) return;
  // Just rebooted: safe for a moment.
  if (rebootProtected(world, target)) return;
  // No friendly fire between teammates.
  if (sameTeam(attacker, target)) return;
  noteTeamThreat(world, target, attacker);
  // Difficulty changes how hard bots hit you; bots hit each other the same at every difficulty
  // so the match pacing never changes.
  if (attacker && attacker.brain) amount *= target.brain ? CONFIG.botVsBotDamage * DIFFICULTIES.normal.damage : attacker.brain.diff.damage;
  // A shrunken attacker only does part of their damage.
  if (attacker && attacker !== target && isShrunk(world, attacker)) amount *= WEAPONS.shrinkRay.shrink.damage;
  amount = Math.max(1, Math.round(amount));
  const ignoresShield = source === 'Storm' || source === 'Lava';
  const hadShield = target.shield > 0;
  const fromShield = ignoresShield ? 0 : Math.min(target.shield, amount);
  target.shield -= fromShield;
  target.health -= amount - fromShield;
  target.lastHurt = world.time;
  if (attacker && attacker !== target && attacker.isGrounded) attacker.lastCombat = world.time;
  target.squash = 1;
  // A small shove away from whoever landed the hit.
  if (attacker && attacker !== target) {
    const a = angleTo(attacker.x, attacker.y, target.x, target.y);
    const push = Math.min(260, 50 + amount * 3);
    target.kbx += Math.cos(a) * push;
    target.kby += Math.sin(a) * push;
    // Many hits at once (a shotgun's pellets) add up, but only to a firm shove, not a launch.
    const kb = Math.hypot(target.kbx, target.kby);
    if (kb > CONFIG.maxHitShove) {
      target.kbx *= CONFIG.maxHitShove / kb;
      target.kby *= CONFIG.maxHitShove / kb;
    }
  }
  if (attacker && attacker !== target) attacker.damageDealt += amount;
  noteBigHit(world, target, attacker, amount);
  // Damage is added up and handed to the challenges about once a second, not on every hit.
  if (attacker === world.player && target !== attacker && !world.demo) world.pendingDamage += amount;
  if (target.brain) onBotDamaged(target, attacker, world.time);
  const playerInvolved = !world.demo && (attacker === world.player || target === world.player);

  if (hadShield && target.shield <= 0) {
    world.effects.shieldBreak(target.x, target.y);
    if (playerInvolved) Sound.play('shieldBreak');
    else Sound.play('shieldBreak', target.x, target.y);
  }
  if (!world.demo && attacker === world.player) {
    world.effects.damageNumber(target.x, target.y - target.radius, String(amount), fromShield > 0 ? '#7cc4ff' : '#ffffff', amount >= 50 ? 34 : 26);
    world.hitMarker = { time: world.time, kill: target.health <= 0 };
    Sound.play('hit');
  }
  if (!world.demo && target === world.player) {
    world.hurtFlash = Math.min(0.8, world.hurtFlash + 0.15 + amount / 80);
    if (!ignoresShield) world.camera.shake(4 + amount / 8);
    Sound.play(fromShield > 0 && target.shield > 0 ? 'shieldHit' : 'hurt');
  }
  if (target.health <= 0) {
    // In Duos and Squads you are knocked down first, while a teammate is still standing.
    if (canKnockDown(world, target)) knockDown(world, target, attacker, source);
    else eliminate(world, target, attacker, source);
  }
}

// Big hits make both sides hang still for a few frames (looks only). Damage landing in the same
// instant, like a shotgun's pellets, counts as one hit.
const recentHits = new WeakMap();

function noteBigHit(world, target, attacker, amount) {
  const last = recentHits.get(target);
  const sum = last && world.time >= last.time && world.time - last.time < 0.03 ? last.sum + amount : amount;
  recentHits.set(target, { time: world.time, sum });
  if (sum >= CONFIG.bigHit && sum - amount < CONFIG.bigHit) world.effects.hitStop(target, attacker && attacker !== target && attacker.isGrounded ? attacker : null);
}

function eliminate(world, target, attacker, source) {
  target.placement = world.aliveCount();
  target.alive = false;
  target.health = 0;
  target.deathTime = world.time;
  target.healing = null;
  const killer = attacker && attacker !== target ? attacker : null;
  target.killer = killer;
  if (killer) killer.kills++;
  if (killer === world.player && !world.demo) {
    const weaponId = weaponIdFromSource(source);
    world.matchStats.killsByWeapon[source] = (world.matchStats.killsByWeapon[source] || 0) + 1;
    world.trackProgress('kill', { weaponId, source, distance: dist(killer.x, killer.y, target.x, target.y) });
  }
  onEliminationEvents(world, target, killer, source);
  world.effects.death(target, world.time);
  target.frozenUntil = 0;
  target.shrinkUntil = 0;
  const mythicId = mythicKillId(killer, source);
  if (mythicId) mythicKillEffect(world, target, mythicId);
  // The winning kill: slow motion and a punch-in on the camera.
  if (killer === world.player && !world.demo && world.aliveCount() === 1) {
    world.slowMo = { t: 0, dur: 1.8 };
    world.zoomPunch = 1;
    world.camera.shake(10);
  }
  // Bots sometimes celebrate a knockout.
  if (killer && killer.brain && chance(0.3)) killer.startEmote(pick(['wave', 'gg', 'laugh', 'dance']), world.time);
  spawnLootBox(world, target, killer);
  world.effects.burst(target.x, target.y, { count: 26, speed: [100, 380], life: [0.4, 0.9], size: [4, 9], colors: [target.color, '#ffffff', '#ffd23f'], pop: 260 });
  world.effects.ring(target.x, target.y, 90, '#ffffff', 0.45);

  const mine = target === world.player || killer === world.player;
  let text;
  if (killer) text = `${killer.name} eliminated ${target.name} with ${source}`;
  else if (source === 'Storm') text = `${target.name} ${target.name === 'You' ? 'were' : 'was'} lost in the storm`;
  else if (source === 'Lava') text = `${target.name} fell into the lava`;
  else if (world.boss && source === world.boss.name) text = `${target.name} was crushed by ${source}`;
  else text = `${target.name} got blown up`;
  // The kill feed shows "killer [weapon icon] victim" when the weapon is known.
  let icon = null;
  if (killer) {
    // The dev-only Minigun Sniper shows as the gun it passes for.
    const held = publicItem(killer.currentWeapon());
    const heldName = held.kind === 'melee' ? MELEE[held.meleeId].name : WEAPONS[held.weaponId] && WEAPONS[held.weaponId].name;
    if (heldName === source) icon = held;
  }
  world.addKillFeed(text, mine, {
    killer: killer ? killer.name : null,
    victim: target.name,
    icon,
    verb: icon ? null : source === 'Storm' ? 'STORM' : source === 'Lava' ? 'LAVA' : world.boss && source === world.boss.name ? 'BOSS' : String(source || 'BLAST').toUpperCase(),
  });
  if (killer === world.player && !world.demo) {
    Sound.play('eliminate');
    world.elimBanner = { name: target.name, time: world.time, left: world.aliveCount() };
  } else {
    Sound.play('break', target.x, target.y);
  }
  // A team with nobody left standing is out, downed members included.
  onSquadElimination(world, target);
  // Teammates can bring them back with their reboot card (reboot.js).
  onRebootElimination(world, target);
}

window.addEventListener('load', () => {
  const canvas = document.getElementById('game');
  Input.init(canvas);
  const unlock = () => Sound.unlock();
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  window.__game = new Game(canvas);
});
