// Offline progression saved in localStorage: XP and levels, coins, the shop, owned and equipped
// cosmetics, daily and weekly challenges, the 30 tier reward track and lifetime stats.

const STORAGE_PROFILE = 'zoneOut.profile';
const PASS_TIERS = 30;

// Skins that are bought or earned (rather than unlocked by stats) join the cosmetics catalogue.
for (const skin of SKINS) {
  if (skin.owned) COSMETICS.push({ id: skin.id, type: 'skin', name: skin.name, rarity: skin.rarity || 1, price: skin.price || 0 });
}
for (const c of COSMETICS) COSMETIC_BY_ID[c.id] = c;

const XP_RULES = {
  perRank: 8, win: 150, kill: 60, damagePer10: 3, survivePer10s: 5,
  chest: { basic: 10, rare: 20, epic: 40, supply: 40, ultimate: 80 },
};
const COIN_RULES = { match: 15, kill: 10, top10: 15, top3: 30, win: 75, levelUp: 100 };
const CHALLENGE_REWARDS = { daily: { xp: 400, coins: 150 }, weekly: { xp: 1500, coins: 400 } };

function xpToNext(level) {
  return 400 + 75 * (level - 1);
}

// One reward on every tier, unlocked by reaching that level.
const PASS_REWARDS = [
  { tier: 1, coins: 100 }, { tier: 2, item: 'gg' }, { tier: 3, coins: 150 }, { tier: 4, item: 'santa' },
  { tier: 5, coins: 150 }, { tier: 6, item: 'lime' }, { tier: 7, coins: 200 }, { tier: 8, item: 'giftSack' },
  { tier: 9, coins: 200 }, { tier: 10, item: 'ember' }, { tier: 11, coins: 200 }, { tier: 12, item: 'candy' },
  { tier: 13, coins: 250 }, { tier: 14, coins: 250 }, { tier: 15, coins: 300 }, { tier: 16, item: 'lollipop' },
  { tier: 17, coins: 300 }, { tier: 18, item: 'galaxy' }, { tier: 19, coins: 300 }, { tier: 20, item: 'flame' },
  { tier: 21, coins: 350 }, { tier: 22, item: 'confetti' }, { tier: 23, coins: 350 }, { tier: 24, coins: 400 },
  { tier: 25, item: 'wings' }, { tier: 26, coins: 400 }, { tier: 27, coins: 450 }, { tier: 28, item: 'guitar' },
  { tier: 29, coins: 500 }, { tier: 30, item: 'crown' },
];

// Every challenge works in the normal battle royale. `test` filters the event; `unique` counts
// distinct values instead of events.
const SHOTGUNS = ['shotgun', 'doubleBarrel'];
const CHALLENGE_POOL = {
  daily: [
    { id: 'd_shotgun', text: 'Get 5 kills with a shotgun', target: 5, event: 'kill', test: d => SHOTGUNS.includes(d.weaponId) },
    { id: 'd_kills', text: 'Eliminate 6 players', target: 6, event: 'kill' },
    { id: 'd_chests', text: 'Open 8 chests', target: 8, event: 'chest' },
    { id: 'd_rare', text: 'Open 3 Rare chests', target: 3, event: 'chest', test: d => d.tier === 'rare' },
    { id: 'd_damage', text: 'Deal 1,500 damage', target: 1500, event: 'damage' },
    { id: 'd_top10', text: 'Finish in the top 10 twice', target: 2, event: 'match', test: d => d.placement <= 10 },
    { id: 'd_play', text: 'Play 3 matches', target: 3, event: 'match' },
    { id: 'd_melee', text: 'Get an elimination with a melee weapon', target: 1, event: 'kill', test: d => d.weaponId === 'melee' },
    { id: 'd_heal', text: 'Use 8 heals or shields', target: 8, event: 'heal' },
    { id: 'd_supply', text: 'Open a Supply Drop', target: 1, event: 'chest', test: d => d.tier === 'supply' },
    { id: 'd_auto', text: 'Get 3 kills with an SMG or Assault Rifle', target: 3, event: 'kill', test: d => d.weaponId === 'smg' || d.weaponId === 'rifle' },
    { id: 'd_survive', text: 'Survive 15 minutes in total', target: 900, event: 'survive' },
  ],
  weekly: [
    { id: 'w_epic', text: 'Open 3 Epic chests', target: 3, event: 'chest', test: d => d.tier === 'epic' },
    { id: 'w_mythic', text: 'Pick up a Mythic weapon', target: 1, event: 'mythic' },
    { id: 'w_win', text: 'Win a match', target: 1, event: 'match', test: d => d.won },
    { id: 'w_kills', text: 'Eliminate 30 players', target: 30, event: 'kill' },
    { id: 'w_top5', text: 'Finish in the top 5 in 4 matches', target: 4, event: 'match', test: d => d.placement <= 5 },
    { id: 'w_maps', text: 'Play on 4 different maps', target: 4, event: 'match', unique: d => d.themeId },
    { id: 'w_range', text: 'Get 5 kills with a Sniper, Bow or Crossbow', target: 5, event: 'kill', test: d => ['sniper', 'bow', 'crossbow'].includes(d.weaponId) },
    { id: 'w_damage', text: 'Deal 8,000 damage', target: 8000, event: 'damage' },
    { id: 'w_ultimate', text: 'Open an Ultimate Supply Drop', target: 1, event: 'chest', test: d => d.tier === 'ultimate' },
  ],
};
const CHALLENGE_BY_ID = Object.fromEntries([...CHALLENGE_POOL.daily, ...CHALLENGE_POOL.weekly].map(c => [c.id, c]));

