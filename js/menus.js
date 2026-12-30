// HTML screens on top of the canvas: main menu, lobby with skins, loading, how to play,
// settings, pause, the inventory (with merging) and the match results.

const STAT_BARS = [
  {
    label: 'Damage', value: s => s.damage * s.pellets * (s.burst || 1), max: 125,
    text: s => (s.pellets > 1 ? `${s.damage} x${s.pellets}` : s.burst ? `${s.damage} x${s.burst}` : s.damage),
  },
  { label: 'Fire rate', value: s => s.fireRate, max: 16, text: s => `${s.fireRate}/s` },
  { label: 'Range', value: s => s.range, max: 1800, text: s => Math.round(s.range / 10) + 'm' },
  { label: 'Magazine', value: s => s.mag, max: 90, text: s => s.mag },
  { label: 'Reload', value: s => 5 - s.reload, max: 4.6, text: s => `${s.reload}s` },
];

const LOADING_TIPS = [
  'Press B to emote. Equip a different emote in the Locker.',
  'Daily challenges refresh at midnight, weekly ones every Monday.',
  'Every level unlocks the next tier of the Battle Pass.',
  'Jump out of the flight early to grab a quiet town, or late to reach the far side of the map.',
  'Hide in a bush and bots will walk right past you, until you shoot.',
  'Red smoke means a supply drop: Epic and Legendary loot for whoever gets there first.',
  'Two weapons of the same type and rarity merge into the next rarity in your inventory.',
  'Shields soak up bullets, but the storm goes straight for your health.',
  'Press M to open the full map and plan your route to the next circle.',
  'Red barrels explode. Shoot one next to an enemy.',
];

// Every menu is laid out for a 1280x720 screen, then the whole layer is scaled to fit the
// window (see #overlay in style.css). Smaller windows and browser zoom scale it down, big
// screens scale it up, so nothing is ever cut off and the proportions stay the same.
const UI_BASE = { w: 1280, h: 720, min: 0.5, max: 1.6 };

function applyUiScale() {
  const k = clamp(Math.min(window.innerWidth / UI_BASE.w, window.innerHeight / UI_BASE.h), UI_BASE.min, UI_BASE.max);
  document.documentElement.style.setProperty('--ui', k.toFixed(4));
  return k;
}

// Which weapon your character holds in the lobby (picked in the Armory).
const LOBBY_WEAPON_DEFAULT = { id: 'rifle', tier: 4 };

// The tiers a weapon comes in: Common to Legendary from its lowest tier, plus Mythic where one exists.
function weaponTiers(id) {
  const w = WEAPONS[id];
  if (w.ultimate) return [MYTHIC];
  const tiers = [];
  for (let t = w.minTier || 0; t <= 4; t++) tiers.push(t);
  if (w.mythic) tiers.push(MYTHIC);
  return tiers;
}

// Pixels per CSS pixel for a menu canvas: the screen's own density times the menu scale,
// so item pictures stay sharp when the menus are scaled up.
function canvasDpr() {
  const ui = parseFloat(document.documentElement.style.getPropertyValue('--ui')) || 1;
  return Math.min(window.devicePixelRatio || 1, 2) * Math.max(1, ui);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// A canvas with a cosmetic drawn in the middle (hat, backpack, glider, melee skin, emote or skin).
function cosmeticCanvas(item, size) {
  const canvas = el('canvas', 'item-icon');
  const dpr = canvasDpr();
  canvas.width = canvas.height = size * dpr;
  canvas.style.width = canvas.style.height = `${size}px`;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.translate(size / 2, size / 2);
  drawCosmeticIcon(ctx, item, size, 0.8);
  return canvas;
}

function coinText(amount) {
  const wrap = el('span', 'coin-text');
  wrap.append(el('span', 'coin'), document.createTextNode(amount.toLocaleString()));
  return wrap;
}

function iconCanvas(item, size) {
  const canvas = el('canvas', 'item-icon');
  const dpr = canvasDpr();
  canvas.width = canvas.height = size * dpr;
  canvas.style.width = canvas.style.height = `${size}px`;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  drawItemIcon(ctx, item, size / 2, size / 2, size * 0.8);
  return canvas;
}

// A wide canvas for a gun, drawn as big as the box allows (the Armory cards).
function weaponCanvas(item, w, h) {
  const canvas = el('canvas', 'item-icon');
  const dpr = canvasDpr();
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  drawItemIcon(ctx, item, w / 2, h / 2, Math.min(w, h * 1.6) * 0.92);
  return canvas;
}

// A character portrait (outfit and gear on the player's own skin colour) on a small canvas.
// `silhouette` draws it as a dark shape (a character whose level you haven't reached yet).
function characterCanvas(id, size, color, silhouette = false) {
  const canvas = el('canvas', 'char-icon');
  const dpr = canvasDpr();
  canvas.width = canvas.height = size * dpr;
  canvas.style.width = canvas.style.height = `${size}px`;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.translate(size / 2, size / 2);
  drawCharacterPortrait(ctx, id, size, color);
  if (silhouette) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = '#2b2838';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'source-over';
  }
  return canvas;
}

// The short status line on a character card.
function characterStatus(id) {
  const info = CHARACTERS[id];
  if (Progress.ownsCharacter(id)) return Progress.character() === id ? 'Picked' : info.price ? 'Owned' : 'Free';
  if (!Progress.levelReached(id)) return `Level ${Progress.characterLevel(id)}`;
  return `${info.price.toLocaleString()} coins`;
}

// A bar toward the level a locked character needs.
function levelProgressBar(id) {
  const p = Progress.profile;
  const need = Progress.characterLevel(id);
  const wrap = el('span', 'char-level-bar');
  const fill = el('span', 'char-level-fill');
  // Progress counts whole levels plus the share of the current one.
  const k = clamp((p.level - 1 + p.xp / xpToNext(p.level)) / Math.max(1, need - 1), 0, 1);
  fill.style.width = `${k * 100}%`;
  wrap.append(fill);
  wrap.title = `Level ${p.level} of ${need}`;
  return wrap;
}

class Menus {
  constructor(game) {
    this.game = game;
    this.screens = {};
    document.querySelectorAll('.screen').forEach(s => { this.screens[s.dataset.screen] = s; });
    this.current = null;
    this.returnTo = 'menu';
    const overlay = document.getElementById('overlay');
    overlay.addEventListener('click', e => this.onClick(e));
    // A soft tick when the pointer moves onto a different button.
    this.hovered = null;
    overlay.addEventListener('pointerover', e => {
      const target = e.target.closest('.btn, .seg, .tab, .cosmetic-card, .skin, [data-action]');
      if (target === this.hovered) return;
      this.hovered = target;
      if (target && !target.disabled) Sound.play('hover');
    });
    this.lockerTab = 'hat';
    this.levelQueue = [];
    this.uiScale = applyUiScale();
    window.addEventListener('resize', () => { this.uiScale = applyUiScale(); });
    this.bindSettings();
    this.buildHowTo();
    this.refreshMenu();
    document.getElementById('menu-map-note').textContent =
      `${Object.keys(MAP_THEMES).length} map themes, a brand new layout every match and never the same theme twice in a row.`;
    window.addEventListener('keydown', e => {
      if (e.code === 'KeyB' && ['menu', 'lobby', 'locker'].includes(this.current)) this.tryEmote();
    });
  }

  // The weapon your character shows off in the lobby, from the Armory.
  lobbyWeapon() {
    const pick = this.game.settings.lobbyWeapon;
    if (pick && WEAPONS[pick.id] && !WEAPONS[pick.id].secret && weaponTiers(pick.id).includes(pick.tier)) return pick;
    return LOBBY_WEAPON_DEFAULT;
  }

  show(name) {
    if (name === 'settings') this.refreshMenu();
    // The old screen fades and shrinks away while the new one pops in.
    for (const [key, screen] of Object.entries(this.screens)) {
      const show = key === name;
      if (!show && screen.classList.contains('visible')) {
        screen.classList.add('leaving');
        clearTimeout(screen.leaveTimer);
        screen.leaveTimer = setTimeout(() => screen.classList.remove('leaving'), 180);
      }
      if (show) {
        clearTimeout(screen.leaveTimer);
        screen.classList.remove('leaving');
      }
      screen.classList.toggle('visible', show);
    }
    // A soft swish when moving between menu pages (not for loading, results or in-match screens).
    const quiet = ['loading', 'end', 'inventory', 'loot', 'pause'];
    if (name && name !== this.current && this.current && !quiet.includes(name) && !quiet.includes(this.current)) Sound.play('screen');
    this.current = name;
    if (name === 'menu') this.refreshMenu();
    if (name === 'lobby') this.renderSkins();
    if (['menu', 'lobby', 'locker'].includes(name) && !this.previewRunning) {
      this.previewRunning = true;
      requestAnimationFrame(t => this.drawPreview(t));
    }
  }

  // Opens a screen from the menu or lobby; Back returns there.
  openPage(name) {
    this.returnTo = this.current === 'lobby' || this.current === 'menu' ? this.current : 'menu';
    this.show(name);
    this.renderPage(name);
  }

  renderPage(name) {
    if (name === 'locker') this.renderLocker();
    else if (name === 'shop') this.renderShop();
    else if (name === 'armory') this.renderArmory();
    else if (name === 'challenges') this.renderChallenges();
    else if (name === 'pass') this.renderPass();
    else if (name === 'stats') this.renderStats();
  }

  hideAll() {
    this.show(null);
  }

