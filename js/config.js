// Every tuning number lives here: weapons, rarities, items, maps, bots and the storm.

const INK = '#1f1d2b';
const FONT_DISPLAY = '"Lilita One", "Arial Black", "Trebuchet MS", sans-serif';
const FONT_BODY = '"Nunito", "Trebuchet MS", Verdana, sans-serif';

// Dev controls (see dev.js). Opened by the tiny dot in the bottom left corner of the screen, which
// asks for a password. In single player the password is checked against `passwordHash` below. To
// change it, run `node server/devhash.js "your new password"` and paste the hash it prints here.
// Online, the server checks the ZONE_OUT_DEV_PASSWORD environment variable instead.
const DEV = {
  salt: 'zone-out-dev-v1',
  hashRounds: 2000,
  passwordHash: '1e95203c10d13753122977fa3dcd531896f65c356c5979f9b69d656403c9294b',
  speedBoost: 1.8,
};

const CONFIG = {
  worldSize: 8000,
  demoWorldSize: 4000,
  botCount: 30,
  demoBotCount: 14,
  characterRadius: 22,
  moveSpeed: 250,
  acceleration: 12,
  friction: 10,
  healMoveMultiplier: 0.45,
  maxHealth: 100,
  maxShield: 100,
  pickupRange: 80,
  autoPickupRange: 36,
  labelRange: 170,
  weaponSwitchTime: 0.22,
  cameraViewWidth: 1500,
  cameraLead: 0.16,
  sniperZoom: 0.8,
  wallHp: 220,
  barrel: { radius: 150, damage: 70 },
  stormTick: 1,
  // Seconds after landing during which bots ignore anyone who is not close or shooting at them.
  lootGracePeriod: 75,
  // How far from their landing spot bots roam during that first minute.
  homeRadius: 380,
  earlySight: 480,
  // Bots hit each other softer than they hit you, so the lobby thins out over the whole match
  // instead of emptying in the first two minutes. Part of the match pacing (see PACING).
  botVsBotDamage: 0.28,
  // The most a burst of hits can shove someone (px/s of knockback); blasts and gravity are separate.
  maxHitShove: 420,
  // Hits of at least this much damage make both sides hang still for a few frames.
  bigHit: 28,
  // Shooting gives away your position, even from inside a bush.
  revealTime: 1.5,
  // Named locations sit on a jittered grid so they are always spread across the map.
  locationGrid: 4,
  locationCount: 12,
  // Object counts are per 4000 x 4000 area and scale with the map size.
  counts: { floorLoot: 95, outsideChests: 15, crates: 55, barrels: 20, fences: 13, cabins: 3, forests: 4 },
  maxParticles: 1400,
  effectCullMargin: 500,
};

// The opening flight. Everyone rides across the map and jumps out to glide down.
const DROP = {
  flightTime: 26,
  pathOffset: 1600,
  glideTime: 8,
  glideSpeed: 520,
  // Holding Shift dives: you fall this many times faster but steer with only this share of
  // the usual sideways speed. The glider opens by itself below deployAltitude (0..1).
  diveFall: 2.6,
  diveSteer: 0.45,
  deployAltitude: 0.16,
  botSpacing: 1350,
  landingMargin: 350,
};

const SUPPLY_DROP = {
  firstAt: 100,
  interval: [70, 100],
  max: 5,
  // An extra drop lands right after each of these zone phases ends (1 = after the first shrink),
  // so the middle of the match always has something worth fighting over.
  betweenPhases: [1, 2, 3],
  fallTime: 14,
  smokeColors: ['#ff5a5f', '#ff8a7a', '#ffb3a7'],
};

// How often each rarity drops lives in LOOT_TABLE below. Mythic only comes from merging two
// Legendaries (for weapons marked mythic) and from the Ultimate Supply Drop.
const RARITIES = [
  { name: 'Common', color: '#b7bcc6', damage: 1.0, reload: 1.0, mag: 1.0 },
  { name: 'Uncommon', color: '#5fd25b', damage: 1.08, reload: 0.93, mag: 1.12 },
  { name: 'Rare', color: '#3aa0ff', damage: 1.17, reload: 0.86, mag: 1.25 },
  { name: 'Epic', color: '#b65cff', damage: 1.27, reload: 0.79, mag: 1.38 },
  { name: 'Legendary', color: '#ffc531', damage: 1.38, reload: 0.72, mag: 1.5 },
  { name: 'Mythic', color: '#ff3b5c', damage: 1.5, reload: 0.66, mag: 1.62 },
];
const MYTHIC = 5;

// Every drop chance in the game. `tiers` are weights for Common, Uncommon, Rare, Epic, Legendary, Mythic.
const LOOT_TABLE = {
  // Loose loot on the floor and inside broken crates: mostly ammo, heals and low-tier guns.
  floor: {
    tiers: [64, 30, 6, 0, 0, 0],
    kinds: { weapon: 28, ammo: 38, heal: 22, throwable: 12 },
    weaponWithAmmo: 0.5,
  },
  crate: {
    tiers: [55, 35, 10, 0, 0, 0],
    kinds: { weapon: 25, ammo: 40, heal: 25, throwable: 10 },
    weaponWithAmmo: 0.6,
  },
  // Every chest holds one weapon with ammo plus a few extras.
  chests: {
    basic: { name: 'Basic Chest', tiers: [50, 35, 15, 0, 0, 0], extras: [1, 2] },
    rare: { name: 'Rare Chest', tiers: [0, 45, 40, 15, 0, 0], extras: [1, 3] },
    epic: { name: 'Epic Chest', tiers: [0, 0, 35, 45, 20, 0], extras: [2, 3] },
  },
  chestExtras: { heal: 38, ammo: 26, throwable: 20, weapon: 16 },
  supply: { tiers: [0, 0, 0, 55, 45, 0] },
  // Floor loot inside high loot locations: more guns, better rarities, a small Legendary chance.
  highFloor: {
    tiers: [10, 33, 37, 18.5, 1.5, 0],
    kinds: { weapon: 40, ammo: 25, heal: 23, throwable: 12 },
    weaponWithAmmo: 0.8,
  },
  // The occasional Legendary weapon lying in a high loot location.
  legendaryFloor: {
    tiers: [0, 0, 0, 0, 1, 0],
    kinds: { weapon: 1 },
    weaponWithAmmo: 1,
  },
  heals: { bandage: 40, medkit: 12, shieldSmall: 30, shieldBig: 18 },
  // The Self Revive Kit (SELF_REVIVE below): super rare. Chance per Epic chest, per high loot
  // location floor spot, and in every Ultimate Supply Drop.
  selfRevive: { epicChest: 0.3, highFloor: 0.03, ultimate: 1 },
  // Where chest tiers appear. Rare chests replace some building chests, and the most
  // contested locations (closest to the middle of the map) each hold one Epic chest.
  placement: { rareInBuilding: 0.3, epicLocations: 3 },
};

// High loot locations: 2 or 3 walled compounds per map with much better loot, marked in gold on
// every map. Every chance and count for them lives here.
const HIGH_LOOT = {
  count: [2, 3],
  // Half the width of the walled compound, and how far its name counts as "inside".
  halfSize: 560,
  radius: 640,
  // Kept this far from the map edge (on the island, from the shoreline) and from each other.
  edgeMargin: 1150,
  minApart: 2300,
  // Guaranteed chests in each one (on top of upgrading the chests already in its buildings).
  chests: { epic: [2, 3], rare: [3, 4] },
  // Floor loot spots inside the walls, rolled from LOOT_TABLE.highFloor.
  floorSpots: [12, 16],
  // Chance that one Legendary weapon lies somewhere inside (LOOT_TABLE.legendaryFloor).
  legendaryChance: 0.25,
  // How likely each bot personality is to pick a high loot location for its landing, when one
  // is within gliding reach of the flight path.
  landingChance: { rusher: 0.45, looter: 0.22, camper: 0.1 },
  // At most this many bots land in one site, spread out across it, so a hot drop is a fight
  // and not an instant wipe.
  maxBotsPerSite: 3,
  color: '#ffc531',
};

// One list per theme. `kind` picks the look: fort (thick palisade), vault (bank with a gold roof),
// base (military sandbags and crates) or factory (conveyor halls).
const HIGH_LOOT_SITES = {
  forest: [{ name: 'Timberwolf Fort', kind: 'fort' }, { name: 'Ranger HQ', kind: 'base' }, { name: 'Sawmill Vault', kind: 'vault' }],
  desert: [{ name: 'Fort Sundown', kind: 'fort' }, { name: 'Gold Rush Bank', kind: 'vault' }, { name: 'Canyon Outpost', kind: 'base' }],
  village: [{ name: "Santa's Vault", kind: 'vault' }, { name: 'Candy Cane Keep', kind: 'fort' }, { name: 'Present Depot', kind: 'factory' }],
  workshop: [{ name: 'Mega Toy Factory', kind: 'factory' }, { name: 'Nice List Vault', kind: 'vault' }, { name: 'Elf Command', kind: 'base' }],
  island: [{ name: 'Pirate Fortress', kind: 'fort' }, { name: "Smuggler's Bunker", kind: 'base' }, { name: 'Treasure Vault', kind: 'vault' }],
  city: [{ name: 'Federal Bank Vault', kind: 'vault' }, { name: 'Fort Concrete', kind: 'base' }, { name: 'Robot Works', kind: 'factory' }],
  volcano: [{ name: 'Dragon Keep', kind: 'fort' }, { name: 'Magma Vault', kind: 'vault' }, { name: 'Lava Labs Bunker', kind: 'base' }],
  gingerbread: [{ name: 'Candy Castle', kind: 'fort' }, { name: 'Chocolate Vault', kind: 'vault' }, { name: 'Gumball Factory', kind: 'factory' }],
};