const SHOP_ALWAYS = ['beanie', 'laugh', 'leaf'];
const SHOP_DAILY_COUNT = 4;

function defaultProfile() {
  return {
    version: 1,
    xp: 0,
    level: 1,
    coins: 0,
    owned: COSMETICS.filter(c => c.starter).map(c => c.id),
    equipped: { hat: null, backpack: null, glider: null, melee: null, emote: 'wave' },
    // Playable characters owned (the free ones always) and the one picked in the lobby.
    characters: CHARACTER_ORDER.filter(id => !CHARACTERS[id].price),
    character: DEFAULT_CHARACTER,
    passClaimed: [],
    stats: { killsByWeapon: {}, damage: 0, timePlayed: 0, chests: 0, top10: 0, coinsEarned: 0, challengesDone: 0 },
    challenges: { daily: null, weekly: null },
  };
}

// Local calendar dates, so challenges and the shop refresh at the player's midnight.
function dayKey(date = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

function weekKey(date = new Date()) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));
  return dayKey(monday);
}

function hashString(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function msUntilMidnight() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next - now;
}

function msUntilMonday() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (7 - ((now.getDay() + 6) % 7)));
  return next - now;
}

function formatCountdown(ms) {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  return `${h}h ${m}m`;
}

// Kill feed sources are weapon names; challenges want weapon ids.
function weaponIdFromSource(source) {
  if (Object.values(MELEE).some(m => m.name === source)) return 'melee';
  const id = Object.keys(WEAPONS).find(k => WEAPONS[k].name === source);
  return id || source;
}