  onClick(e) {
    const button = e.target.closest('[data-action]');
    if (!button) return;
    if (button.disabled) return;
    Sound.unlock();
    const action = button.dataset.action;
    // A greyed-out button (can't afford it yet, level too low) wiggles, and still runs so the
    // screen can say why.
    if (button.classList.contains('disabled')) this.nudge(button);
    Sound.play(action === 'play' || action === 'drop-in' ? 'playGo' : 'click');
    const game = this.game;
    if (game.online && game.online.handleAction(action, button)) return;
    switch (action) {
      case 'play':
        game.prepareMatch();
        break;
      case 'characters':
        this.openLobby();
        break;
      case 'armory':
        this.openPage('armory');
        break;
      case 'armory-pick':
        this.armoryPick = button.dataset.id;
        this.armoryTier = null;
        this.renderArmory();
        break;
      case 'armory-tier':
        this.armoryTier = Number(button.dataset.tier);
        this.renderArmory();
        break;
      case 'armory-equip':
        game.settings.lobbyWeapon = { id: this.armoryPick, tier: this.armoryTier };
        game.saveSettings();
        this.previewCharacter = null;
        this.renderArmory();
        break;
      case 'boss-toggle':
        game.settings.boss = !game.settings.boss;
        game.saveSettings();
        this.refreshMenu();
        break;
      case 'fair-toggle':
        game.settings.fairTraits = !game.settings.fairTraits;
        game.saveSettings();
        this.refreshMenu();
        break;
      case 'drop-in':
        game.prepareMatch();
        break;
      case 'skin':
        this.pickSkin(button.dataset.skin);
        break;
      case 'pick-character':
        this.pickCharacter(button.dataset.id);
        break;
      case 'buy-character':
        this.buyCharacter(button.dataset.id);
        break;
      case 'difficulty':
        game.settings.difficulty = button.dataset.value;
        game.saveSettings();
        this.refreshMenu();
        break;
      case 'mode':
        game.settings.mode = button.dataset.value;
        game.saveSettings();
        this.refreshMenu();
        break;
      case 'boss':
        game.settings.boss = button.dataset.value === 'on';
        game.saveSettings();
        this.refreshMenu();
        break;
      case 'fair':
        game.settings.fairTraits = button.dataset.value === 'on';
        game.saveSettings();
        this.refreshMenu();
        break;
      case 'quality':
        game.settings.quality = button.dataset.value;
        game.settings.qualityChosen = true;
        game.saveSettings();
        game.resize();
        this.refreshMenu();
        break;
      case 'howto':
      case 'settings':
        this.returnTo = this.current;
        this.show(action);
        break;
      case 'back':
        this.back();
        break;
      case 'resume':
        this.closePause();
        break;
      case 'quit':
      case 'main-menu':
        this.closeLevelUp(true);
        game.startDemo();
        this.show('menu');
        break;
      case 'again':
        this.closeLevelUp(true);
        game.prepareMatch();
        break;
      case 'spectate-results':
        game.finishMatch(false);
        break;
      case 'spectate-again':
        game.finishMatch(false, false);
        game.prepareMatch();
        break;
      case 'locker':
      case 'shop':
      case 'challenges':
      case 'pass':
      case 'stats':
        this.openPage(action);
        break;
      case 'locker-tab':
        this.lockerTab = button.dataset.tab;
        this.renderLocker();
        break;
      case 'equip-cosmetic':
        this.equipCosmetic(button.dataset.type, button.dataset.id || null);
        break;
      case 'buy':
        this.buyCosmetic(button.dataset.id);
        break;
      case 'try-emote':
        this.tryEmote();
        break;
      case 'reset-progress':
        document.getElementById('confirm-modal').hidden = false;
        break;
      case 'confirm-no':
        document.getElementById('confirm-modal').hidden = true;
        break;
      case 'confirm-yes':
        this.resetProgress();
        break;
      case 'levelup-close':
        this.closeLevelUp();
        break;
      case 'close-inventory':
        this.closeInventory();
        break;
      case 'close-loot':
        this.closeLoot();
        break;
      case 'loot-take':
        this.lootTake(Number(button.dataset.index));
        break;
      case 'loot-best':
        game.playerCommand({ op: 'loot-best', box: this.lootBox });
        this.renderLoot();
        break;
      case 'loot-supplies':
        game.playerCommand({ op: 'loot-supplies', box: this.lootBox });
        this.renderLoot();
        break;
      default:
        this.onInventoryAction(button);
    }
  }

  back() {
    if (this.current === 'pause') this.closePause();
    else this.show(this.returnTo || 'menu');
  }

  // A quick side-to-side shake for a button that can't be used yet.
  nudge(node) {
    node.classList.remove('nudge');
    void node.offsetWidth;
    node.classList.add('nudge');
  }

  // ---- Main menu ----

  refreshMenu() {
    const settings = this.game.settings;
    if (!DIFFICULTIES[settings.difficulty]) settings.difficulty = 'normal';
    if (!SQUAD_MODES[settings.mode]) settings.mode = 'solo';
    document.querySelectorAll('[data-action="difficulty"]').forEach(b => {
      b.classList.toggle('selected', b.dataset.value === settings.difficulty);
    });
    document.querySelectorAll('[data-action="mode"]').forEach(b => {
      b.classList.toggle('selected', b.dataset.value === settings.mode);
    });
    document.querySelectorAll('[data-action="boss"]').forEach(b => {
      b.classList.toggle('selected', (b.dataset.value === 'on') === !!settings.boss);
    });
    document.getElementById('difficulty-desc').textContent = DIFFICULTIES[settings.difficulty].desc;
    document.getElementById('mode-desc').textContent = SQUAD_MODES[settings.mode].desc;
    document.getElementById('boss-desc').textContent = settings.boss ? BOSS.desc : 'A normal battle royale with no boss.';
    document.querySelectorAll('[data-action="fair"]').forEach(b => {
      b.classList.toggle('selected', (b.dataset.value === 'on') === !!settings.fairTraits);
    });
    document.getElementById('fair-desc').textContent = settings.fairTraits ? FAIR_TRAITS_NOTE.on : FAIR_TRAITS_NOTE.off;
    // The lobby's on/off switches.
    const boss = document.getElementById('boss-toggle');
    boss.classList.toggle('on', !!settings.boss);
    boss.setAttribute('aria-pressed', String(!!settings.boss));
    document.getElementById('boss-desc').hidden = !settings.boss;
    const fair = document.getElementById('fair-toggle');
    fair.classList.toggle('on', !!settings.fairTraits);
    fair.setAttribute('aria-pressed', String(!!settings.fairTraits));
    // Under your character: who you are and what you're holding.
    const info = CHARACTERS[Progress.character()];
    const weapon = this.lobbyWeapon();
    document.getElementById('stage-name').textContent = info.name;
    document.getElementById('stage-sub').textContent =
      `${this.game.currentSkin().name} skin  |  ${RARITIES[weapon.tier].name} ${WEAPONS[weapon.id].name}`;
    document.getElementById('stage-name').style.setProperty('--accent', info.color);
    document.querySelectorAll('[data-action="quality"]').forEach(b => {
      b.classList.toggle('selected', b.dataset.value === (settings.quality || 'auto'));
    });
    const qualityNow = document.getElementById('quality-now');
    const level = GRAPHICS_LEVELS[this.game.graphicsLevel()];
    if (qualityNow) qualityNow.textContent = `Now: ${level.label}`;
    const paused = Object.keys(GFX_FEATURES).length - level.fx.length;
    document.getElementById('gfx-note').textContent = paused ? `${paused} of these are resting at the current quality level, even if switched on.` : 'Each one can be switched off on its own.';
    const best = this.game.best;
    const rows = [
      ['Matches', best.matches],
      ['Wins', best.wins],
      ['Best place', best.bestPlacement ? `#${best.bestPlacement}` : '-'],
      ['Most kills', best.mostKills],
      ['Most damage', best.mostDamage],
      ['Longest run', best.longestSurvival ? formatTime(best.longestSurvival) : '-'],
    ];
    const list = document.getElementById('best-stats');
    list.replaceChildren();
    for (const [label, value] of rows) {
      const row = el('div', 'stat-row');
      row.append(el('span', '', label), el('strong', '', String(value)));
      list.append(row);
    }
    this.renderProfileBar(document.getElementById('profile-bar'));
    Progress.refreshChallenges();
    const open = ['daily', 'weekly'].reduce((n, k) => n + Progress.profile.challenges[k].list.filter(c => !c.done).length, 0);
    const dot = document.getElementById('nav-challenges');
    dot.textContent = open;
    dot.classList.toggle('on', open > 0);
  }

  // Level badge, XP bar and coins.
  renderProfileBar(node) {
    const p = Progress.profile;
    node.replaceChildren();
    const track = el('div', 'xp-track');
    const fill = el('span', 'xp-fill');
    fill.style.width = `${(p.xp / xpToNext(p.level)) * 100}%`;
    track.append(fill);
    const coins = el('span', 'coin-count');
    coins.append(coinText(p.coins));
    if (node.classList.contains('profile-chip')) {
      // The lobby's top-left chip: badge, level and XP bar stacked, then coins.
      const col = el('div', 'profile-col');
      const row = el('div', 'profile-row');
      row.append(el('span', 'profile-level', `Level ${p.level}`), el('span', 'xp-text', `${p.xp.toLocaleString()} / ${xpToNext(p.level).toLocaleString()} XP`));
      col.append(row, track);
      node.append(el('span', 'level-badge', String(p.level)), col, coins);
      return;
    }
    node.append(el('span', 'level-badge', String(p.level)), track, el('span', 'xp-text', `${p.xp} / ${xpToNext(p.level)} XP`), coins);
  }

  setCoins(id, bump = false) {
    const node = document.getElementById(id);
    node.replaceChildren(coinText(Progress.profile.coins));
    if (bump) {
      node.classList.remove('bump');
      void node.offsetWidth;
      node.classList.add('bump');
    }
  }

  // ---- Locker ----