// Players and bots drop a single loot box holding everything they carried.
const LOOT_BOX = {
  // The loot panel closes when you walk this far from the box.
  closeRange: 140,
};

// Once or twice a match, once the second zone phase ends, a Mythic weapon drops from the sky.
// Each one counts toward MYTHICS.maxPerMatch, so a Mythic made by merging can cancel the second drop.
const ULTIMATE_DROP = {
  count: [1, 2],
  // The first drop comes this long after zone phase 2 starts (about 3:30 into the match),
  // the second one `gap` seconds later.
  afterPhase: 2,
  delay: [8, 20],
  gap: [60, 80],
  // Seconds of warning between the announcement and the landing.
  warning: 22,
  openTime: 3.5,
  // Bots within botRadius go for it: rushers always, looters when well armed, campers only when close.
  botRadius: 2400,
  camperRadius: 900,
  looterGear: 9,
};

// Match pacing. A match should last 5 to 6 minutes from take-off to the winner: about two
// minutes of looting, a middle with fights and events, and a tense last minute or two.
// Bots spread out, rotate between named locations and only pick fights they are close to,
// so the lobby thins out steadily instead of all at once.
const PACING = {
  // The storm never fully closes before this many seconds, however fast it is going.
  minMatchLength: 345,
  // The Fast Storm modifier is allowed to finish sooner.
  minMatchLengthFastStorm: 250,
  // Early on (match seconds), bots who aren't being shot only start fights at short range.
  calmUntil: 210,
  calmEngage: 300,
  // After that, how far each personality will go out of its way to start a fight.
  // Anyone who shoots them gets a response at any range.
  engage: { rusher: 1100, looter: 520, camper: 900 },
  // Rushers start hunting people down after this many match seconds.
  rusherHuntAfter: 200,
  // During the first minute on the ground, bots inside this range of each other fight anyway.
  landingEngage: 240,
  // A bot losing a fight (health + shield below this) backs off to cover unless the enemy is
  // closer than retreatMinDist, so fights end with someone escaping more often.
  retreatBelow: 55,
  retreatMinDist: 150,
  // Bots without loot nearby walk to another named location inside the safe zone.
  rotate: { minDist: 900, maxDist: 3600, arrive: 260 },
};

// Mid-match events: a hot zone (an Epic chest marked on the map), a bounty on the bot with the
// most kills, or a storm surge. The first comes this many seconds into the match, then one
// every `interval` seconds until three players are left.
const MATCH_EVENTS = {
  firstAt: [80, 105],
  interval: [70, 95],
  hotZone: { duration: 100 },
  bounty: { duration: 120, base: 100, perKill: 25, minKills: 1 },
  surge: { duration: 25, damage: 2, warn: 12 },
};

// The storm speeds up as players are eliminated, down to a floor so it never feels rushed.
const STORM_SCALING = {
  // Speed when only two players are left; it scales smoothly from 1 at a full lobby.
  fastest: 2,
  // Each wait and shrink lasts at least this fraction of its normal length,
  minFraction: 0.5,
  // and never less than these many seconds.
  minWait: 20,
  minShrink: 15,
};

// With this many players left (and not before `notBefore` seconds into the match), bots stop
// waiting around and go looking for the nearest enemy.
const ENDGAME = { players: 5, notBefore: 300 };