const Progress = {
  profile: null,

  load() {
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_PROFILE) || 'null');
    } catch (err) {
      saved = null;
    }
    const base = defaultProfile();
    this.profile = saved ? {
      ...base, ...saved,
      equipped: { ...base.equipped, ...(saved.equipped || {}) },
      stats: { ...base.stats, ...(saved.stats || {}), killsByWeapon: { ...(saved.stats && saved.stats.killsByWeapon) } },
      challenges: { ...base.challenges, ...(saved.challenges || {}) },
    } : base;
    for (const id of base.owned) if (!this.profile.owned.includes(id)) this.profile.owned.push(id);
    if (!Array.isArray(this.profile.characters)) this.profile.characters = [];
    this.profile.characters = this.profile.characters.filter(id => CHARACTERS[id]);
    for (const id of base.characters) if (!this.profile.characters.includes(id)) this.profile.characters.push(id);
    if (!this.ownsCharacter(this.profile.character)) this.profile.character = DEFAULT_CHARACTER;
    this.refreshChallenges();
    this.grantPassRewards();
    this.save();
  },

  save() {
    saveJson(STORAGE_PROFILE, this.profile);
  },

  reset() {
    try {
      localStorage.removeItem(STORAGE_PROFILE);
    } catch (err) {
      // Storage may be blocked; the in-memory profile is still reset below.
    }
    this.profile = null;
    this.load();
  },

  // ---- Characters ----

  ownsCharacter(id) {
    return !!CHARACTERS[id] && (!CHARACTERS[id].price || this.profile.characters.includes(id));
  },

  character() {
    const id = this.profile.character;
    return this.ownsCharacter(id) ? id : DEFAULT_CHARACTER;
  },

  pickCharacter(id) {
    if (!this.ownsCharacter(id)) return false;
    this.profile.character = id;
    this.save();
    return true;
  },

  // The level a character needs before it can be bought (1 = any level).
  characterLevel(id) {
    return (CHARACTERS[id] && CHARACTERS[id].level) || 1;
  },

  levelReached(id) {
    return this.profile.level >= this.characterLevel(id);
  },

  // Not owned yet, level reached and enough coins: highlighted as ready to buy.
  canBuyCharacter(id) {
    const info = CHARACTERS[id];
    return !!info && !!info.price && !this.ownsCharacter(id) && this.levelReached(id) && this.profile.coins >= info.price;
  },

  // Characters that become buyable exactly at this level.
  charactersAtLevel(level) {
    return CHARACTER_ORDER.filter(id => CHARACTERS[id].price && this.characterLevel(id) === level);
  },

  buyCharacter(id) {
    const info = CHARACTERS[id];
    if (!info || !info.price) return { ok: false, reason: 'Not for sale' };
    if (this.ownsCharacter(id)) return { ok: false, reason: 'You already have that character' };
    if (!this.levelReached(id)) return { ok: false, reason: `Reach level ${this.characterLevel(id)} to unlock ${info.name} (you are level ${this.profile.level})` };
    if (this.profile.coins < info.price) return { ok: false, reason: `You need ${info.price - this.profile.coins} more coins` };
    this.profile.coins -= info.price;
    this.profile.characters.push(id);
    this.save();
    return { ok: true };
  },

  // ---- Cosmetics ----

  owns(id) {
    return this.profile.owned.includes(id);
  },

  equipped(type) {
    const id = this.profile.equipped[type];
    return id && this.owns(id) ? id : null;
  },

  equip(type, id) {
    if (id && !this.owns(id)) return false;
    this.profile.equipped[type] = id;
    this.save();
    return true;
  },

  grant(id) {
    if (!this.owns(id)) this.profile.owned.push(id);
  },

  buy(id) {
    const item = COSMETIC_BY_ID[id];
    if (!item || !item.price || this.owns(id)) return { ok: false, reason: 'Not for sale' };
    if (!this.shopToday().all.includes(id)) return { ok: false, reason: 'Not in the shop today' };
    if (this.profile.coins < item.price) return { ok: false, reason: `You need ${item.price - this.profile.coins} more coins` };
    this.profile.coins -= item.price;
    this.grant(id);
    this.save();
    return { ok: true };
  },

  // Today's rotation is picked from the date, so it is the same all day and changes at midnight.
  shopToday() {
    const pool = COSMETICS.filter(c => c.price > 0 && !SHOP_ALWAYS.includes(c.id));
    const rng = makeRng(hashString(`shop-${dayKey()}`));
    const daily = rng.shuffle([...pool]).slice(0, SHOP_DAILY_COUNT).map(c => c.id);
    return { daily, always: SHOP_ALWAYS, all: [...daily, ...SHOP_ALWAYS], refreshIn: msUntilMidnight() };
  },

  // ---- XP, levels and coins ----

  addCoins(amount) {
    this.profile.coins += amount;
    this.profile.stats.coinsEarned += amount;
  },

  // Returns every level reached, each with the coins and track reward it gave.
  addXp(amount) {
    const p = this.profile;
    const ups = [];
    p.xp += Math.max(0, Math.round(amount));
    while (p.xp >= xpToNext(p.level)) {
      p.xp -= xpToNext(p.level);
      p.level++;
      this.addCoins(COIN_RULES.levelUp);
      ups.push({ level: p.level, coins: COIN_RULES.levelUp, rewards: this.grantPassRewards(), characters: this.charactersAtLevel(p.level) });
    }
    return ups;
  },

  // Dev panel: jump to a level (the track rewards and coins for each level passed are given, like
  // a real level up) and get back the list of level ups, for the popups.
  devSetLevel(level) {
    const p = this.profile;
    const target = clamp(Math.round(Number(level) || 1), 1, 200);
    const ups = [];
    if (target < p.level) {
      p.level = target;
      p.xp = 0;
    }
    while (p.level < target) {
      p.level++;
      this.addCoins(COIN_RULES.levelUp);
      ups.push({ level: p.level, coins: COIN_RULES.levelUp, rewards: this.grantPassRewards(), characters: this.charactersAtLevel(p.level) });
    }
    p.xp = 0;
    this.save();
    return ups;
  },

  devAddCoins(amount) {
    this.profile.coins = Math.max(0, this.profile.coins + Math.round(Number(amount) || 0));
    this.save();
  },

  // Gives every track reward at or below the current level that has not been given yet.
  grantPassRewards() {
    const p = this.profile;
    const given = [];
    for (const r of PASS_REWARDS) {
      if (r.tier > p.level || p.passClaimed.includes(r.tier)) continue;
      p.passClaimed.push(r.tier);
      if (r.coins) this.addCoins(r.coins);
      if (r.item) this.grant(r.item);
      given.push(r);
    }
    return given;
  },

  // ---- Challenges ----

  rollChallenges(kind, key) {
    const rng = makeRng(hashString(`${kind}-${key}`));
    const picks = rng.shuffle([...CHALLENGE_POOL[kind]]).slice(0, 3);
    return { key, list: picks.map(c => ({ id: c.id, progress: 0, done: false, seen: [] })) };
  },

  refreshChallenges() {
    const c = this.profile.challenges;
    const valid = set => set && Array.isArray(set.list) && set.list.every(e => CHALLENGE_BY_ID[e.id]);
    if (!valid(c.daily) || c.daily.key !== dayKey()) c.daily = this.rollChallenges('daily', dayKey());
    if (!valid(c.weekly) || c.weekly.key !== weekKey()) c.weekly = this.rollChallenges('weekly', weekKey());
  },

  // Feeds one game event to every active challenge. Returns the ones it just completed,
  // after paying out their coins and XP.
  track(event, data = {}, amount = 1) {
    this.refreshChallenges();
    const completed = [];
    for (const kind of ['daily', 'weekly']) {
      for (const entry of this.profile.challenges[kind].list) {
        const def = CHALLENGE_BY_ID[entry.id];
        if (entry.done || def.event !== event || (def.test && !def.test(data))) continue;
        if (def.unique) {
          const value = def.unique(data);
          if (entry.seen.includes(value)) continue;
          entry.seen.push(value);
          entry.progress = entry.seen.length;
        } else {
          entry.progress = Math.min(def.target, entry.progress + amount);
        }
        if (entry.progress >= def.target) {
          entry.done = true;
          const reward = CHALLENGE_REWARDS[kind];
          this.addCoins(reward.coins);
          this.profile.stats.challengesDone++;
          completed.push({ def, kind, reward, levelUps: this.addXp(reward.xp) });
        }
      }
    }
    this.save();
    return completed;
  },

  // ---- End of match ----

  // Works out the XP breakdown and coins for a finished match and saves it all.
  awardMatch(result, match) {
    const p = this.profile;
    const x = XP_RULES;
    const chestXp = Object.entries(match.chests).reduce((sum, [tier, n]) => sum + (x.chest[tier] || 0) * n, 0);
    const chestCount = Object.values(match.chests).reduce((a, b) => a + b, 0);
    const rows = [
      { label: `Placement #${result.placement}`, xp: Math.round((result.total - result.placement + 1) * x.perRank * (result.rankScale || 1)) + (result.won ? x.win : 0) },
      { label: `${result.kills} elimination${result.kills === 1 ? '' : 's'}`, xp: result.kills * x.kill },
      { label: `${result.damage} damage`, xp: Math.floor(result.damage / 10) * x.damagePer10 },
      { label: `Survived ${formatTime(result.survived)}`, xp: Math.floor(result.survived / 10) * x.survivePer10s },
      { label: `${chestCount} chest${chestCount === 1 ? '' : 's'} opened`, xp: chestXp },
    ];
    const matchXp = rows.filter(r => !r.already).reduce((a, r) => a + r.xp, 0);
    let coins = COIN_RULES.match + result.kills * COIN_RULES.kill;
    if (result.won) coins += COIN_RULES.win;
    else if (result.placement <= 3) coins += COIN_RULES.top3;
    else if (result.placement <= 10) coins += COIN_RULES.top10;
    this.addCoins(coins);

    const s = p.stats;
    s.damage += result.damage;
    s.timePlayed += Math.round(result.survived);
    s.chests += chestCount;
    if (result.placement <= 10) s.top10++;
    for (const [weapon, n] of Object.entries(match.killsByWeapon)) s.killsByWeapon[weapon] = (s.killsByWeapon[weapon] || 0) + n;

    const levelUps = this.addXp(matchXp);
    const done = [
      ...this.track('match', { placement: result.placement, won: result.won, themeId: match.themeId }),
      ...this.track('survive', {}, Math.round(result.survived)),
    ];
    for (const d of done) levelUps.push(...d.levelUps);
    const challengeXp = match.challengeXp + done.reduce((a, d) => a + d.reward.xp, 0);
    if (challengeXp) rows.push({ label: 'Challenges', xp: challengeXp, already: true });
    this.save();
    return {
      rows, matchXp, coins, levelUps, completed: done,
      challengeCoins: match.challengeCoins + done.reduce((a, d) => a + d.reward.coins, 0),
      start: match.startProgress, end: { level: p.level, xp: p.xp },
    };
  },

  favoriteWeapon() {
    const entries = Object.entries(this.profile.stats.killsByWeapon);
    if (!entries.length) return null;
    entries.sort((a, b) => b[1] - a[1]);
    return { name: entries[0][0], kills: entries[0][1] };
  },
};