  renderLocker() {
    const tabs = document.getElementById('locker-tabs');
    tabs.replaceChildren();
    for (const [type, info] of Object.entries(COSMETIC_TYPES)) {
      const tab = el('button', `tab${type === this.lockerTab ? ' selected' : ''}`, info.label);
      tab.dataset.action = 'locker-tab';
      tab.dataset.tab = type;
      tabs.append(tab);
    }
    this.setCoins('locker-coins');
    const grid = document.getElementById('locker-grid');
    grid.replaceChildren();
    const type = this.lockerTab;
    if (type === 'skin') {
      const current = this.game.currentSkin();
      for (const skin of SKINS) {
        const unlocked = this.game.skinUnlocked(skin);
        const card = this.cosmeticCard({ id: skin.id, type: 'skin', name: skin.name, rarity: skin.rarity || (skin.unlock ? 2 : 0) });
        card.classList.toggle('equipped', skin === current);
        if (unlocked) {
          card.dataset.action = 'equip-cosmetic';
          card.dataset.type = 'skin';
          card.dataset.id = skin.id;
        } else {
          card.classList.add('locked');
          card.append(el('span', 'cosmetic-sub', this.howToGet(skin.id, skin)));
        }
        grid.append(card);
      }
    } else {
      if (type !== 'emote') {
        const none = this.cosmeticCard({ id: null, type, name: type === 'glider' || type === 'melee' ? 'Default' : 'None', rarity: 0 });
        none.dataset.action = 'equip-cosmetic';
        none.dataset.type = type;
        none.classList.toggle('equipped', !Progress.equipped(type));
        grid.append(none);
      }
      for (const item of COSMETICS.filter(c => c.type === type)) {
        const card = this.cosmeticCard(item);
        if (Progress.owns(item.id)) {
          card.dataset.action = 'equip-cosmetic';
          card.dataset.type = type;
          card.dataset.id = item.id;
          card.classList.toggle('equipped', Progress.equipped(type) === item.id);
        } else {
          card.classList.add('locked');
          card.append(el('span', 'cosmetic-sub', this.howToGet(item.id)));
        }
        grid.append(card);
      }
    }
    this.updateLockerName();
  }

  howToGet(id, skin = null) {
    if (skin && skin.unlock) return `${skin.unlock.text} (${Math.min(this.game.best[skin.unlock.stat], skin.unlock.value)}/${skin.unlock.value})`;
    const tier = PASS_REWARDS.find(r => r.item === id);
    if (tier) return `Battle Pass tier ${tier.tier}`;
    const item = COSMETIC_BY_ID[id];
    return item && item.price ? `Shop, ${item.price} coins` : 'Locked';
  }

  cosmeticCard(item) {
    const card = el('button', 'cosmetic-card');
    card.style.setProperty('--rarity', RARITIES[item.rarity || 0].color);
    if (item.id) card.append(cosmeticCanvas(item, 92));
    else card.append(el('div', 'coin-pile', '-'));
    card.append(el('span', 'cosmetic-name', item.name));
    if (item.id) card.append(el('span', 'cosmetic-sub', `${RARITIES[item.rarity || 0].name} ${COSMETIC_TYPES[item.type].single}`));
    return card;
  }

  equipCosmetic(type, id) {
    if (type === 'skin') this.pickSkin(id);
    else Progress.equip(type, id);
    if (this.current === 'shop') this.renderShop();
    else this.renderLocker();
  }

  updateLockerName() {
    const type = this.lockerTab;
    const id = type === 'skin' ? this.game.currentSkin().id : Progress.equipped(type);
    const item = id && (COSMETIC_BY_ID[id] || SKINS.find(k => k.id === id));
    document.getElementById('locker-name').textContent = item ? item.name : (type === 'glider' || type === 'melee' ? 'Default' : 'None');
  }

  tryEmote() {
    const id = Progress.equipped('emote');
    if (this.previewCharacter && this.previewCharacter.startEmote(id, performance.now() / 1000)) Sound.play('emote');
  }

  // ---- Shop ----

  renderShop() {
    const shop = Progress.shopToday();
    this.setCoins('shop-coins');
    const chars = document.getElementById('shop-characters');
    chars.replaceChildren();
    for (const id of CHARACTER_ORDER) {
      const info = CHARACTERS[id];
      const card = el('div', 'cosmetic-card char-shop-card');
      const owned = Progress.ownsCharacter(id);
      const reached = Progress.levelReached(id);
      card.style.setProperty('--rarity', info.color);
      card.classList.toggle('premium', !!info.premium);
      card.classList.toggle('level-locked', !owned && !reached);
      card.classList.toggle('buyable', Progress.canBuyCharacter(id));
      card.append(characterCanvas(id, 84, this.game.currentSkin().color, !owned && !reached), el('span', 'cosmetic-name', info.name));
      const traits = el('div', 'char-traits-mini');
      traits.append(el('span', 'trait-good', `+ ${info.strength}`));
      if (info.bonus) traits.append(el('span', 'trait-good', `+ Bonus: ${info.bonus}`));
      traits.append(info.weakness && info.weakness !== 'None' ? el('span', 'trait-bad', `- ${info.weakness}`) : el('span', 'trait-none', 'No weakness'));
      card.append(traits);
      let button;
      if (owned) {
        card.classList.add('equipped');
        card.append(el('span', 'cosmetic-badge', info.price ? 'Owned' : 'Free'));
        button = this.actionButton(Progress.character() === id ? 'Picked' : 'Pick', 'pick-character', { id });
      } else {
        if (info.premium) card.append(el('span', 'cosmetic-badge premium-badge', 'Premium'));
        if (!reached) {
          card.append(el('span', 'char-shop-level', `Level ${Progress.characterLevel(id)}`), levelProgressBar(id));
          button = this.actionButton(`Level ${Progress.characterLevel(id)}`, 'buy-character', { id });
          button.append(' ', coinText(info.price));
          button.classList.add('disabled');
        } else {
          button = this.actionButton('', 'buy-character', { id });
          button.append(coinText(info.price));
          if (Progress.profile.coins < info.price) button.classList.add('disabled');
        }
      }
      card.append(button);
      chars.append(card);
    }
    document.getElementById('shop-refresh').textContent = `New items in ${formatCountdown(shop.refreshIn)}`;
    for (const [id, list] of [['shop-daily', shop.daily], ['shop-always', shop.always]]) {
      const grid = document.getElementById(id);
      grid.replaceChildren();
      for (const itemId of list) {
        const item = COSMETIC_BY_ID[itemId];
        const card = this.cosmeticCard(item);
        card.dataset.item = itemId;
        let button;
        if (Progress.owns(itemId)) {
          card.classList.add('equipped');
          card.append(el('span', 'cosmetic-badge', 'Owned'));
          button = this.actionButton('Equip', 'equip-cosmetic', { type: item.type, id: itemId });
        } else {
          button = this.actionButton('', 'buy', { id: itemId });
          button.append(coinText(item.price));
          if (Progress.profile.coins < item.price) button.classList.add('disabled');
        }
        card.append(button);
        grid.append(card);
      }
    }
  }

  buyCosmetic(id) {
    const msg = document.getElementById('shop-msg');
    const result = Progress.buy(id);
    if (!result.ok) {
      msg.textContent = result.reason;
      msg.className = 'shop-msg';
      return;
    }
    Sound.play('coin');
    this.renderShop();
    msg.textContent = `${COSMETIC_BY_ID[id].name} is yours! Equip it here or in the Locker.`;
    msg.className = 'shop-msg good';
    this.setCoins('shop-coins', true);
  }

  // ---- Armory ----

  // Every gun, large, with its stats at each rarity. One can be picked to hold in the lobby.
  renderArmory() {
    const ids = Object.keys(WEAPONS).filter(id => !WEAPONS[id].secret);
    const lobby = this.lobbyWeapon();
    if (!this.armoryPick || !ids.includes(this.armoryPick)) this.armoryPick = lobby.id;
    const id = this.armoryPick;
    const tiers = weaponTiers(id);
    if (!tiers.includes(this.armoryTier)) this.armoryTier = id === lobby.id ? lobby.tier : tiers[tiers.length - 1];
    const tier = this.armoryTier;
    const w = WEAPONS[id];

    const grid = document.getElementById('armory-grid');
    grid.replaceChildren();
    for (const wid of ids) {
      const info = WEAPONS[wid];
      const top = weaponTiers(wid);
      const show = wid === id ? tier : top[top.length - 1];
      const card = el('button', 'cosmetic-card weapon-card-big');
      card.dataset.action = 'armory-pick';
      card.dataset.id = wid;
      card.style.setProperty('--rarity', RARITIES[show].color);
      card.classList.toggle('selected', wid === id);
      card.classList.toggle('equipped', wid === lobby.id);
      card.append(weaponCanvas(createWeaponItem(wid, show), 140, 92), el('span', 'cosmetic-name', info.name));
      const span = info.ultimate ? 'Mythic only' : `${RARITIES[top[0]].name} to ${RARITIES[top[top.length - 1]].name}`;
      card.append(el('span', 'cosmetic-sub', span));
      if (wid === lobby.id) card.append(el('span', 'cosmetic-badge', 'In Lobby'));
      grid.append(card);
    }

    // The detail panel: big model, rarity tabs, stat bars.
    const canvas = document.getElementById('armory-preview');
    const dpr = canvasDpr();
    canvas.width = Math.round(canvas.clientWidth * dpr) || 300;
    canvas.height = Math.round(canvas.clientHeight * dpr) || 200;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const color = RARITIES[tier].color;
    const glow = ctx.createRadialGradient(canvas.width / 2, canvas.height / 2, 4, canvas.width / 2, canvas.height / 2, canvas.width * 0.5);
    glow.addColorStop(0, `${color}88`);
    glow.addColorStop(1, `${color}00`);
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    drawItemIcon(ctx, createWeaponItem(id, tier), canvas.width / 2, canvas.height / 2, Math.min(canvas.width, canvas.height * 1.6) * 0.78);

    const name = document.getElementById('armory-name');
    name.replaceChildren(el('span', 'armory-rarity', RARITIES[tier].name), document.createTextNode(w.name));
    name.style.setProperty('--rarity', color);
    const tabs = document.getElementById('armory-rarities');
    tabs.replaceChildren();
    for (const t of tiers) {
      const tab = el('button', `tab rarity-tab${t === tier ? ' selected' : ''}`, RARITIES[t].name);
      tab.dataset.action = 'armory-tier';
      tab.dataset.tier = t;
      tab.style.setProperty('--rarity', RARITIES[t].color);
      tabs.append(tab);
    }
    const stats = getWeaponStats(id, tier);
    const bars = document.getElementById('armory-stats');
    bars.replaceChildren();
    for (const bar of STAT_BARS) {
      const row = el('div', 'stat-bar');
      const track = el('div', 'bar-track');
      const fill = el('span', 'bar-fill');
      fill.style.width = `${clamp(bar.value(stats) / bar.max, 0.04, 1) * 100}%`;
      fill.style.background = color;
      track.append(fill);
      row.append(el('span', '', bar.label), track, el('span', 'bar-value', String(bar.text(stats))));
      bars.append(row);
    }
    document.getElementById('armory-role').textContent = w.role;
    const equip = document.getElementById('armory-equip');
    const shown = lobby.id === id && lobby.tier === tier;
    equip.textContent = shown ? 'Shown in Lobby' : 'Show in Lobby';
    equip.classList.toggle('disabled', shown);
    equip.disabled = shown;
  }