// fireRate is shots per second (bursts per second for burst weapons), spread is in radians,
// range and bulletSpeed in pixels. botRange is the distance bots like to fight from.
// flash is the muzzle flash size, kick the recoil in pixels, casing what the gun ejects.
// themes limits a weapon to those maps; every other weapon spawns everywhere.
// mythic weapons can be merged from Legendary into Mythic. ultimate weapons only come from the
// Ultimate Supply Drop, and carry their own `reserve` of ammo that can never be refilled. They are
// always Mythic, so their damage is multiplied by the Mythic rarity (x1.5); their mag is not.
// blast is the radius bots keep clear of (their own blast can hurt them); botValue overrides how
// much bots rate the weapon.
const WEAPONS = {
  pistol: {
    name: 'Pistol', ammo: 'light', damage: 20, fireRate: 5, spread: 0.05, range: 750, mag: 12,
    reload: 1.1, bulletSpeed: 1700, pellets: 1, auto: false, shake: 2, botRange: 420, spawnWeight: 26, minTier: 0,
    flash: 10, kick: 5, casing: 'brass', reloadStyle: 'mag',
    role: 'Accurate and quick to handle. A solid first gun.',
  },
  revolver: {
    name: 'Revolver', mythic: true, ammo: 'heavy', damage: 44, fireRate: 1.7, spread: 0.03, range: 850, mag: 6,
    reload: 2.3, bulletSpeed: 2300, pellets: 1, auto: false, shake: 5, botRange: 430, spawnWeight: 13, minTier: 0,
    flash: 14, kick: 11, casing: null, reloadStyle: 'cylinder',
    role: 'Slow, heavy hitting pistol. Two clean shots break most shields.',
  },
  smg: {
    name: 'SMG', mythic: true, ammo: 'light', damage: 12, fireRate: 12, spread: 0.12, range: 650, mag: 30,
    reload: 1.7, bulletSpeed: 1600, pellets: 1, auto: true, shake: 1.5, botRange: 280, spawnWeight: 20, minTier: 0,
    flash: 10, kick: 3, casing: 'brass', reloadStyle: 'mag',
    role: 'Sprays fast at close range, falls apart at a distance.',
  },
  // Shotguns: pointBlank.full is the distance (px) where pellets still do full damage; past it they
  // fade to pointBlank.min of their damage at max range. knockback is the extra shove per pellet.
  shotgun: {
    name: 'Shotgun', mythic: true, ammo: 'shells', damage: 14, fireRate: 1.35, spread: 0.17, range: 420, mag: 5,
    reload: 2.3, bulletSpeed: 1500, pellets: 8, auto: false, shake: 9, botRange: 150, spawnWeight: 17, minTier: 0,
    pointBlank: { full: 210, min: 0.3 }, knockback: 45,
    flash: 24, kick: 12, casing: 'shell', reloadStyle: 'shells', blastSmoke: true,
    role: 'Eight pellets with a big shove. Wins almost any fight up close, useless far away.',
  },
  doubleBarrel: {
    name: 'Double Barrel', ammo: 'shells', damage: 16, fireRate: 4.5, spread: 0.24, range: 360, mag: 2,
    reload: 2.6, bulletSpeed: 1500, pellets: 9, auto: false, shake: 12, botRange: 130, spawnWeight: 9, minTier: 0,
    pointBlank: { full: 170, min: 0.25 }, knockback: 60,
    flash: 28, kick: 16, casing: null, reloadStyle: 'break', blastSmoke: true,
    role: 'Two huge back-to-back blasts that knock people off their feet, then a long reload. Make them count.',
  },
  rifle: {
    name: 'Assault Rifle', mythic: true, ammo: 'medium', damage: 19, fireRate: 7, spread: 0.06, range: 1000, mag: 30,
    reload: 2.1, bulletSpeed: 2100, pellets: 1, auto: true, shake: 2.5, botRange: 480, spawnWeight: 16, minTier: 0,
    flash: 12, kick: 4, casing: 'brass', reloadStyle: 'mag',
    role: 'Automatic all-rounder that works at almost any range.',
  },
  burstRifle: {
    name: 'Burst Rifle', mythic: true, ammo: 'medium', damage: 21, fireRate: 2.1, spread: 0.04, range: 1000, mag: 24,
    reload: 2.2, bulletSpeed: 2200, pellets: 1, auto: false, shake: 2.5, botRange: 520, spawnWeight: 12, minTier: 0,
    burst: 3, burstDelay: 0.075, flash: 11, kick: 4, casing: 'brass', reloadStyle: 'mag',
    role: 'Fires three-round bursts. Rewards steady aim at mid range.',
  },
  minigun: {
    name: 'Minigun', ammo: 'light', damage: 9, fireRate: 16, spread: 0.15, range: 700, mag: 90,
    reload: 4.5, bulletSpeed: 1800, pellets: 1, auto: true, shake: 1.5, botRange: 320, spawnWeight: 5, minTier: 2,
    spinUp: 0.9, firingMoveMultiplier: 0.5, flash: 13, kick: 2, casing: 'brass', reloadStyle: 'mag',
    role: 'Spins up before it fires, then shreds. Slows you right down while firing.',
  },
  sniper: {
    name: 'Sniper', mythic: true, ammo: 'heavy', damage: 90, fireRate: 0.75, spread: 0.006, range: 1800, mag: 4,
    reload: 2.8, bulletSpeed: 3400, pellets: 1, auto: false, shake: 8, botRange: 850, spawnWeight: 7, minTier: 2,
    flash: 16, kick: 12, casing: 'brass', reloadStyle: 'mag',
    role: 'Huge damage at long range. Zooms your view out while held.',
  },
  bow: {
    name: 'Bow', mythic: true, ammo: 'arrows', damage: 80, fireRate: 1.8, spread: 0.01, range: 1150, mag: 1,
    reload: 0.45, bulletSpeed: 1500, pellets: 1, auto: false, shake: 1, botRange: 560, spawnWeight: 10, minTier: 0,
    projectile: 'arrow', drawTime: 0.85, flash: 0, kick: 0, casing: null, reloadStyle: 'nock',
    role: 'Hold to draw, release to fire. A full draw hits hard and flies far; arrows drop short when rushed.',
  },
  crossbow: {
    name: 'Crossbow', ammo: 'arrows', damage: 64, fireRate: 1, spread: 0.008, range: 1200, mag: 1,
    reload: 1.6, bulletSpeed: 2700, pellets: 1, auto: false, shake: 2, botRange: 600, spawnWeight: 9, minTier: 0,
    projectile: 'bolt', silent: true, flash: 0, kick: 6, casing: null, reloadStyle: 'crank',
    role: 'Silent and fast. Does not reveal you in bushes or show up as a shot on anyone\'s minimap.',
  },
  rocket: {
    name: 'Rocket Launcher', ammo: 'rockets', damage: 115, fireRate: 0.5, spread: 0.02, range: 1300, mag: 1,
    reload: 3.2, bulletSpeed: 700, pellets: 1, auto: false, shake: 10, botRange: 600, spawnWeight: 3, minTier: 3,
    projectile: 'rocket', explosive: true, splash: 175, objectDamage: 4, flash: 22, kick: 14, casing: null, reloadStyle: 'load',
    role: 'Epic and Legendary only. A slow rocket with a big blast that flattens cover. Ammo is very rare.',
  },
  giftLauncher: {
    name: 'Gift Launcher', ammo: 'gifts', damage: 75, fireRate: 0.9, spread: 0.03, range: 800, mag: 3,
    reload: 2.6, bulletSpeed: 760, pellets: 1, auto: false, shake: 7, botRange: 420, spawnWeight: 8, minTier: 2,
    projectile: 'gift', explosive: true, splash: 130, flash: 14, kick: 10, casing: null, reloadStyle: 'load',
    themes: ['workshop'],
    role: 'North Pole Workshop special. Lobs exploding presents with splash damage.',
  },
  snowballLauncher: {
    name: 'Snowball Launcher', ammo: 'snowballs', damage: 26, fireRate: 2.4, spread: 0.05, range: 700, mag: 8,
    reload: 2, bulletSpeed: 1100, pellets: 1, auto: false, shake: 3, botRange: 380, spawnWeight: 12, minTier: 0,
    projectile: 'snowball', slow: { time: 1.6, amount: 0.5 }, flash: 0, kick: 6, casing: null, reloadStyle: 'hopper',
    themes: ['village', 'gingerbread'],
    role: 'Jingleberry Village special. Packed snowballs that briefly slow whoever they hit.',
  },
  hiveLauncher: {
    name: 'Hive Launcher', ammo: 'hives', damage: 20, fireRate: 0.9, spread: 0.03, range: 750, mag: 3,
    reload: 2.4, bulletSpeed: 820, pellets: 1, auto: false, shake: 4, botRange: 420, spawnWeight: 9, minTier: 0,
    projectile: 'hive', cloud: { radius: 120, time: 4.5, dps: 14 }, flash: 0, kick: 8, casing: null, reloadStyle: 'load',
    themes: ['forest', 'island'],
    role: 'Timber Trails special. Bursts into a bee swarm that stings anyone who stays inside.',
  },
  stinger: {
    name: 'Scorpion Stinger', ammo: 'darts', damage: 12, fireRate: 4.5, spread: 0.04, range: 800, mag: 12,
    reload: 1.8, bulletSpeed: 2000, pellets: 1, auto: false, shake: 2, botRange: 420, spawnWeight: 12, minTier: 0,
    projectile: 'dart', poison: { dps: 6, time: 3 }, flash: 0, kick: 3, casing: null, reloadStyle: 'mag',
    themes: ['desert', 'volcano'],
    role: 'Sunscorch Canyon special. Venom darts that keep hurting for a few seconds after they land.',
  },
  stormCaller: {
    name: 'Storm Caller', ammo: null, reserve: 24, damage: 30, fireRate: 2.6, spread: 0.01, range: 950, mag: 8,
    reload: 2, bulletSpeed: 5200, pellets: 1, auto: true, shake: 4, botRange: 480, spawnWeight: 1, minTier: MYTHIC,
    projectile: 'lightning', chain: { jumps: 3, range: 280, falloff: 0.75 }, flash: 16, kick: 6, casing: null, reloadStyle: 'cell',
    ultimate: true,
    role: 'Ultimate Supply Drop only. Lightning that leaps from one enemy to the next. 32 shots, no refills.',
  },
  singularity: {
    name: 'Singularity Launcher', ammo: null, reserve: 2, damage: 70, fireRate: 0.6, spread: 0.02, range: 900, mag: 1,
    reload: 2.6, bulletSpeed: 650, pellets: 1, auto: false, shake: 8, botRange: 520, spawnWeight: 1, minTier: MYTHIC,
    projectile: 'singularity', vortex: { radius: 280, time: 3, pull: 560, dps: 16, splash: 170 }, objectDamage: 3,
    flash: 20, kick: 12, casing: null, reloadStyle: 'load',
    ultimate: true,
    role: 'Ultimate Supply Drop only. Opens a black hole that drags everyone in, then collapses with a blast. 3 shots.',
  },
  railgun: {
    name: 'Railgun', ammo: null, reserve: 6, damage: 105, fireRate: 0.75, spread: 0, range: 2600, mag: 3,
    reload: 2.8, bulletSpeed: 0, pellets: 1, auto: false, shake: 10, botRange: 800, spawnWeight: 1, minTier: MYTHIC,
    projectile: 'rail', objectDamage: 1.2, flash: 18, kick: 14, casing: null, reloadStyle: 'cell',
    ultimate: true,
    role: 'Ultimate Supply Drop only. An instant beam that pierces walls and everyone in its path. 9 shots.',
  },
  frostStaff: {
    name: 'Frost Nova Staff', ammo: null, reserve: 4, damage: 20, fireRate: 0.9, spread: 0.01, range: 900, mag: 2,
    reload: 2.2, bulletSpeed: 1100, pellets: 1, auto: false, shake: 7, botRange: 480, spawnWeight: 1, minTier: MYTHIC,
    projectile: 'frost', nova: { radius: 190, freeze: 2 }, flash: 16, kick: 8, casing: null, reloadStyle: 'cell',
    ultimate: true, botValue: 46,
    role: 'Ultimate Supply Drop only. An ice orb that bursts into a frost nova, freezing everyone nearby solid for 2 seconds. 6 blasts.',
  },
  gravityGun: {
    name: 'Gravity Gun', ammo: null, reserve: 4, damage: 27, fireRate: 0.8, spread: 0.01, range: 850, mag: 1,
    reload: 1.8, bulletSpeed: 1000, pellets: 1, auto: false, shake: 8, botRange: 520, spawnWeight: 1, minTier: MYTHIC,
    projectile: 'gravity', well: { radius: 320, pullTime: 1.1, pull: 900, launch: 2400 }, objectDamage: 1.5,
    flash: 18, kick: 10, casing: null, reloadStyle: 'cell',
    ultimate: true, botValue: 44,
    role: 'Ultimate Supply Drop only. Opens a gravity well that drags in players and loot, then flings them all outward. 5 shots.',
  },
  meteorMarker: {
    name: 'Meteor Marker', ammo: null, reserve: 2, damage: 80, fireRate: 0.5, spread: 0, range: 850, mag: 1,
    reload: 2.4, bulletSpeed: 0, pellets: 1, auto: false, shake: 4, botRange: 560, spawnWeight: 1, minTier: MYTHIC,
    projectile: 'beacon', meteor: { delay: 2.2, radius: 270, objectDamage: 3.5 }, blast: 270, flash: 0, kick: 6,
    casing: null, reloadStyle: 'load',
    ultimate: true, botValue: 52,
    role: 'Ultimate Supply Drop only. Throw a beacon and a meteor slams into that spot 2 seconds later with a huge explosion. 3 beacons.',
  },
  discLauncher: {
    name: 'Ricochet Disc Launcher', ammo: null, reserve: 24, damage: 22, fireRate: 2.2, spread: 0.02, range: 2200, mag: 6,
    reload: 2, bulletSpeed: 1250, pellets: 1, auto: true, shake: 4, botRange: 460, spawnWeight: 1, minTier: MYTHIC,
    projectile: 'disc', bounces: 4, objectDamage: 0.5, flash: 10, kick: 5, casing: null, reloadStyle: 'mag',
    ultimate: true, botValue: 42,
    role: 'Ultimate Supply Drop only. Spinning saw discs that slice through people and bounce off walls up to 4 times. 30 discs.',
  },
  droneLauncher: {
    name: 'Drone Launcher', ammo: null, reserve: 1, damage: 6, fireRate: 0.5, spread: 0, range: 700, mag: 1,
    reload: 2.5, bulletSpeed: 0, pellets: 1, auto: false, shake: 3, botRange: 520, spawnWeight: 1, minTier: MYTHIC,
    projectile: 'drone', drone: { life: 15, range: 620, fireRate: 3.2, bulletSpeed: 1900, orbit: 70 }, flash: 0, kick: 4,
    casing: null, reloadStyle: 'load',
    ultimate: true, botValue: 40,
    role: 'Ultimate Supply Drop only. Launches a little attack drone that follows you for 15 seconds and shoots anyone nearby. 2 drones.',
  },
  shrinkRay: {
    name: 'Shrink Ray', ammo: null, reserve: 8, damage: 11, fireRate: 1.6, spread: 0.01, range: 950, mag: 4,
    reload: 1.9, bulletSpeed: 2300, pellets: 1, auto: false, shake: 4, botRange: 520, spawnWeight: 1, minTier: MYTHIC,
    projectile: 'shrink', shrink: { time: 5, scale: 0.55, speed: 0.6, damage: 0.5 }, flash: 12, kick: 6, casing: null, reloadStyle: 'cell',
    ultimate: true, botValue: 38,
    role: 'Ultimate Supply Drop only. A zap that shrinks the target for 5 seconds: tiny, slow and only half as dangerous. 12 zaps.',
  },
  // Dev only, from the dev panel (dev.js). `secret` keeps it out of all loot, merges, guides and
  // bot picks; `publicAs` is the gun everyone else sees, hears and reads in the kill feed (see
  // publicItem in items.js). `exact` means rarity doesn't scale its numbers: 50 damage a shot.
  // It vanishes when dropped or when you die, and is never announced as a Mythic.
  devSniper: {
    name: 'Minigun Sniper', secret: true, publicAs: 'sniper', exact: true,
    ammo: null, reserve: 640, damage: 50, fireRate: 14, spread: 0.006, range: 1800, mag: 80,
    reload: 2.4, bulletSpeed: 3400, pellets: 1, auto: true, shake: 1.6, botRange: 850, spawnWeight: 0, minTier: MYTHIC,
    spinUp: 0.7, firingMoveMultiplier: 0.7, flash: 14, kick: 3, casing: 'brass', reloadStyle: 'mag',
    role: 'Dev only. Spins up like a minigun, then fires sniper rounds at 14 a second for 50 damage each.',
  },
};

// Mythic weapons: the Mythic tier of a gun marked `mythic` (from merging two Legendaries) and the
// `ultimate` specials above (from the Ultimate Supply Drop). They are meant to be rare and game
// changing: at most maxPerMatch exist in a match (drops and merges together), and every one carries
// its own charges that can never be refilled.
const MYTHICS = {
  maxPerMatch: 2,
  // Spare charges a merged Mythic gun comes with, on top of its magazine.
  mergeCharges: { revolver: 18, smg: 60, shotgun: 12, rifle: 60, burstRifle: 48, sniper: 8, bow: 10 },
  // When anyone gets a Mythic, everyone is told and the holder shows on the map for this long.
  markTime: 8,
  // Screen effects when the player (or someone near them) fires one.
  flash: { alpha: 0.22, time: 0.22, shake: 1.6, nearRange: 700 },
};

// Everyone spawns with the melee weapon that suits the map. They all share one set of stats.
const MELEE = {
  hatchet: { name: 'Hatchet' },
  shovel: { name: 'Shovel' },
  candyCane: { name: 'Candy Cane' },
  mallet: { name: 'Toy Mallet' },
  paddle: { name: 'Surf Paddle' },
  crowbar: { name: 'Crowbar' },
  pickaxe: { name: 'Pickaxe' },
  rollingPin: { name: 'Rolling Pin' },
  // Melee skins from the shop and pass. Same stats, different look.
  frypan: { name: 'Frying Pan' },
  lollipop: { name: 'Giant Lollipop' },
  toySword: { name: 'Toy Sword' },
  wrench: { name: 'Big Wrench' },
  guitar: { name: 'Air Guitar' },
};
const MELEE_STATS = { damage: 30, swingTime: 0.3, cooldown: 0.55, reach: 66, arc: 1.8, objectDamage: 45 };

// Throwables scale with rarity: frags hit harder and wider, smoke lasts longer and spreads further.
const THROWABLES = {
  frag: { name: 'Frag Grenade', fuse: 2.2, radius: 135, damage: 75, stackMax: 4, pickup: 2, spawnWeight: 3, role: 'Bounces off walls and explodes after a short fuse. Breaks cover too.' },
  smoke: { name: 'Smoke Grenade', fuse: 1.4, radius: 200, duration: 11, stackMax: 3, pickup: 2, spawnWeight: 2, role: 'A thick cloud nobody can see through. Great for escaping a bad fight or crossing open ground.' },
};
const THROW_RANGE = 620;

const AMMO_TYPES = {
  light: { name: 'Light Ammo', color: '#f2c94c', pickup: 30, max: 240, spawnWeight: 30 },
  medium: { name: 'Medium Ammo', color: '#6fcf5f', pickup: 30, max: 240, spawnWeight: 28 },
  heavy: { name: 'Heavy Ammo', color: '#5b8def', pickup: 8, max: 36, spawnWeight: 14 },
  shells: { name: 'Shells', color: '#eb5757', pickup: 8, max: 40, spawnWeight: 16 },
  arrows: { name: 'Arrows', color: '#d8b07c', pickup: 8, max: 30, spawnWeight: 12 },
  rockets: { name: 'Rockets', color: '#e0603a', pickup: 2, max: 6, spawnWeight: 1.5 },
  gifts: { name: 'Gift Bombs', color: '#e94fa0', pickup: 3, max: 12, spawnWeight: 6 },
  snowballs: { name: 'Snowballs', color: '#dff1ff', pickup: 10, max: 40, spawnWeight: 8 },
  hives: { name: 'Beehives', color: '#f2b632', pickup: 3, max: 12, spawnWeight: 6 },
  darts: { name: 'Stinger Darts', color: '#8fcf4a', pickup: 12, max: 48, spawnWeight: 8 },
};

// stat is what the item restores; cap is the highest value it can heal up to.
const CONSUMABLES = {
  bandage: { name: 'Bandage', stat: 'health', amount: 15, cap: 75, useTime: 1.4, stackMax: 15, pickup: 5 },
  medkit: { name: 'Med Kit', stat: 'health', amount: 100, cap: 100, useTime: 5, stackMax: 3, pickup: 1 },
  shieldSmall: { name: 'Small Shield', stat: 'shield', amount: 25, cap: 50, useTime: 1.2, stackMax: 6, pickup: 3 },
  shieldBig: { name: 'Shield Potion', stat: 'shield', amount: 50, cap: 100, useTime: 3.5, stackMax: 3, pickup: 1 },
};
const CONSUMABLE_ORDER = ['bandage', 'medkit', 'shieldSmall', 'shieldBig'];

// Each phase waits, then shrinks to `radius` (a fraction of the starting circle).
// dps is the storm damage per second for anyone outside during that phase.
// Timed from take-off at normal speed: the first shrink starts at 1:40 and only trims the
// edges (the starting circle is bigger than the map), so the early game is for looting. The
// squeeze comes in phases 2 to 4, and the last circle would close at about 6:56. The storm speeds
// up as players drop, but never closes before PACING.minMatchLength.
const ZONE_PHASES = [
  { wait: 100, shrink: 40, radius: 0.75, dps: 1 },
  { wait: 55, shrink: 35, radius: 0.5, dps: 2 },
  { wait: 40, shrink: 30, radius: 0.3, dps: 4 },
  { wait: 25, shrink: 25, radius: 0.15, dps: 6 },
  { wait: 18, shrink: 20, radius: 0.065, dps: 9 },
  // The last circle never closes completely: a small safe spot stays, so the final two fight it out.
  { wait: 12, shrink: 16, radius: 0.025, dps: 12 },
];

// What a bot can carry. Less than you: `guns` of the 5 gun slots, this many of each heal, and
// `ammo` as a share of each type's normal maximum (only for guns it holds).
const BOT_CARRY = {
  rusher: { guns: 3, ammo: 0.5, heals: { bandage: 5, medkit: 1, shieldSmall: 3, shieldBig: 1 } },
  looter: { guns: 4, ammo: 0.5, heals: { bandage: 10, medkit: 2, shieldSmall: 6, shieldBig: 2 } },
  camper: { guns: 3, ammo: 0.5, heals: { bandage: 5, medkit: 1, shieldSmall: 3, shieldBig: 1 } },
};
// How bots share loot with real players. They leave anything a player is closer to than they are,
// within `space` px of the player (`teamSpace` for bots on that player's team). What spills from a
// chest a player opens, and the box of someone they knock out, is theirs for `claim` seconds.
// The pauses are how long a bot needs after each item, chest and loot box.
const BOT_LOOTING = { space: 450, teamSpace: 260, claim: 12, itemPause: [0.6, 1.1], chestPause: [0.9, 1.4], boxPause: [1.5, 2.5] };

const BOT_TYPES = {
  rusher: {
    name: 'Rusher', color: '#e5383b', favorites: ['shotgun', 'doubleBarrel', 'smg', 'minigun', 'stormCaller'], lootRange: 650, sightBonus: 1, huntRange: 1700, fleeBelowGear: 0,
    rangeMultiplier: 0.55,
    description: 'Wears a red headband. Charges anyone it spots and fights up close.',
  },
  looter: {
    name: 'Looter', color: '#c9822b', favorites: [], lootRange: 1600, sightBonus: 1, huntRange: 0, fleeBelowGear: 7,
    rangeMultiplier: 1,
    description: 'Carries a big backpack. Raids chests and avoids fights until it is well armed.',
  },
  camper: {
    name: 'Camper', color: '#3a9b46', favorites: ['sniper', 'rifle', 'bow', 'crossbow', 'burstRifle', 'railgun'], lootRange: 900, sightBonus: 1.3, huntRange: 0, fleeBelowGear: 0,
    rangeMultiplier: 1.3,
    description: 'Wears a leafy hat. Holds buildings or cover and picks people off from range.',
  },
};