  // ---- Challenges ----

  renderChallenges() {
    Progress.refreshChallenges();
    const sets = Progress.profile.challenges;
    document.getElementById('ch-daily-refresh').textContent = `New challenges in ${formatCountdown(msUntilMidnight())}`;
    document.getElementById('ch-weekly-refresh').textContent = `New challenges in ${formatCountdown(msUntilMonday())}`;
    for (const kind of ['daily', 'weekly']) {
      const list = document.getElementById(`ch-${kind}`);
      list.replaceChildren();
      const reward = CHALLENGE_REWARDS[kind];
      for (const entry of sets[kind].list) {
        const def = CHALLENGE_BY_ID[entry.id];
        const row = el('div', `challenge${entry.done ? ' done' : ''}`);
        row.dataset.challenge = entry.id;
        const rewardNode = el('span', 'challenge-reward', `+${reward.xp} XP  `);
        rewardNode.append(coinText(reward.coins));
        const track = el('div', 'xp-track');
        const fill = el('span', 'xp-fill');
        fill.style.width = `${(entry.progress / def.target) * 100}%`;
        track.append(fill);
        row.append(el('span', 'challenge-text', `${entry.done ? 'Done: ' : ''}${def.text}`), rewardNode,
          track, el('span', 'challenge-count', `${entry.progress.toLocaleString()} / ${def.target.toLocaleString()}`));
        list.append(row);
      }
    }
  }

  // ---- Reward track ----

  renderPass() {
    const p = Progress.profile;
    this.setCoins('pass-coins');
    document.getElementById('pass-level').textContent = p.level;
    document.getElementById('pass-fill').style.width = `${(p.xp / xpToNext(p.level)) * 100}%`;
    document.getElementById('pass-xp').textContent = `${p.xp} / ${xpToNext(p.level)} XP to level ${p.level + 1}`;
    document.getElementById('pass-info').textContent = p.level >= PASS_TIERS
      ? 'Every tier unlocked. Keep levelling for more coins.'
      : `Each level unlocks the next tier. ${PASS_TIERS - p.level} tiers to go. Rewards go straight into your Locker.`;
    const row = document.getElementById('pass-row');
    row.replaceChildren();
    let current = null;
    for (const r of PASS_REWARDS) {
      const item = r.item ? COSMETIC_BY_ID[r.item] : null;
      const card = el('div', 'pass-tier');
      card.style.setProperty('--rarity', item ? RARITIES[item.rarity].color : '#ffc531');
      card.append(el('span', 'pass-tier-number', `Tier ${r.tier}`));
      if (item) {
        card.append(cosmeticCanvas(item, 124), el('span', 'cosmetic-name', item.name), el('span', 'cosmetic-sub', COSMETIC_TYPES[item.type].single));
      } else {
        const pile = el('div', 'coin-pile');
        pile.append(el('span', 'coin'));
        card.append(pile, el('span', 'cosmetic-name', `${r.coins} coins`), el('span', 'cosmetic-sub', 'Coins'));
      }
      const claimed = p.passClaimed.includes(r.tier);
      card.classList.toggle('claimed', claimed);
      card.classList.toggle('locked', !claimed);
      if (r.tier === p.level + 1) {
        card.classList.add('current');
        current = card;
      }
      row.append(card);
    }
    if (current) {
      // Centre the current tier. Measured against the row itself so it works at any UI scale.
      const centre = () => {
        const scale = row.getBoundingClientRect().width / (row.offsetWidth || 1) || 1;
        const off = (current.getBoundingClientRect().left - row.getBoundingClientRect().left) / scale + row.scrollLeft;
        row.scrollLeft = off - row.clientWidth / 2 + current.clientWidth / 2;
      };
      centre();
      requestAnimationFrame(centre);
      setTimeout(centre, 60);
    }
  }

  // ---- Stats ----

  renderStats() {
    const b = this.game.best;
    const s = Progress.profile.stats;
    const deaths = Math.max(0, b.matches - b.wins);
    const fav = Progress.favoriteWeapon();
    const rows = [
      ['Favorite weapon', fav ? `${fav.name} (${fav.kills} kill${fav.kills === 1 ? '' : 's'})` : '-', true],
      ['Games played', b.matches],
      ['Wins', b.wins],
      ['Win rate', b.matches ? `${Math.round((b.wins / b.matches) * 100)}%` : '-'],
      ['Kills', b.totalKills],
      ['K/D', (b.totalKills / Math.max(1, deaths)).toFixed(2)],
      ['Best placement', b.bestPlacement ? `#${b.bestPlacement}` : '-'],
      ['Most kills', b.mostKills],
      ['Most damage', b.mostDamage],
      ['Total damage', s.damage.toLocaleString()],
      ['Top 10 finishes', s.top10],
      ['Chests opened', s.chests],
      ['Time played', formatTime(s.timePlayed)],
      ['Challenges done', s.challengesDone],
      ['Level', Progress.profile.level],
    ];
    const grid = document.getElementById('stats-grid');
    grid.replaceChildren();
    for (const [label, value, big] of rows) {
      const box = el('div', `end-stat${big ? ' big' : ''}`);
      box.append(el('span', 'end-stat-label', label), el('strong', '', String(value)));
      grid.append(box);
    }
  }

  resetProgress() {
    const game = this.game;
    Progress.reset();
    game.best = { ...DEFAULT_BEST };
    saveJson(STORAGE_BEST, game.best);
    game.settings.skin = DEFAULT_SETTINGS.skin;
    game.saveSettings();
    this.previewCharacter = null;
    document.getElementById('confirm-modal').hidden = true;
    this.returnTo = 'menu';
    this.show('settings');
  }

  // ---- Lobby ----

  openLobby() {
    this.returnTo = 'menu';
    this.show('lobby');
    this.setCoins('lobby-coins');
    this.renderCharacters();
    this.renderSkins();
    document.getElementById('lobby-info').textContent =
      lobbyLine(this.game.settings);
  }

  renderSkins() {
    const game = this.game;
    const grid = document.getElementById('skin-grid');
    grid.replaceChildren();
    const current = game.currentSkin();
    for (const skin of SKINS) {
      const unlocked = game.skinUnlocked(skin);
      const card = el('button', 'skin-card');
      card.dataset.action = 'skin';
      card.dataset.skin = skin.id;
      card.classList.toggle('selected', skin === current);
      card.classList.toggle('locked', !unlocked);
      const swatch = el('span', `swatch ${skin.pattern || ''}`);
      swatch.style.setProperty('--skin', skin.color);
      card.append(swatch, el('span', 'skin-label', skin.name));
      if (!unlocked) card.append(el('span', 'skin-lock', this.howToGet(skin.id, skin)));
      grid.append(card);
    }
    document.getElementById('skin-name').textContent = current.name;
  }

  // ---- Characters ----

  // The character cards and the trait box, in the lobby and the multiplayer lobby.
  renderCharacters() {
    const color = this.game.currentSkin().color;
    const current = Progress.character();
    const shown = this.charFocus && CHARACTERS[this.charFocus] ? this.charFocus : current;
    this.setCoins('lobby-coins');
    for (const [gridId, traitsId, size] of [['char-grid', 'char-traits', 56], ['mp-char-grid', 'mp-char-traits', 44]]) {
      const grid = document.getElementById(gridId);
      if (!grid) continue;
      grid.replaceChildren();
      for (const id of CHARACTER_ORDER) {
        const info = CHARACTERS[id];
        const owned = Progress.ownsCharacter(id);
        const card = el('button', 'char-card');
        card.dataset.action = 'pick-character';
        card.dataset.id = id;
        card.style.setProperty('--accent', info.color);
        const reached = Progress.levelReached(id);
        card.classList.toggle('selected', id === current);
        card.classList.toggle('locked', !owned);
        card.classList.toggle('level-locked', !owned && !reached);
        card.classList.toggle('buyable', Progress.canBuyCharacter(id));
        card.classList.toggle('premium', !!info.premium);
        card.classList.toggle('focused', id === shown && id !== current);
        card.append(el('span', 'char-accent'), characterCanvas(id, size, color, !owned && !reached), el('span', 'char-name', owned || reached ? info.name : '???'));
        card.append(el('span', 'char-price', characterStatus(id)));
        if (!owned && !reached) card.append(levelProgressBar(id));
        else if (Progress.canBuyCharacter(id)) card.append(el('span', 'char-ready', 'Ready!'));
        grid.append(card);
      }
      this.renderCharacterTraits(document.getElementById(traitsId), shown);
    }
  }