// Bot difficulty. aimError is the aim wobble (radians), reaction the delay before shooting a new
// target (s), leadSkill how well they aim ahead of moving targets (0-1), damage what their hits on
// you are multiplied by (bot-vs-bot damage is the same at every difficulty, so match length
// doesn't change), shotDelay extra random time between shots, sight how far they see (px),
// turnSpeed how fast they swing their aim. Behaviour:
//   aggression   scales how far they go to start a fight and to hunt
//   throwChance  how often they use grenades and smoke (1 = normal)
//   healInFight  chance they patch up while an enemy is nearby instead of fighting on hurt
//   cover        they break off to cover to heal and reload, and peek back out
//   doors        they shut doors between them and an enemy while healing or hiding
//   pushWeak     they charge enemies who are low or just lost their shield
//   strafe       how often they change strafe direction (higher is jumpier)
const DIFFICULTIES = {
  easy: {
    name: 'Easy', desc: 'Slow to react and miss a lot. They rarely throw grenades or heal mid fight, and mostly leave you alone.',
    aimError: 0.3, reaction: 1.15, leadSkill: 0, damage: 0.6, shotDelay: 0.45, sight: 560, turnSpeed: 4,
    aggression: 0.55, throwChance: 0.15, healInFight: 0.1, cover: false, doors: false, pushWeak: false, strafe: 0.5,
  },
  normal: {
    name: 'Normal', desc: 'A fair fight. Decent aim and reactions, and they heal and throw grenades now and then.',
    aimError: 0.11, reaction: 0.5, leadSkill: 0.55, damage: 0.85, shotDelay: 0.14, sight: 760, turnSpeed: 8,
    aggression: 1, throwChance: 1, healInFight: 0.5, cover: false, doors: false, pushWeak: false, strafe: 1,
  },
  hard: {
    name: 'Hard', desc: 'Quick and accurate, and they lead moving targets. They use cover, doors and grenades, heal smart and chase down anyone who is hurt.',
    aimError: 0.045, reaction: 0.22, leadSkill: 0.95, damage: 1, shotDelay: 0.04, sight: 900, turnSpeed: 13,
    aggression: 1.25, throwChance: 1.6, healInFight: 1, cover: true, doors: true, pushWeak: true, strafe: 1.35,
  },
  insane: {
    name: 'Insane', desc: 'Near-perfect aim, instant reactions and harder hits. Every trick from Hard, faster. Good luck.',
    aimError: 0.022, reaction: 0.12, leadSkill: 1, damage: 1.15, shotDelay: 0.01, sight: 1000, turnSpeed: 18,
    aggression: 1.45, throwChance: 2, healInFight: 1, cover: true, doors: true, pushWeak: true, strafe: 1.7,
  },
};
// Playable characters. Each has one strength and one small weakness, all in `traits`, which are
// multipliers (1 = normal) so no character dominates:
//   speed       walking speed             maxHealth / maxShield   how much health / shield fits
//   healTime    time to use heals         reviveTime              time to revive (others or yourself)
//   damage      gun damage dealt          melee                   melee damage
//   reload      every reload's time       shotgunReload           extra reload time factor on shotguns
//   range       how far bullets fly       openTime                Ultimate Supply Drop opening time
//   reach       how close you must be to open chests and loot boxes
//   chestSight  how far away chest rarity tags show up
//   precisionSpread / closeSpread   spread with precision guns / SMGs and shotguns (CHARACTER_GROUPS)
//   precisionView                   camera zoom while holding a precision gun (lower = wider view)
//   blastDamage / blastRadius       damage and size of your grenades and explosions
//   stepHearing                     how far away enemy footsteps show at the screen edge
//   pingTime                        how long your pings last
// price 0 is free; the rest are bought once with coins in the shop, once you reach `level`.
// color is the outfit's accent. The six premium characters (premium: true) also have an
// `ability` (its numbers are in CHARACTER_ABILITIES below) and a small `bonus` stat on top, and
// smaller weaknesses or none: the higher the level they need, the stronger they are. Fair Traits
// (a match setting) turns every trait, ability and bonus off; characters keep their looks.
const CHARACTERS = {
  scout: {
    name: 'Scout', color: '#2ec4b6', price: 0,
    blurb: 'A quick runner with a long scarf and goggles.',
    strength: 'Moves 12% faster', weakness: '10% less max health (90)',
    traits: { speed: 1.12, maxHealth: 0.9 },
  },
  tank: {
    name: 'Tank', color: '#5b6f8f', price: 0,
    blurb: 'Heavy helmet and armour plates. Hard to bring down.',
    strength: 'Shield holds 20% more (120)', weakness: 'Moves 8% slower',
    traits: { maxShield: 1.2, speed: 0.92 },
  },
  medic: {
    level: 3, name: 'Medic', color: '#ff5d73', price: 900,
    blurb: 'Field medic with a med bag. Keeps the squad standing.',
    strength: 'Heals and revives 20% faster', weakness: '10% less gun damage',
    traits: { healTime: 0.8, reviveTime: 0.8, damage: 0.9 },
  },
  engineer: {
    level: 5, name: 'Engineer', color: '#ffb703', price: 900,
    blurb: 'Hard hat, tool belt and a wrench for every lock.',
    strength: 'Opens Ultimate Drops 25% faster, reaches chests and loot boxes from 20% farther, sees chest rarity 50% farther away',
    weakness: 'Reloads 12% slower',
    traits: { openTime: 0.75, reach: 1.2, chestSight: 1.5, reload: 1.12 },
  },
  marksman: {
    level: 7, name: 'Marksman', color: '#6a994e', price: 1200,
    blurb: 'Hooded sharpshooter with a scope eyepiece.',
    strength: '15% tighter aim and a wider view with snipers and rifles', weakness: '15% more spread with SMGs and shotguns',
    traits: { precisionSpread: 0.85, precisionView: 0.88, closeSpread: 1.15 },
  },
  brawler: {
    level: 8, name: 'Brawler', color: '#e85d04', price: 1200,
    blurb: 'Mohawk, hand wraps and a love of close fights.',
    strength: 'Melee hits 20% harder and shotguns reload 15% faster', weakness: 'Gun range 10% shorter',
    traits: { melee: 1.2, shotgunReload: 0.85, range: 0.9 },
  },
  // ---- Premium characters: higher level, stronger kit ----
  ghost: {
    level: 10, premium: true, ability: 'ghost', name: 'Ghost', color: '#8e7dff', price: 2500,
    blurb: 'A hooded drifter in a tattered cloak and a pale mask.',
    strength: 'Fades to see-through after standing still for 2 seconds; bots only spot you up close',
    bonus: 'Moves 4% faster',
    weakness: '5% less max health (95)',
    traits: { speed: 1.04, maxHealth: 0.95 },
  },
  trapper: {
    level: 15, premium: true, ability: 'trapper', name: 'Trapper', color: '#a0703c', price: 3000,
    blurb: 'Fur hat, rope coils and a sharp ear for the woods.',
    strength: 'Silent footsteps, and enemy footsteps show on your screen edge from 70% farther away',
    bonus: 'Heals 10% faster',
    weakness: 'Reloads 5% slower',
    traits: { stepHearing: 1.7, healTime: 0.9, reload: 1.05 },
  },
  demolitionist: {
    level: 20, premium: true, ability: 'demolitionist', name: 'Demolitionist', color: '#e63946', price: 3500,
    blurb: 'Ear defenders, a grenade bandolier and a bundle of dynamite.',
    strength: 'Grenades and explosions deal 20% more damage with a 20% bigger blast; carries 2 extra grenades',
    bonus: '+10 max health (110)',
    weakness: 'Moves 3% slower',
    traits: { blastDamage: 1.2, blastRadius: 1.2, maxHealth: 1.1, speed: 0.97 },
  },
  survivor: {
    level: 25, premium: true, ability: 'survivor', name: 'Survivor', color: '#52b788', price: 4000,
    blurb: 'Bandaged and patched up, with a bedroll and a canteen.',
    strength: 'Regenerates 4 health a second after 5 seconds out of combat',
    bonus: '+10 max shield (110)',
    weakness: 'None',
    traits: { maxShield: 1.1 },
  },
  jumper: {
    level: 30, premium: true, ability: 'jumper', name: 'Jumper', color: '#3fc1ff', price: 5000,
    blurb: 'Leather aviator cap with a wing badge, and a wingsuit.',
    strength: 'Glides 30% farther and dives 40% faster in the drop; no storm damage for the first 5 seconds outside the zone',
    bonus: 'Moves 5% faster',
    weakness: 'None',
    traits: { speed: 1.05 },
  },
  commander: {
    level: 40, premium: true, ability: 'commander', name: 'Commander', color: '#3a5ccc', price: 6500,
    blurb: 'Peaked cap, gold epaulettes and a red cape. Leads from the front.',
    strength: 'You and teammates near you reload 20% faster and revive 30% faster; your pings last 75% longer',
    bonus: '+10 max health (110)',
    weakness: 'None',
    traits: { maxHealth: 1.1, pingTime: 1.75 },
  },
};
// The note shown under the Fair Traits switch.
const FAIR_TRAITS_NOTE = {
  on: 'Every character keeps its look, but all traits, abilities and bonus stats are off. Pure skill.',
  off: 'Each character plays with its own strengths, weaknesses and abilities.',
};
const CHARACTER_ORDER = ['scout', 'tank', 'medic', 'engineer', 'marksman', 'brawler', 'ghost', 'trapper', 'demolitionist', 'survivor', 'jumper', 'commander'];
// The premium abilities. None makes anyone untouchable: a Ghost is still visible (just faint) and
// shows up the moment it moves, shoots or gets hit; regeneration stops in any fight; the storm
// grace runs out and only comes back after time spent inside the zone.
const CHARACTER_ABILITIES = {
  // Standing still (not moving, shooting or getting hurt) for `delay` seconds fades you over
  // `fade` seconds. Enemies then see you at `enemyAlpha` (you see yourself at `selfAlpha`), and
  // bots only spot you within `botSpot` of their usual sight range.
  ghost: { delay: 2, fade: 0.6, enemyAlpha: 0.3, selfAlpha: 0.5, botSpot: 0.45, stillSpeed: 12 },
  // Your own footsteps make no sound and no screen-edge marker for anyone else.
  trapper: { silentSteps: true },
  demolitionist: { extraThrowables: 2 },
  // Out of combat = no damage dealt or taken for `delay` seconds.
  survivor: { delay: 5, perSecond: 4 },
  // Drop: glide speed and dive fall speed multipliers. Storm: `grace` seconds of no storm damage
  // after leaving the zone, back once you have been inside for `recharge` seconds.
  jumper: { glideSpeed: 1.3, diveFall: 1.4, grace: 5, recharge: 8 },
  // Teammates (and you) within `range` reload and revive faster.
  commander: { range: 500, reload: 0.8, reviveTime: 0.7 },
};
const DEFAULT_CHARACTER = 'scout';
// Which guns count as precision (snipers and rifles) and close range (SMGs and shotguns).
const CHARACTER_GROUPS = {
  precision: ['rifle', 'burstRifle', 'sniper', 'crossbow', 'railgun'],
  close: ['smg', 'shotgun', 'doubleBarrel'],
  shotgun: ['shotgun', 'doubleBarrel'],
};
// How far (px) everyone sees a chest's rarity tag; the Engineer's chestSight multiplies it.
const CHEST_TAG_RANGE = 320;
// Characters bots pick by personality (weights).
const BOT_CHARACTERS = {
  rusher: { scout: 3, brawler: 3, tank: 1, demolitionist: 2, jumper: 1 },
  camper: { marksman: 4, tank: 1, medic: 1, ghost: 2, trapper: 2 },
  looter: { engineer: 4, medic: 2, scout: 1, survivor: 2, commander: 1 },
};