  renderCharacterTraits(box, id) {
    if (!box) return;
    const info = CHARACTERS[id];
    box.replaceChildren();
    const title = el('strong', '', info.name);
    if (info.premium) title.append(el('span', 'char-premium-tag', 'Premium'));
    box.append(title, el('p', 'char-blurb', info.blurb));
    const line = (sign, cls, text) => {
      const row = el('div', 'trait');
      row.append(el('span', cls, sign), el('span', '', text));
      box.append(row);
    };
    line('+', 'trait-good', info.strength);
    if (info.bonus) line('+', 'trait-good', `Bonus: ${info.bonus}`);
    if (info.weakness && info.weakness !== 'None') line('-', 'trait-bad', info.weakness);
    else line('=', 'trait-none', 'No weakness');
    if (this.game.settings.fairTraits) box.append(el('p', 'char-blurb', 'Fair Traits is on: in your matches every character plays the same.'));
    if (!Progress.ownsCharacter(id)) {
      const need = Progress.characterLevel(id);
      if (!Progress.levelReached(id)) {
        const req = el('div', 'char-requirement');
        req.append(el('span', '', `Needs level ${need} (you are ${Progress.profile.level}), then `), coinText(info.price));
        req.append(levelProgressBar(id));
        box.append(req);
      }
      const buy = el('button', 'btn btn-tiny');
      buy.dataset.action = 'buy-character';
      buy.dataset.id = id;
      buy.append(`Unlock for `, coinText(info.price));
      if (!Progress.canBuyCharacter(id)) buy.classList.add('disabled');
      if (!Progress.levelReached(id)) buy.replaceChildren(`Locked until level ${need}`);
      box.append(buy);
    }
  }

  pickCharacter(id) {
    if (!CHARACTERS[id]) return;
    this.charFocus = id;
    if (Progress.pickCharacter(id)) {
      this.charFocus = null;
      // Online, the lobby hears about it straight away.
      const online = this.game.online;
      if (online && online.connected && online.lobby && !online.match) online.hello();
    }
    this.renderCharacters();
    if (this.current === 'shop') this.renderShop();
  }

  buyCharacter(id) {
    const result = Progress.buyCharacter(id);
    const msg = document.getElementById('shop-msg');
    if (!result.ok) {
      if (this.current === 'shop') {
        msg.textContent = result.reason;
        msg.className = 'shop-msg';
      } else {
        const box = document.getElementById(this.current === 'multiplayer' ? 'mp-char-traits' : 'char-traits');
        if (box) box.append(el('p', 'char-blurb', result.reason));
      }
      return;
    }
    Sound.play('coin');
    Progress.pickCharacter(id);
    this.charFocus = null;
    if (this.current === 'shop') {
      this.renderShop();
      msg.textContent = `${CHARACTERS[id].name} unlocked and picked! Change character any time in the lobby.`;
      msg.className = 'shop-msg good';
      this.setCoins('shop-coins', true);
    }
    this.renderCharacters();
    const online = this.game.online;
    if (online && online.connected && online.lobby && !online.match) online.hello();
  }

  pickSkin(id) {
    const skin = SKINS.find(s => s.id === id);
    if (!skin || !this.game.skinUnlocked(skin)) return;
    this.game.settings.skin = id;
    this.game.saveSettings();
    this.renderSkins();
    this.renderCharacters();
  }