// The Self Revive Kit: a Legendary item. Knocked down while carrying one (even in Solo, or as the
// last one standing on your team), wait `delay` seconds, then hold E for `time` seconds to get
// back up with `health`. Taking damage restarts it. You carry at most one.
const SELF_REVIVE = {
  name: 'Self Revive Kit',
  tier: 4,
  delay: 3,
  time: 5,
  health: 30,
  // Bots start using theirs once no enemy is this close.
  botSafeRange: 380,
  role: 'Super rare. Knocked down with this, hold E after a few seconds to get yourself back up. Damage interrupts it.',
};

// Match modes. teams is how many teams drop in (yours included); Solo uses CONFIG.botCount.
const SQUAD_MODES = {
  solo: { name: 'Solo', size: 1, teams: 0, desc: 'Every player for themselves: you against 30 bots.' },
  duos: { name: 'Duos', size: 2, teams: 16, desc: 'You and a bot partner against 15 other pairs. Get knocked down and your partner can revive you.' },
  squads: { name: 'Squads', size: 4, teams: 8, desc: 'You and 3 bot teammates against 7 other squads of four. Ping with Q or middle mouse.' },
};

// Reboots (Duos and Squads, reboot.js): bring eliminated teammates back at a Reboot Station.
const REBOOT = {
  // Stations per match, at least this far apart, each placed this far (min, max) from a named location.
  stations: 6,
  minSpacing: 1500,
  nearLocation: [240, 420],
  // No building closer than this to a station.
  clearance: 110,
  // A dropped card lasts this long on the ground; walk this close to pick it up.
  cardLife: 90,
  pickupRange: 60,
  // Stand this close to a station and hold E this long. Getting hit starts it over.
  range: 110,
  time: 6,
  // Seconds before a station can be used again.
  cooldown: 40,
  // Every station shuts down when the storm reaches this phase (0 is the first circle).
  closesAtPhase: 3,
  // Coming back: this much health, no shield, just your melee weapon, and a moment of safety.
  health: 100,
  protect: 3,
  // Bots only go for cards and stations when no enemy is this close and nobody is shooting at
  // them, look this far for a card, and wait at most this long for a station to recharge.
  botSafeRange: 520,
  botCardSearch: 1600,
  botMaxWait: 15,
};

// Team play (Duos and Squads).
const SQUADS = {
  // Knocked down: this much "bleed" health that drains every second (and enemies can finish it).
  downedHealth: 100,
  bleedPerSecond: 4,
  crawlSpeed: 0.28,
  // Hold E (bots just stand there) this long next to a downed teammate to get them up.
  reviveTime: 4,
  reviveRange: 75,
  reviveHealth: 30,
  // Bot teammates stay within followDistance of you when nothing else is going on, come
  // straight back past regroupDistance, and only loot within lootLeash of you.
  followDistance: 380,
  regroupDistance: 850,
  lootLeash: 650,
  // (Bleeding out stops completely while a teammate is reviving you, and picks up again if they stop.)
  // Bots go to revive a teammate when no enemy is this close (or nobody is shooting at them).
  reviveSafeRange: 420,
  reviveSearch: 1400,
  // Pings and callouts.
  pingTime: 8,
  pingSnap: 90,
  calloutCooldown: 9,
  maxPings: 6,
  myTeamColor: '#3ee07a',
  teamColors: ['#ff5a5f', '#4aa8ff', '#ffb347', '#c77dff', '#ff7ac8', '#5de0e6', '#e0d24a', '#a0e05d', '#ff8f5a', '#8a9bff', '#e06b8a', '#7ad6a8', '#d9a3ff', '#ffd27a', '#6ec2ff', '#ff6f6f'],
};

// Boss Mode: a giant boss themed to the map wakes up partway through a normal match, roams
// the circle and attacks anyone nearby. It gets faster and meaner as its health drops, and
// whoever lands the final hit gets a guaranteed Mythic (on top of the usual Mythic limit).
const BOSS = {
  desc: 'A giant boss themed to the map wakes up 1:30 in and roams the circle, attacking anyone near it. Land the final hit for a guaranteed Mythic.',
  spawnAt: 90,
  warnBefore: 15,
  health: 6000,
  radius: 78,
  speed: 105,
  // Who it goes after: the nearest person within aggroRange, or whoever just shot it.
  aggroRange: 650,
  // Bots do less damage to the boss (like bot-vs-bot damage) and take less from it, so it
  // doesn't wipe out the lobby or get melted by a crowd of bots.
  botDamageScale: 0.5,
  damageToBots: 0.35,
  // Your screen warns you, and its health bar shows, within these distances.
  warnRange: 1100,
  barRange: 1500,
  // Phases by health left: speed and attack-speed multipliers.
  phases: [
    { above: 0.66, speed: 1, cooldown: 1, name: null },
    { above: 0.33, speed: 1.2, cooldown: 0.75, name: 'Enraged' },
    { above: 0, speed: 1.4, cooldown: 0.55, name: 'Berserk' },
  ],
  // Gap between attacks, and each attack. minPhase 1 means it starts in the second phase.
  attackGap: 1.4,
  attacks: {
    slam: { windup: 1, radius: 260, damage: 42, push: 650, cooldown: 4, maxRange: 230 },
    barrage: { windup: 0.6, count: [5, 7, 9], spread: 0.75, speed: 540, damage: 15, range: 1000, cooldown: 3.2, maxRange: 900 },
    charge: { windup: 0.8, speed: 640, time: 1.1, damage: 38, push: 800, cooldown: 6, minPhase: 1, minRange: 220, maxRange: 700 },
    blizzard: { windup: 0.9, count: [14, 20, 26], speed: 430, damage: 13, range: 900, slow: 1.8, cooldown: 7, minPhase: 1, maxRange: 600 },
    eruption: { windup: 1.2, count: [3, 5, 7], radius: 115, damage: 36, poolTime: 4, poolDps: 12, cooldown: 7, minPhase: 1, maxRange: 750 },
    laser: { windup: 0.9, time: 2.6, sweep: 2.2, length: 720, dps: 65, cooldown: 8, minPhase: 1, maxRange: 650 },
  },
  // One boss per map: name, body style, colours, and its special attack.
  themes: {
    forest: { name: 'Elder Treant', body: 'golem', special: 'eruption', skin: '#7b5232', dark: '#57381f', glow: '#9be36b', crown: '#3aa64c', shot: '#8a5a32' },
    desert: { name: 'Sand Colossus', body: 'golem', special: 'eruption', skin: '#d9b26f', dark: '#a8824a', glow: '#ffd23f', shot: '#e8c17a' },
    village: { name: 'Frostbite the Snowman', body: 'snowman', special: 'blizzard', skin: '#ffffff', dark: '#cfe4f5', glow: '#7cc4ff', shot: '#ffffff' },
    workshop: { name: 'Toy Robot Mk. IX', body: 'robot', special: 'laser', skin: '#d94a4a', dark: '#8f2b2b', glow: '#7cf3ff', shot: '#ffd23f' },
    island: { name: 'Tiki Titan', body: 'golem', special: 'eruption', skin: '#a8743f', dark: '#6e4a26', glow: '#5de0e6', crown: '#3fbf6a', shot: '#5de0e6' },
    city: { name: 'MEGA-MECH', body: 'robot', special: 'laser', skin: '#8a94a6', dark: '#4f5868', glow: '#ff5a5f', shot: '#ff8a3d' },
    volcano: { name: 'Lava Golem', body: 'golem', special: 'eruption', skin: '#4a3a3a', dark: '#2a2020', glow: '#ff7a2f', shot: '#ff7a2f' },
    gingerbread: { name: 'Gingerbread Giant', body: 'golem', special: 'blizzard', skin: '#b8733c', dark: '#7f4a22', glow: '#ff7ac8', icing: '#ffffff', shot: '#ff7ac8' },
  },
};

// How low (health + shield) an enemy must be before pushWeak bots charge in.
const PUSH_WEAK_BELOW = 80;

const MAP_THEMES = {
  forest: {
    name: 'Timber Trails', label: 'Forest', snow: false,
    outside: '#3f7f3a', ground: '#7dc35b', groundDark: '#6cb14b', speck: '#a2db73',
    path: '#d1ab6f', pathEdge: '#b8915a',
    tree: { kind: 'round', count: 240, leaf: '#3aa64c', leafDark: '#2b8a3d', leafLight: '#62c96d', trunk: '#7b4a2a' },
    rock: '#a3abb5', bush: '#47ad4f',
    nature: { rocks: 55, bushes: 110, snowmen: 0, giftPiles: 0 },
    building: { floor: '#d8b07c', floorLine: '#c39864', wall: '#8b5a35', roofs: ['#c4553b', '#7f5a3d', '#507d9c', '#a36b3b'] },
    fence: 'wood', fenceColor: '#b07a41', crate: '#cf914e', barrel: '#d9413a',
    chestStyle: 'chest', decor: 'flowers', vehicle: 'balloon', melee: 'hatchet', lootBox: 'wood',
    storm: { fill: 'rgba(205, 52, 78, 0.32)', edge: '#ff5a6e' },
    locations: ['Pine Hollow', 'Lumber Yard', 'Mossy Mill', 'Ranger Camp', 'Fern Falls', 'Owl Lookout', 'Stump Town', 'Acorn Acres', 'Beaver Dam', 'Cedar Crossing', 'Mushroom Glen', 'Bramble Farm', 'Foxden', 'Old Orchard'],
  },
  desert: {
    name: 'Sunscorch Canyon', label: 'Desert', snow: false,
    outside: '#b9824a', ground: '#ebc67f', groundDark: '#ddb46b', speck: '#f6dea6',
    path: '#c99a5b', pathEdge: '#b3844a',
    tree: { kind: 'cactus', count: 90, leaf: '#4fa45a', leafDark: '#3b8a47', leafLight: '#73c27a', trunk: '#3b8a47' },
    rock: '#c98d5b', bush: '#a9a24f',
    nature: { rocks: 120, bushes: 50, snowmen: 0, giftPiles: 0 },
    building: { floor: '#e7c99a', floorLine: '#d3b27f', wall: '#b97b4e', roofs: ['#d9804e', '#c7623f', '#e3a35a', '#9c6a44'] },
    fence: 'wood', fenceColor: '#a26a3c', crate: '#cf914e', barrel: '#d9413a',
    chestStyle: 'chest', decor: 'dunes', vehicle: 'bus', melee: 'shovel', lootBox: 'sack',
    storm: { fill: 'rgba(214, 96, 38, 0.32)', edge: '#ff8a3d' },
    locations: ['Rattlesnake Ridge', 'Dry Gulch', 'Sun Temple', 'Old Mine', 'Cactus Corner', 'Dust Bowl', 'Mesa Market', 'Tumbleweed Town', 'Coyote Creek', 'Sandstone Arch', 'Buzzard Bluff', 'Oasis Inn', 'Copper Camp', 'Scorpion Pass'],
  },
  village: {
    name: 'Jingleberry Village', label: 'Christmas Village', snow: true,
    outside: '#b9c8da', ground: '#eef3fa', groundDark: '#dde6f2', speck: '#ffffff',
    path: '#c9d6e6', pathEdge: '#b2c2d6',
    tree: { kind: 'pine', count: 150, leaf: '#2e8a55', leafDark: '#226e43', leafLight: '#45a86c', trunk: '#6d4329' },
    rock: '#9fb0c4', bush: '#3c8a57',
    nature: { rocks: 40, bushes: 60, snowmen: 26, giftPiles: 10 },
    building: { floor: '#b98a5e', floorLine: '#a3764d', wall: '#7a4a30', roofs: ['#c9354a', '#2f7a55', '#3a5f9e', '#8e3a2f'] },
    fence: 'candy', fenceColor: '#ffffff', crate: '#cf914e', barrel: '#d9413a',
    chestStyle: 'present', decor: 'ice', vehicle: 'sleigh', melee: 'candyCane', lootBox: 'gift',
    storm: { fill: 'rgba(170, 210, 255, 0.38)', edge: '#e3f4ff' },
    locations: ['Jingle Square', 'Cocoa Corner', 'Gingerbread Row', 'Sleigh Station', 'Holly Hill', 'Mistletoe Manor', 'Tinsel Town', 'Snowglobe Park', 'Carol Court', 'Frosty Farm', 'Wreath Way', 'Chimney Lane', 'Icicle Inn', 'Pinecone Plaza'],
  },
  workshop: {
    name: 'North Pole Workshop', label: 'North Pole Workshop', snow: true,
    outside: '#aebdd0', ground: '#e7eef7', groundDark: '#d3dfee', speck: '#ffffff',
    path: '#9aa9bd', pathEdge: '#8595aa',
    tree: { kind: 'pine', count: 90, leaf: '#2e8a55', leafDark: '#226e43', leafLight: '#45a86c', trunk: '#6d4329' },
    rock: '#8d9db1', bush: '#3c8a57',
    nature: { rocks: 30, bushes: 30, snowmen: 12, giftPiles: 38 },
    building: { floor: '#9aaabd', floorLine: '#8798ad', wall: '#56677c', roofs: ['#c9354a', '#d9a23a', '#2f7a55', '#c9354a'] },
    fence: 'candy', fenceColor: '#ffffff', crate: '#cf914e', barrel: '#d9413a',
    chestStyle: 'present', decor: 'conveyors', vehicle: 'sleigh', melee: 'mallet', lootBox: 'toy',
    storm: { fill: 'rgba(170, 210, 255, 0.38)', edge: '#e3f4ff' },
    locations: ['Toy Factory', 'Wrapping Room', 'Reindeer Stables', 'Elf Barracks', 'Cookie Kitchen', 'Sleigh Hangar', 'Candy Mill', 'Bow Works', 'Ribbon Yard', 'Teddy Depot', 'Mail Room', 'Paint Shop', 'Gumdrop Garage', 'Lantern Loft'],
  },
  // Shallow sea around the edge and in lagoons slows you down. One town gets a dock and a lighthouse.
  island: {
    name: 'Coconut Cove', label: 'Tropical Island', snow: false,
    outside: '#2f9fd0', ground: '#8fd36a', groundDark: '#7ec35a', speck: '#b6e88f',
    path: '#efd9a0', pathEdge: '#d9bd7c',
    tree: { kind: 'palm', count: 170, leaf: '#3db35a', leafDark: '#2a8f45', leafLight: '#7ad86b', trunk: '#a9783f' },
    rock: '#b8aa94', bush: '#3fae5a',
    nature: { rocks: 50, bushes: 90, snowmen: 0, giftPiles: 0 },
    building: { floor: '#e3c28a', floorLine: '#cfa96d', wall: '#9a6a34', roofs: ['#d9b25f', '#c99a45', '#e0c16f', '#b8873c'], roofStyle: 'thatch' },
    fence: 'wood', fenceColor: '#c08a4a', crate: '#d39a55', barrel: '#d9413a',
    chestStyle: 'chest', decor: 'shells', vehicle: 'seaplane', melee: 'paddle', lootBox: 'cooler',
    storm: { fill: 'rgba(60, 40, 160, 0.3)', edge: '#8a6bff' },
    ambient: 'petals', features: { seaBorder: 260, lagoons: 7, dock: true },
    locations: ['Coconut Cove', 'Lighthouse Point', 'Mango Grove', 'Turtle Beach', 'Tiki Village', 'Shipwreck Shoals', 'Parrot Peak', 'Lagoon Huts', 'Surf Shack', 'Pineapple Plaza', 'Coral Bay', 'Hammock Hills', 'Driftwood Docks', 'Banana Bend'],
  },
  // Wide asphalt streets, tall flat-roofed buildings, abandoned cars as cover and one subway entrance.
  city: {
    name: 'Rustwater City', label: 'Abandoned City', snow: false,
    outside: '#3b3f47', ground: '#8e9298', groundDark: '#82868d', speck: '#a4a8ad',
    path: '#55595f', pathEdge: '#44474c', pathStyle: 'street', roadWidth: 130,
    tree: { kind: 'round', count: 60, leaf: '#5f9a4a', leafDark: '#4a7f3a', leafLight: '#86bb63', trunk: '#6b4a2f' },
    rock: '#8a8278', bush: '#5a8a46',
    nature: { rocks: 45, bushes: 40, snowmen: 0, giftPiles: 0 },
    building: { floor: '#b9b2a6', floorLine: '#a59e92', wall: '#5d5f66', roofs: ['#6c7078', '#7d6a5c', '#5c6a7a', '#857f74'], roofStyle: 'flat', scale: 1.22 },
    fence: 'wood', fenceColor: '#8a8f99', crate: '#b98a55', barrel: '#d9413a',
    chestStyle: 'chest', decor: 'litter', vehicle: 'helicopter', melee: 'crowbar', lootBox: 'briefcase',
    storm: { fill: 'rgba(120, 220, 90, 0.28)', edge: '#9cff6a' },
    ambient: 'dust', features: { cars: 70, subway: true },
    locations: ['Downtown', 'Rust Row', 'Old Mall', 'Central Station', 'Brick Heights', 'Neon Strip', 'Harbor Yard', 'City Hall', 'Parking Plaza', 'Tower Square', 'Market Street', 'Factory Lane', 'Uptown', 'Pigeon Park'],
  },
  // Lava pools burn anyone who walks in. Glowing cracks and falling ash everywhere.
  volcano: {
    name: 'Magma Peak', label: 'Volcano', snow: false,
    outside: '#2a1d1d', ground: '#5a4a46', groundDark: '#4f403c', speck: '#73605a',
    path: '#7a6a5e', pathEdge: '#65564b',
    tree: { kind: 'charred', count: 110, leaf: '#3a2f2c', leafDark: '#2a2220', leafLight: '#4d403b', trunk: '#3a2a22' },
    rock: '#3f3535', bush: '#6b5a4a',
    nature: { rocks: 130, bushes: 30, snowmen: 0, giftPiles: 0 },
    building: { floor: '#7d6f66', floorLine: '#6d6058', wall: '#2f2828', roofs: ['#7a2f24', '#4a4040', '#8c4a2a', '#5a3a30'] },
    fence: 'wood', fenceColor: '#5a463a', crate: '#a8784a', barrel: '#d9413a',
    chestStyle: 'chest', decor: 'cracks', vehicle: 'airship', melee: 'pickaxe', lootBox: 'obsidian',
    storm: { fill: 'rgba(40, 20, 60, 0.42)', edge: '#c06bff' },
    ambient: 'ash', features: { lava: 14 },
    locations: ['Crater Rim', 'Obsidian Forge', 'Ember Hollow', 'Ashfall', 'Basalt Bridge', 'Cinder Camp', 'Sulfur Springs', 'Magma Mines', 'Smoky Ridge', 'Fire Temple', 'Scorch Gate', 'Pumice Plains', 'Lava Lab', 'Brimstone'],
  },
  // The third Christmas map: gingerbread houses with icing roofs, frosting roads, gumdrop bushes and candy chests.
  gingerbread: {
    name: 'Gumdrop Gulch', label: 'Gingerbread Town', snow: true,
    outside: '#d9c3ad', ground: '#f7eadf', groundDark: '#efdccd', speck: '#ffffff',
    path: '#fff5fb', pathEdge: '#f2a7c3', pathStyle: 'frosting',
    tree: { kind: 'lollipop', count: 120, leaf: '#ff6fa5', leafDark: '#d9467e', leafLight: '#ffd1e3', trunk: '#ffffff' },
    rock: '#c79a6a', bush: '#e94f6a', bushStyle: 'gumdrop',
    nature: { rocks: 25, bushes: 80, snowmen: 10, giftPiles: 12 },
    building: { floor: '#e9c79a', floorLine: '#d6b081', wall: '#a8652f', roofs: ['#b8743a', '#a8652f', '#c4844a', '#9c5a28'], roofStyle: 'icing' },
    fence: 'candy', fenceColor: '#ffffff', crate: '#d9a05f', barrel: '#d9413a',
    chestStyle: 'candy', decor: 'sprinkles', vehicle: 'gingerTrain', melee: 'rollingPin', lootBox: 'cookieTin',
    storm: { fill: 'rgba(255, 140, 200, 0.3)', edge: '#ff8ad0' },
    roofLights: true,
    locations: ['Gumdrop Gulch', 'Frosting Falls', 'Cookie Corner', 'Peppermint Park', 'Candy Cane Lane', 'Ginger Square', 'Marshmallow Mill', 'Sugar Plum Inn', 'Licorice Loop', 'Toffee Town', 'Fudge Factory', 'Sprinkle Street', 'Icing Hill', 'Caramel Court'],
  },
};
// Shown in How to Play and on the loading screen.
const THEME_BLURBS = {
  forest: 'Big round trees, flowers, dirt paths and log cabins. Hive Launcher special.',
  desert: 'Cacti, red rocks, dunes and adobe buildings. Scorpion Stinger special.',
  village: 'Snowy pines, snowmen, ice patches and blinking roof lights. Snowball Launcher special.',
  workshop: 'Metal floors, conveyor belts and gift piles that drop loot. Gift Launcher special.',
  island: 'Beaches, palm trees and shallow water that slows you down. Find the dock and the lighthouse.',
  city: 'Wide streets, tall flat-roofed buildings, wrecked cars for cover and a subway entrance.',
  volcano: 'Dark rock, glowing cracks and falling ash. Lava pools burn you, so stay out of them.',
  gingerbread: 'Gingerbread houses, frosting roads, gumdrop bushes and candy chests. Snowball Launcher special.',
};
// A gentle colour grade per map, laid over the world: warm sun, cold snow, smoky city dusk, volcanic glow.
const MAP_LIGHTING = {
  forest: { color: '#ffe3a0', alpha: 0.22, mode: 'soft-light' },
  desert: { color: '#ffb866', alpha: 0.24, mode: 'soft-light' },
  village: { color: '#b9d8ff', alpha: 0.22, mode: 'soft-light' },
  workshop: { color: '#ffd2a1', alpha: 0.2, mode: 'soft-light' },
  island: { color: '#fff0a8', alpha: 0.22, mode: 'soft-light' },
  city: { color: '#b8c2ec', alpha: 0.16, mode: 'multiply' },
  volcano: { color: '#ff9b70', alpha: 0.2, mode: 'multiply' },
  gingerbread: { color: '#ffd0e4', alpha: 0.22, mode: 'soft-light' },
};
// Footstep surfaces per map: [outdoor ground, building floors].
const THEME_SURFACES = {
  forest: ['grass', 'wood'], desert: ['sand', 'wood'], village: ['snow', 'wood'], workshop: ['snow', 'metal'],
  island: ['sand', 'wood'], city: ['stone', 'metal'], volcano: ['stone', 'stone'], gingerbread: ['snow', 'wood'],
};
// Water slows, lava burns (health only, like the storm).
const HAZARDS = {
  water: { slow: 0.55 },
  lava: { dps: 10, tick: 0.5 },
};
// Existing themes get their ambient effect and roof lights from here.
MAP_THEMES.village.ambient = 'snow';
MAP_THEMES.workshop.ambient = 'snow';
MAP_THEMES.gingerbread.ambient = 'snow';
MAP_THEMES.village.roofLights = true;
MAP_THEMES.workshop.roofLights = true;