  // A big, bouncing copy of your character with the chosen skin and cosmetics.
  // The lobby and the Locker share it; the Locker shows the glider or melee skin when that tab is open.
  drawPreview(now) {
    if (!['menu', 'lobby', 'locker'].includes(this.current)) {
      this.previewRunning = false;
      return;
    }
    requestAnimationFrame(t => this.drawPreview(t));
    const stage = this.current === 'menu';
    const locker = this.current === 'locker';
    const canvas = document.getElementById(stage ? 'menu-preview' : locker ? 'locker-preview' : 'skin-preview');
    // Keep the canvas's pixels matched to its size on screen, so it stays sharp at any scale.
    const dpr = canvasDpr();
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    const skin = this.game.currentSkin();
    const weapon = this.lobbyWeapon();
    if (!this.previewCharacter) {
      this.previewCharacter = new Character('You', 0, 0, skin.color, false);
      this.previewCharacter.inventory.add(createWeaponItem(weapon.id, weapon.tier));
    }
    const ch = this.previewCharacter;
    const held = ch.inventory.weapons[0];
    if (!held || held.weaponId !== weapon.id || held.tier !== weapon.tier) ch.inventory.weapons[0] = createWeaponItem(weapon.id, weapon.tier);
    const t = now / 1000;
    ch.character = !stage && this.charFocus && CHARACTERS[this.charFocus] ? this.charFocus : Progress.character();
    ch.color = skin.color;
    ch.pattern = skin.pattern || null;
    ch.cosmetics = this.game.playerCosmetics();
    const meleeId = Progress.equipped('melee') || 'hatchet';
    if (ch.inventory.melee.meleeId !== meleeId) ch.inventory.melee = createMeleeItem(meleeId);
    ch.inventory.active = locker && this.lockerTab === 'melee' ? MELEE_SLOT : 0;
    const size = Math.min(canvas.width, canvas.height);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (stage) {
      // The lobby: standing still and idling, turning slowly to show off the outfit and weapon.
      ch.aim = -0.25 + Math.sin(t * 0.55) * 0.6 + Math.sin(t * 1.3) * 0.06;
      ch.vx = 0;
      ch.walkPhase = 0;
      const shot = (t % 5.2) / 0.2;
      ch.recoil = shot < 1 ? 1 - shot : 0;
      const breathe = 1 + Math.sin(t * 2.1) * 0.015;
      ctx.translate(canvas.width / 2 - size * 0.07, canvas.height * 0.74);
      // A soft round shadow on the ground under the character.
      ctx.fillStyle = 'rgba(20, 16, 34, 0.35)';
      ctx.beginPath();
      ctx.ellipse(0, size * 0.03, size * 0.2, size * 0.075, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.scale((size / 100) * 0.66 * breathe, (size / 100) * 0.66 * breathe);
      ch.draw(ctx, t);
      return;
    }
    ch.aim = Math.sin(t * 0.8) * 0.9 + 0.3;
    ch.vx = 100;
    ch.walkPhase = t * 6;
    // Every few seconds the preview fires a shot, so you can see the recoil pose.
    const shot = (t % 2.6) / 0.18;
    ch.recoil = ch.inventory.active === 0 && shot < 1 ? 1 - shot : 0;
    ctx.fillStyle = '#d6ecc4';
    circlePath(ctx, canvas.width / 2, canvas.height / 2 + size * 0.04, size * 0.42);
    ctx.fill();
    const k = size / 260;
    if (locker && this.lockerTab === 'glider') {
      ctx.translate(canvas.width / 2, canvas.height / 2 + 70 * k);
      ctx.scale(1.5 * k, 1.5 * k);
      drawGlider(ctx, { x: 0, y: 0, altitude: 0.35, walkPhase: 0, color: skin.color, cosmetics: ch.cosmetics }, t);
      return;
    }
    ctx.translate(canvas.width / 2 - 10 * k, canvas.height / 2 + 10 * k);
    ctx.scale(3.0 * k, 3.0 * k);
    ch.draw(ctx, t);
  }

  // ---- Loading ----

  showLoading(theme, seed) {
    const themeId = Object.keys(MAP_THEMES).find(id => MAP_THEMES[id] === theme);
    document.getElementById('loading-theme').textContent = theme.label;
    document.getElementById('loading-name').textContent = theme.name;
    document.getElementById('loading-blurb').textContent = THEME_BLURBS[themeId] || '';
    document.getElementById('loading-layout').textContent = `Fresh random layout #${seed}`;
    document.getElementById('loading-tip').textContent = pick(LOADING_TIPS);
    this.show('loading');
  }

  // ---- How to play (rarity and bot sections come straight from the config) ----

  buildHowTo() {
    const rarities = document.getElementById('howto-rarities');
    RARITIES.forEach(r => {
      const chip = el('span', 'rarity-chip', r.name);
      chip.style.setProperty('--rarity', r.color);
      rarities.append(chip);
    });
    const guide = document.getElementById('howto-weapons');
    const entry = (item, name, role) => {
      const row = el('div', 'guide-row');
      const text = el('div', 'guide-text');
      text.append(el('strong', '', name), el('span', '', role));
      row.append(iconCanvas(item, 46), text);
      guide.append(row);
    };
    for (const [id, w] of Object.entries(WEAPONS)) {
      if (!w.ultimate && !w.secret) entry(createWeaponItem(id, Math.max(w.minTier, 2)), w.name, w.role);
    }
    // Mythics get their own list: every Ultimate Supply Drop special, then the merged Mythic guns.
    const mythics = document.getElementById('howto-mythics');
    const mythicEntry = (item, name, role) => {
      const row = el('div', 'guide-row');
      const text = el('div', 'guide-text');
      text.append(el('strong', '', name), el('span', '', role));
      row.append(iconCanvas(item, 46), text);
      mythics.append(row);
    };
    for (const [id, w] of Object.entries(WEAPONS)) {
      if (w.ultimate) mythicEntry(createWeaponItem(id, MYTHIC), w.name, w.role.replace('Ultimate Supply Drop only. ', ''));
    }
    const names = Object.keys(MYTHICS.mergeCharges).map(id => WEAPONS[id].name);
    const merged = `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}`;
    mythicEntry(createWeaponItem('rifle', MYTHIC), 'Merged Mythics',
      `Merge two Legendary copies of the ${merged} to get a Mythic one: the hardest-hitting version of that gun, with a rainbow aura and its own limited charges.`);
    entry(createMeleeItem(MAP_THEMES.village.melee), 'Melee', 'Everyone lands with one that suits the map: a hatchet, shovel, candy cane, toy mallet, surf paddle, crowbar, pickaxe or rolling pin. Melee skins from the Locker change the look, not the stats. Swings in an arc and breaks crates and trees.');
    for (const [id, t] of Object.entries(THROWABLES)) entry(createThrowableItem(id, 2), t.name, t.role);
    const maps = document.getElementById('howto-maps');
    for (const [id, theme] of Object.entries(MAP_THEMES)) {
      const row = el('div', 'map-row');
      const swatch = el('span', 'map-swatch');
      swatch.style.background = `linear-gradient(135deg, ${theme.ground} 50%, ${theme.tree.leaf} 50%)`;
      const text = el('div');
      text.append(el('strong', '', `${theme.name} (${theme.label})`), el('span', '', THEME_BLURBS[id]));
      row.append(swatch, text);
      maps.append(row);
    }
    const difficulty = document.getElementById('howto-difficulty');
    for (const diff of Object.values(DIFFICULTIES)) {
      const row = el('p', 'bot-row');
      row.append(el('strong', '', `${diff.name}: `), document.createTextNode(diff.desc));
      difficulty.append(row);
    }
    const chars = document.getElementById('howto-characters');
    for (const id of CHARACTER_ORDER) {
      const info = CHARACTERS[id];
      const row = el('p', 'bot-row');
      const cost = info.price ? ` (level ${Progress.characterLevel(id)}, ${info.price.toLocaleString()} coins)` : ' (free)';
      const name = el('strong', '', `${info.name}${info.premium ? ' [Premium]' : ''}${cost}: `);
      name.style.color = shade(info.color, -0.15);
      const weak = info.weakness && info.weakness !== 'None' ? ` Weakness: ${info.weakness.charAt(0).toLowerCase()}${info.weakness.slice(1)}.` : ' No weakness.';
      row.append(name, document.createTextNode(`${info.strength}.${info.bonus ? ` Bonus: ${info.bonus.charAt(0).toLowerCase()}${info.bonus.slice(1)}.` : ''}${weak}`));
      chars.append(row);
    }
    const bots = document.getElementById('howto-bots');
    for (const type of Object.values(BOT_TYPES)) {
      const row = el('p', 'bot-row');
      const name = el('strong', '', `${type.name}: `);
      name.style.color = type.color;
      row.append(name, document.createTextNode(type.description));
      bots.append(row);
    }
  }

  // Four volume sliders (master, effects, music, UI), each saved as you drag it.
  bindSettings() {
    const settings = this.game.settings;
    const fps = document.getElementById('show-fps');
    document.querySelectorAll('input[data-gfx]').forEach(box => {
      box.checked = settings[box.dataset.gfx] !== false;
      box.addEventListener('change', () => {
        settings[box.dataset.gfx] = box.checked;
        this.game.saveSettings();
        Sound.play('click');
      });
    });
    document.querySelectorAll('input[data-setting]').forEach(slider => {
      const key = slider.dataset.setting;
      const bus = slider.dataset.bus;
      const value = slider.parentElement.querySelector('.setting-value');
      slider.value = Math.round(settings[key] * 100);
      value.textContent = `${slider.value}%`;
      slider.addEventListener('input', () => {
        settings[key] = slider.value / 100;
        value.textContent = `${slider.value}%`;
        Sound.setBusVolume(bus, settings[key]);
        this.game.saveSettings();
      });
      slider.addEventListener('change', () => {
        Sound.unlock();
        if (bus === 'ui') Sound.play('click');
        else if (bus !== 'music' && bus !== 'ambient') Sound.play('pickup');
      });
    });
    fps.checked = settings.showFps;
    fps.addEventListener('change', () => {
      this.game.settings.showFps = fps.checked;
      this.game.saveSettings();
    });
  }

  // ---- Pause ----

  openPause() {
    this.game.state = 'paused';
    this.returnTo = 'pause';
    this.show('pause');
  }

  closePause() {
    this.game.state = 'playing';
    this.hideAll();
  }

  // ---- Inventory ----

  openInventory() {
    this.game.state = 'inventory';
    this.renderInventory();
    this.show('inventory');
  }

  closeInventory() {
    this.game.state = 'playing';
    this.hideAll();
  }

  // ---- Loot boxes ----

  openLoot(box) {
    const game = this.game;
    game.state = 'looting';
    this.lootBox = box;
    this.lootOpenedAt = game.time;
    this.lootFocus = -1;
    Sound.play('lootbox', box.x, box.y);
    game.playerCommand({ op: 'loot-open', box });
    document.getElementById('loot-title').textContent = `${box.owner}'s Loot`;
    this.renderLoot();
    this.show('loot');
  }

  closeLoot() {
    this.lootBox = null;
    this.game.state = 'playing';
    this.hideAll();
  }

  // Closes on its own when you get hurt, walk off, or the box is emptied.
  checkLoot() {
    const game = this.game;
    const box = this.lootBox;
    const p = game.player;
    if (!box) return;
    let reason = null;
    if (!p.alive) reason = '';
    else if (p.lastHurt > this.lootOpenedAt) reason = 'Took damage';
    else if (!box.items.length || !game.lootBoxes.includes(box)) reason = '';
    else if (dist(p.x, p.y, box.x, box.y) > LOOT_BOX.closeRange) reason = 'Walked away';
    if (reason !== null) {
      this.closeLoot();
      if (reason) game.toast(reason, '#ff8a8a');
    } else if (box.items.length !== this.lootCount) {
      this.renderLoot();
    }
  }

  lootTake(index, slot = null) {
    const box = this.lootBox;
    const item = box && box.items[index];
    if (!item) return;
    this.game.playerCommand({ op: 'loot-take', box, index, slot });
    this.lootFocus = -1;
    this.renderLoot();
  }

  // Keyboard: Up/Down moves the highlight, 1-5 swaps it into a slot, Enter takes it.
  lootKeys() {
    const box = this.lootBox;
    if (!box) return;
    const order = [...document.querySelectorAll('#loot-items .loot-item')].map(n => Number(n.dataset.index));
    let at = order.indexOf(this.lootFocus);
    if (Input.wasPressed('ArrowDown')) at = Math.min(order.length - 1, at + 1);
    if (Input.wasPressed('ArrowUp')) at = Math.max(0, at - 1);
    if (at >= 0 && order[at] !== this.lootFocus) {
      this.lootFocus = order[at];
      this.highlightLoot();
    }
    const focused = box.items[this.lootFocus];
    if (!focused) return;
    if (Input.wasPressed('Enter')) this.lootTake(this.lootFocus);
    for (let i = 0; i < SLOT_COUNT; i++) {
      if (!Input.wasPressed(`Digit${i + 1}`)) continue;
      if (focused.kind === 'weapon') this.lootTake(this.lootFocus, i);
      else this.lootTake(this.lootFocus);
    }
  }

  highlightLoot() {
    for (const node of document.querySelectorAll('#loot-items .loot-item')) {
      node.classList.toggle('focused', Number(node.dataset.index) === this.lootFocus);
    }
  }

  renderLoot() {
    const box = this.lootBox;
    if (!box) return;
    if (!box.items.length) {
      this.closeLoot();
      return;
    }
    this.lootCount = box.items.length;
    const inv = this.game.player.inventory;
    const list = document.getElementById('loot-items');
    list.replaceChildren();
    const groups = [
      ['Weapons', 'weapon', (a, b) => b.tier - a.tier || weaponPower(b) - weaponPower(a)],
      ['Throwables', 'throwable', (a, b) => b.tier - a.tier],
      ['Self Revive', 'revive', () => 0],
      ['Heals', 'consumable', (a, b) => CONSUMABLE_ORDER.indexOf(b.id) - CONSUMABLE_ORDER.indexOf(a.id)],
      ['Ammo', 'ammo', (a, b) => b.amount - a.amount],
    ];
    for (const [title, kind, sort] of groups) {
      const items = box.items.filter(i => i.kind === kind).sort(sort);
      if (!items.length) continue;
      list.append(el('h3', 'loot-group', title));
      for (const item of items) list.append(this.lootRow(inv, box, item));
    }
    this.highlightLoot();
    this.renderLootSlots(inv);
  }

  lootRow(inv, box, item) {
    const index = box.items.indexOf(item);
    const row = el('div', 'loot-item');
    row.dataset.action = 'loot-take';
    row.dataset.index = index;
    if (item.tier !== undefined && item.kind !== 'consumable') {
      row.style.setProperty('--rarity', RARITIES[item.tier].color);
      row.classList.add('tiered');
      if (item.tier === MYTHIC) row.classList.add('mythic');
    }
    const text = el('div', 'loot-text');
    if (item.kind === 'weapon') {
      const stats = getWeaponStats(item.weaponId, item.tier);
      text.append(el('span', 'weapon-rarity', RARITIES[item.tier].name), el('strong', '', stats.name));
      text.append(this.compareStats(inv.current(), item));
      if (canMergeWith(inv, item)) {
        row.classList.add('can-merge');
        row.append(el('span', 'merge-badge', `Merges to ${RARITIES[item.tier + 1].name}`));
      }
    } else {
      text.append(el('strong', '', itemName(item)));
      text.append(el('span', 'loot-detail', this.lootDetail(inv, item)));
    }
    row.prepend(iconCanvas(item, 52), text);
    row.draggable = item.kind === 'weapon' || item.kind === 'throwable';
    row.addEventListener('dragstart', e => {
      e.dataTransfer.setData('text/plain', String(index));
      e.dataTransfer.effectAllowed = 'move';
    });
    row.addEventListener('mouseenter', () => {
      this.lootFocus = index;
      this.highlightLoot();
    });
    return row;
  }

  lootDetail(inv, item) {
    if (item.kind === 'ammo') {
      const uses = inv.weapons.some(w => w && WEAPONS[w.weaponId].ammo === item.ammoType);
      return `${inv.ammo[item.ammoType]} / ${AMMO_TYPES[item.ammoType].max} carried${uses ? '' : ', none of your guns use it'}`;
    }
    if (item.kind === 'consumable') {
      const info = CONSUMABLES[item.id];
      return `${inv.consumables[item.id]} / ${info.stackMax} carried, +${info.amount} ${info.stat}`;
    }
    if (item.kind === 'revive') return inv.selfRevives > 0 ? 'You already carry one' : SELF_REVIVE.role;
    const t = inv.throwable;
    return t ? `Carrying ${itemName(t)}` : 'Your throwable slot is empty';
  }

  // Key stats with green and red arrows against the gun in your current slot.
  compareStats(current, item) {
    const s = getWeaponStats(item.weaponId, item.tier);
    const c = current ? getWeaponStats(current.weaponId, current.tier) : null;
    const rows = [
      ['DMG', st => st.damage * st.pellets * (st.burst || 1), st => (st.pellets > 1 ? `${st.damage}x${st.pellets}` : st.burst ? `${st.damage}x${st.burst}` : st.damage)],
      ['RATE', st => st.fireRate, st => `${st.fireRate}/s`],
      ['RANGE', st => st.range, st => `${Math.round(st.range / 10)}m`],
      ['MAG', st => st.mag, st => st.mag],
    ];
    const wrap = el('div', 'loot-stats');
    for (const [name, value, text] of rows) {
      const cell = el('span', 'loot-stat');
      cell.append(el('em', '', name), document.createTextNode(String(text(s))));
      if (c && Math.abs(value(s) - value(c)) > 0.001) cell.append(el('i', value(s) > value(c) ? 'arrow up' : 'arrow down'));
      else if (!c) cell.append(el('i', 'arrow up'));
      wrap.append(cell);
    }
    return wrap;
  }

  renderLootSlots(inv) {
    const slots = document.getElementById('loot-slots');
    slots.replaceChildren();
    const make = (key, item, onDrop) => {
      const slot = el('div', 'loot-slot');
      if (item && item.tier !== undefined) slot.style.setProperty('--rarity', RARITIES[item.tier].color);
      if (item && item === inv.current()) slot.classList.add('active');
      if (item && item.tier === MYTHIC) slot.classList.add('mythic');
      slot.append(el('span', 'slot-number', key));
      if (item) slot.append(iconCanvas(item, 44), el('span', 'loot-slot-name', itemName(item)));
      else slot.append(el('span', 'empty-text', 'Empty'));
      slot.addEventListener('dragover', e => {
        e.preventDefault();
        slot.classList.add('drop-target');
      });
      slot.addEventListener('dragleave', () => slot.classList.remove('drop-target'));
      slot.addEventListener('drop', e => {
        e.preventDefault();
        onDrop(Number(e.dataTransfer.getData('text/plain')));
      });
      slots.append(slot);
    };
    inv.weapons.forEach((item, i) => make(String(i + 1), item, index => {
      const dragged = this.lootBox.items[index];
      if (dragged && dragged.kind === 'weapon') this.lootTake(index, i);
    }));
    make('G', inv.throwable, index => {
      const dragged = this.lootBox.items[index];
      if (dragged && dragged.kind === 'throwable') this.lootTake(index);
    });
  }

  renderInventory(mergedSlot = -1) {
    const player = this.game.player;
    const inv = player.inventory;
    const list = document.getElementById('inv-weapons');
    list.replaceChildren();
    inv.weapons.forEach((item, i) => list.append(this.weaponCard(inv, item, i, i === mergedSlot)));

    const gear = document.getElementById('inv-gear');
    gear.replaceChildren();
    const melee = MELEE[inv.melee.meleeId];
    const meleeRow = this.supplyRow(inv.melee, melee.name, inv.held() === inv.melee ? 'In hand' : 'Q',
      `${MELEE_STATS.damage} damage swing, breaks crates and trees`);
    if (inv.held() !== inv.melee) meleeRow.querySelector('.supply-actions').append(this.actionButton('Equip', 'equip', { slot: MELEE_SLOT }));
    gear.append(meleeRow);
    const t = inv.throwable;
    if (t) {
      const info = THROWABLES[t.throwId];
      const row = this.supplyRow(t, `${RARITIES[t.tier].name} ${info.name}`, `${t.amount} / ${inv.throwMax(t.throwId)}`, 'Hold G to aim, release to throw');
      row.style.setProperty('--rarity', RARITIES[t.tier].color);
      row.classList.add('rarity-row');
      row.querySelector('.supply-actions').append(this.actionButton('Drop', 'drop-throwable', {}));
      gear.append(row);
    } else {
      const row = this.supplyRow({ kind: 'throwable', throwId: 'frag', tier: 0 }, 'No throwable', '-', 'Frag and smoke grenades go here');
      row.classList.add('empty');
      gear.append(row);
    }

    const heals = document.getElementById('inv-heals');
    heals.replaceChildren();
    for (const id of CONSUMABLE_ORDER) {
      const info = CONSUMABLES[id];
      const count = inv.consumables[id];
      const row = this.supplyRow({ kind: 'consumable', id }, info.name, `${count} / ${info.stackMax}`,
        `+${info.amount} ${info.stat} (up to ${info.cap}), ${info.useTime}s`);
      if (count > 0) {
        row.querySelector('.supply-actions').append(
          this.actionButton('Use', 'use', { id }),
          this.actionButton('Drop', 'drop-heal', { id }),
        );
      } else {
        row.classList.add('empty');
      }
      heals.append(row);
    }
    if (inv.selfRevives > 0) {
      const row = this.supplyRow(createSelfReviveItem(), SELF_REVIVE.name, '1 / 1', `Knocked down: hold E after ${SELF_REVIVE.delay}s to get back up`);
      row.style.setProperty('--rarity', RARITIES[SELF_REVIVE.tier].color);
      row.classList.add('rarity-row');
      heals.append(row);
    }

    const ammo = document.getElementById('inv-ammo');
    ammo.replaceChildren();
    const pool = ammoPool();
    for (const [type, info] of Object.entries(AMMO_TYPES)) {
      const count = inv.ammo[type];
      if (!count && !pool.includes(type)) continue;
      const users = weaponPool().map(id => WEAPONS[id]).filter(w => w.ammo === type).map(w => w.name).join(', ');
      const row = this.supplyRow({ kind: 'ammo', ammoType: type }, info.name, `${count}`, `For ${users}`);
      if (count > 0) row.querySelector('.supply-actions').append(this.actionButton('Drop', 'drop-ammo', { type }));
      else row.classList.add('empty');
      ammo.append(row);
    }
  }

  weaponCard(inv, item, index, justMerged) {
    const card = el('div', 'weapon-card');
    card.dataset.slot = index;
    const slot = el('span', 'slot-number', String(index + 1));
    if (!item) {
      card.classList.add('empty');
      card.append(slot, el('span', 'empty-text', 'Empty slot'));
      return card;
    }
    const rarity = RARITIES[item.tier];
    const stats = getWeaponStats(item.weaponId, item.tier);
    card.style.setProperty('--rarity', rarity.color);
    if (index === inv.active) card.classList.add('active');
    if (item.tier === MYTHIC) card.classList.add('mythic');
    if (justMerged) card.classList.add('merge-in');

    const head = el('div', 'weapon-head');
    const title = el('div', 'weapon-title');
    title.append(el('span', 'weapon-rarity', rarity.name), el('span', 'weapon-name', stats.name));
    const spareName = hasOwnCharges(item) ? 'charges left, no refills' : AMMO_TYPES[stats.ammo].name;
    const ammoInfo = el('span', 'weapon-ammo', `${item.ammoInMag} / ${stats.mag} loaded, ${inv.spareAmmo(item)} ${spareName}`);
    title.append(ammoInfo);
    head.append(slot, iconCanvas(item, 64), title);

    const bars = el('div', 'stat-bars');
    for (const bar of STAT_BARS) {
      const row = el('div', 'stat-bar');
      const track = el('span', 'bar-track');
      const fill = el('span', 'bar-fill');
      fill.style.width = `${clamp(bar.value(stats) / bar.max, 0.04, 1) * 100}%`;
      track.append(fill);
      row.append(el('span', 'bar-label', bar.label), track, el('span', 'bar-value', String(bar.text(stats))));
      bars.append(row);
    }

    const actions = el('div', 'weapon-actions');
    if (index !== inv.active) actions.append(this.actionButton('Equip', 'equip', { slot: index }));
    const partner = inv.mergePartner(index);
    if (partner >= 0 && partner > index) {
      const next = RARITIES[item.tier + 1];
      const merge = this.actionButton(`Merge to ${next.name}`, 'merge', { slot: index });
      merge.classList.add('merge-button');
      merge.style.setProperty('--next', next.color);
      actions.append(merge);
    }
    actions.append(this.actionButton('Drop', 'drop-weapon', { slot: index }));
    card.append(head, bars, actions);
    return card;
  }

  supplyRow(item, name, count, detail) {
    const row = el('div', 'supply-row');
    const text = el('div', 'supply-text');
    text.append(el('strong', '', name), el('span', '', detail));
    row.append(iconCanvas(item, 40), text, el('span', 'supply-count', count), el('div', 'supply-actions'));
    return row;
  }

  actionButton(label, action, data) {
    const button = el('button', 'btn btn-tiny', label);
    button.dataset.action = action;
    for (const [key, value] of Object.entries(data)) button.dataset[key] = value;
    return button;
  }

  onInventoryAction(button) {
    const game = this.game;
    const slot = Number(button.dataset.slot);
    const action = button.dataset.action;
    switch (action) {
      case 'merge':
        this.playMerge(slot);
        return;
      case 'use':
        // Online the server decides; the menu closes either way and a toast says if it didn't help.
        if (game.playerCommand({ op: 'use', id: button.dataset.id }) || game.net) this.closeInventory();
        return;
      case 'equip':
      case 'drop-weapon':
      case 'drop-heal':
      case 'drop-throwable':
      case 'drop-ammo':
        game.playerCommand({ op: action, slot, id: button.dataset.id, type: button.dataset.type });
        break;
      default:
        return;
    }
    this.renderInventory();
  }

  // Both cards glow and squeeze together, then the upgraded weapon pops in.
  playMerge(slot) {
    const inv = this.game.player.inventory;
    const partner = inv.mergePartner(slot);
    if (partner < 0 || this.merging) return;
    this.merging = true;
    const cards = document.querySelectorAll('.weapon-card');
    cards[slot].classList.add('merge-out');
    cards[partner].classList.add('merge-out');
    Sound.play('merge');
    setTimeout(() => {
      this.merging = false;
      const merged = this.game.playerCommand({ op: 'merge', slot });
      // Online the merged weapon arrives with the next update, which redraws the inventory.
      if (!merged || this.game.net) return;
      if (this.current === 'inventory') this.renderInventory(Math.min(slot, partner));
    }, 520);
  }

  // ---- Results ----

  // Your character above the results: hopping and laughing after a win, glum after a loss.
  drawEndCharacter(now) {
    if (this.current !== 'end') {
      this.endRunning = false;
      return;
    }
    requestAnimationFrame(t => this.drawEndCharacter(t));
    const canvas = document.getElementById('end-character');
    const dpr = canvasDpr();
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const skin = this.game.currentSkin();
    if (!this.endCharacter) this.endCharacter = new Character('You', 0, 0, skin.color, false);
    const ch = this.endCharacter;
    const won = this.endMood === 'victory';
    const t = now / 1000;
    ch.color = skin.color;
    ch.pattern = skin.pattern || null;
    ch.character = Progress.character();
    ch.cosmetics = this.game.playerCosmetics();
    ch.inventory.melee = ch.inventory.melee.meleeId === (Progress.equipped('melee') || 'hatchet') ? ch.inventory.melee : createMeleeItem(Progress.equipped('melee') || 'hatchet');
    ch.mood = this.endMood;
    ch.aim = Math.PI / 2 + Math.sin(t * (won ? 5 : 0.8)) * (won ? 0.22 : 0.1);
    // Each landing of the victory hop squashes a little.
    const hop = won ? Math.abs(Math.sin(t * 5)) : 0;
    ch.squash = won && hop < 0.2 ? 1 : 0;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const k = h / 104;
    ctx.translate(w / 2, h * 0.56);
    ctx.scale(k, k);
    ch.y = -hop * 9;
    ch.draw(ctx, t);
  }


  showEnd(result, newBest) {
    // In Duos and Squads the placement is your team's.
    const team = result.mode && result.mode !== 'Solo';
    this.endMood = result.won ? 'victory' : 'low';
    document.getElementById('end-title').textContent = result.won ? (team ? 'Your Team Wins!' : 'Last One Standing!') : 'Zoned Out';
    document.getElementById('end-title').classList.toggle('won', result.won);
    document.getElementById('end-sub').textContent = result.won
      ? (team ? `Your ${result.mode === 'Duos' ? 'duo' : 'squad'} outlasted every other team on ${result.map}.` : `You outlasted everyone on ${result.map}.`)
      : result.killer ? `Eliminated by ${result.killer} on ${result.map}.` : `The storm caught you on ${result.map}.`;
    const unlocks = document.getElementById('end-unlocks');
    unlocks.textContent = result.unlocked.length ? `Unlocked skin: ${result.unlocked.join(', ')}` : '';
    unlocks.hidden = !result.unlocked.length;
    document.getElementById('end-place').textContent = `#${result.placement}`;
    document.getElementById('end-total').textContent = `of ${result.total}`;
    const stats = document.getElementById('end-stats');
    stats.replaceChildren();
    const rows = [
      ['Kills', result.kills, newBest.kills],
      ['Damage dealt', result.damage, newBest.damage],
      ['Time survived', formatTime(result.survived), newBest.survived],
      ['Placement', `#${result.placement}`, newBest.placement],
    ];
    for (const [label, value, isBest] of rows) {
      const box = el('div', 'end-stat');
      box.append(el('span', 'end-stat-label', label), el('strong', '', String(value)));
      if (isBest) box.append(el('span', 'best-badge', 'New best'));
      stats.append(box);
    }
    this.show('end');
    if (result.progress) this.animateXp(result.progress);
    if (!this.endRunning) {
      this.endRunning = true;
      requestAnimationFrame(t => this.drawEndCharacter(t));
    }
  }

  // ---- Results: XP breakdown, then the bar fills, with a popup for every level gained ----

  animateXp(prog) {
    const token = (this.xpToken = (this.xpToken || 0) + 1);
    const rowsNode = document.getElementById('xp-rows');
    rowsNode.replaceChildren();
    const rows = [...prog.rows, { label: 'Total XP', xp: prog.rows.reduce((a, r) => a + r.xp, 0), total: true }];
    const nodes = rows.map(r => {
      const row = el('div', `xp-row${r.total ? ' total' : ''}`);
      const value = el('strong', '', '+0');
      row.append(el('span', '', r.label), value);
      rowsNode.append(row);
      return { row, value, xp: r.xp };
    });
    const coins = document.getElementById('xp-coins');
    coins.replaceChildren();
    const challenges = document.getElementById('xp-challenges');
    challenges.textContent = prog.completed.length ? `Challenges completed: ${prog.completed.map(c => c.def.text).join(', ')}` : '';
    const start = prog.start || prog.end;
    let level = start.level;
    let xp = start.xp;
    this.setXpBar(level, xp, false);
    // Total XP gained, counted across level boundaries.
    let gained = prog.end.xp - start.xp;
    for (let l = start.level; l < prog.end.level; l++) gained += xpToNext(l);
    gained = Math.max(0, gained);
    const levelUps = new Map(prog.levelUps.map(u => [u.level, u]));
    const delay = 260;
    nodes.forEach((n, i) => setTimeout(() => {
      if (token !== this.xpToken) return;
      n.row.classList.add('show');
      this.countUp(n.value, n.xp, 450, '+');
      Sound.play('xpTick');
    }, 300 + i * delay));
    const barStart = 300 + nodes.length * delay + 300;
    setTimeout(() => {
      if (token !== this.xpToken) return;
      const duration = clamp(gained * 1.2, 600, 2600);
      const t0 = performance.now();
      let shown = 0;
      const step = now => {
        if (token !== this.xpToken) return;
        const k = Math.min(1, (now - t0) / duration);
        const target = Math.round(gained * (1 - (1 - k) ** 2));
        let add = target - shown;
        shown = target;
        while (add > 0) {
          const room = xpToNext(level) - xp;
          if (add >= room) {
            add -= room;
            level++;
            xp = 0;
            this.queueLevelUp(levelUps.get(level) || { level, coins: COIN_RULES.levelUp, rewards: [] });
          } else {
            xp += add;
            add = 0;
          }
        }
        this.setXpBar(level, xp, true);
        if (k < 1) {
          requestAnimationFrame(step);
          return;
        }
        coins.replaceChildren(document.createTextNode('+'), coinText(prog.coins + prog.challengeCoins),
          document.createTextNode(` coins earned (you have ${Progress.profile.coins.toLocaleString()})`));
        Sound.play('coin');
      };
      requestAnimationFrame(step);
    }, barStart);
  }

  setXpBar(level, xp, animate) {
    const badge = document.getElementById('xp-level');
    if (animate && badge.textContent !== String(level)) {
      badge.classList.remove('pop');
      void badge.offsetWidth;
      badge.classList.add('pop');
    }
    badge.textContent = level;
    document.getElementById('xp-fill').style.width = `${(xp / xpToNext(level)) * 100}%`;
    document.getElementById('xp-text').textContent = `${Math.round(xp)} / ${xpToNext(level)} XP`;
  }

  countUp(node, value, ms, prefix = '') {
    const t0 = performance.now();
    const tick = now => {
      const k = Math.min(1, (now - t0) / ms);
      node.textContent = `${prefix}${Math.round(value * k).toLocaleString()}`;
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  queueLevelUp(up) {
    this.levelQueue.push(up);
    if (document.getElementById('levelup-modal').hidden) this.showNextLevelUp();
  }

  showNextLevelUp() {
    const up = this.levelQueue.shift();
    const modal = document.getElementById('levelup-modal');
    if (!up) {
      modal.hidden = true;
      return;
    }
    document.getElementById('levelup-number').textContent = up.level;
    const rewards = document.getElementById('levelup-rewards');
    rewards.replaceChildren();
    const coinCard = (amount, sub) => {
      const card = el('div', 'cosmetic-card');
      const pile = el('div', 'coin-pile');
      pile.append(el('span', 'coin'));
      card.append(pile, el('span', 'cosmetic-name', `+${amount} coins`), el('span', 'cosmetic-sub', sub));
      return card;
    };
    // A level that unlocks a character to buy says so, with the character front and centre.
    const unlocks = (up.characters || []).filter(id => CHARACTERS[id] && !Progress.ownsCharacter(id));
    const card = modal.querySelector('.levelup-card');
    card.classList.toggle('char-unlock', unlocks.length > 0);
    const note = document.getElementById('levelup-unlock');
    note.replaceChildren();
    note.hidden = !unlocks.length;
    for (const id of unlocks) {
      const info = CHARACTERS[id];
      const row = el('div', 'levelup-char');
      row.style.setProperty('--accent', info.color);
      const text = el('div', 'levelup-char-text');
      text.append(el('strong', '', `New character: ${info.name}`), el('span', '', info.strength));
      const price = el('span', 'levelup-char-price');
      price.append('Now in the Shop for ', coinText(info.price));
      text.append(price);
      row.append(characterCanvas(id, 72, this.game.currentSkin().color), text);
      note.append(row);
    }
    rewards.append(coinCard(up.coins, 'Level reward'));
    for (const r of up.rewards || []) {
      if (r.item) {
        const card = this.cosmeticCard(COSMETIC_BY_ID[r.item]);
        card.append(el('span', 'cosmetic-badge', `Tier ${r.tier}`));
        rewards.append(card);
      } else if (r.coins) {
        rewards.append(coinCard(r.coins, `Tier ${r.tier}`));
      }
    }
    modal.hidden = false;
    Sound.play('levelUp');
  }

  closeLevelUp(all = false) {
    if (all) {
      this.levelQueue = [];
      this.xpToken = (this.xpToken || 0) + 1;
    }
    this.showNextLevelUp();
  }
}