const CHARACTER_COLORS = ['#ff8a5b', '#5bc0eb', '#9bc53d', '#e55934', '#2ec4b6', '#ff6f91', '#f4a261', '#8ecae6', '#c3e88d', '#ffb4a2'];
const LIGHT_COLORS = ['#ff4d4d', '#ffd23f', '#4dd97a', '#4da6ff', '#ff7ad9'];

// Bot usernames are stitched together from these so the kill feed reads like a real lobby.
const NAME_PARTS = {
  adjectives: ['Sneaky', 'Frosty', 'Salty', 'Mighty', 'Lazy', 'Spicy', 'Silent', 'Turbo', 'Fuzzy', 'Cosmic', 'Rusty',
    'Lucky', 'Crispy', 'Wobbly', 'Grumpy', 'Sleepy', 'Shiny', 'Tiny', 'Chunky', 'Swift', 'Moody', 'Epic', 'Toasty'],
  nouns: ['Panda', 'Taco', 'Ninja', 'Moose', 'Pickle', 'Waffle', 'Yeti', 'Otter', 'Goblin', 'Noodle', 'Penguin', 'Badger',
    'Potato', 'Raccoon', 'Llama', 'Muffin', 'Walrus', 'Gecko', 'Biscuit', 'Nugget', 'Pretzel', 'Hamster', 'Cactus', 'Bean'],
  titles: ['Sniper', 'Gamer', 'Pro', 'Legend', 'Ace', 'King', 'Queen', 'Boss', 'Wizard', 'Hunter', 'Main', 'Plays'],
};

// Player colours. Locked skins unlock from lifetime stats saved in localStorage.
const SKINS = [
  { id: 'sunny', name: 'Sunny', color: '#ffd23f' },
  { id: 'mint', name: 'Mint', color: '#6ee7b7' },
  { id: 'coral', name: 'Coral', color: '#ff8a7a' },
  { id: 'sky', name: 'Sky', color: '#7cc4ff', unlock: { stat: 'matches', value: 3, text: 'Play 3 matches' } },
  { id: 'ruby', name: 'Ruby', color: '#e63946', unlock: { stat: 'totalKills', value: 10, text: 'Get 10 total kills' } },
  { id: 'candy', name: 'Candy Cane', color: '#ffffff', pattern: 'stripes', unlock: { stat: 'mostKills', value: 5, text: 'Get 5 kills in one match' } },
  { id: 'frost', name: 'Frostbite', color: '#bfe6ff', pattern: 'sparkle', unlock: { stat: 'wins', value: 1, text: 'Win a match' } },
  { id: 'golden', name: 'Golden', color: '#ffc531', pattern: 'sparkle', unlock: { stat: 'wins', value: 3, text: 'Win 3 matches' } },
  // These come from the shop (price) or the reward track (pass) instead of stats.
  { id: 'tangerine', name: 'Tangerine', color: '#ff9f43', owned: true, price: 400, rarity: 1 },
  { id: 'midnight', name: 'Midnight', color: '#4a4f8a', owned: true, price: 600, rarity: 2 },
  { id: 'lime', name: 'Lime', color: '#b5e655', owned: true, rarity: 1 },
  { id: 'ember', name: 'Ember', color: '#ff5a2a', pattern: 'sparkle', owned: true, rarity: 3 },
  { id: 'galaxy', name: 'Galaxy', color: '#5b3fa8', pattern: 'sparkle', owned: true, rarity: 3 },
];
