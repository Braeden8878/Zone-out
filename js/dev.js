// Dev controls: cheats for messing around, behind a password. The same rules run in single player
// (in the browser) and online (on the server, see server/world.js).
//
// Single player checks the password against DEV.passwordHash in config.js: a salted SHA-256 hash,
// never the password itself. Online, the server checks it against the ZONE_OUT_DEV_PASSWORD
// environment variable, so the password never appears in the game's files at all.
//
// The cheat flags (devGod, devAmmo, devSpeed) live on the character but are never sent to other
// players (see NET_SKIP_FIELDS in netcode.js), so nobody else can tell they're on.

// ---- Password hashing ----

// SHA-256 of a string, as hex. Written out here (rather than crypto.subtle) so it also works when
// the game is opened straight from the file.
function sha256Hex(text) {
  const bytes = [];
  for (const ch of unescape(encodeURIComponent(text))) bytes.push(ch.charCodeAt(0));
  const bitLength = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bitLength >>> (i * 8)) & 0xff);
  const k = [];
  const h = [];
  let n = 2;
  const frac = x => ((x - Math.floor(x)) * 0x100000000) | 0;
  while (k.length < 64) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
    if (prime) {
      if (h.length < 8) h.push(frac(Math.pow(n, 1 / 2)));
      k.push(frac(Math.pow(n, 1 / 3)));
    }
    n++;
  }
  const w = new Array(64);
  const rot = (x, r) => (x >>> r) | (x << (32 - r));
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = (bytes[off + i * 4] << 24) | (bytes[off + i * 4 + 1] << 16) | (bytes[off + i * 4 + 2] << 8) | bytes[off + i * 4 + 3];
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + k[i] + w[i]) | 0;
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    h[0] = (h[0] + a) | 0;
    h[1] = (h[1] + b) | 0;
    h[2] = (h[2] + c) | 0;
    h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0;
    h[5] = (h[5] + f) | 0;
    h[6] = (h[6] + g) | 0;
    h[7] = (h[7] + hh) | 0;
  }
  return h.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
}

// The stored form of a password: salted and hashed many times over, so it's slow to guess.
function devPasswordHash(password) {
  let out = `${DEV.salt}:${password}`;
  for (let i = 0; i < DEV.hashRounds; i++) out = sha256Hex(`${DEV.salt}:${out}`);
  return out;
}

function devPasswordMatches(password) {
  return typeof password === 'string' && password.length > 0 && devPasswordHash(password) === DEV.passwordHash;
}

// ---- The cheats ----

// Infinite ammo: full magazines, full ammo and a few throwables, every frame.
function devRefill(ch) {
  for (const w of ch.inventory.weapons) {
    if (!w) continue;
    w.ammoInMag = getWeaponStats(w.weaponId, w.tier).mag;
    if (w.reserve !== undefined) w.reserve = Math.max(w.reserve, WEAPONS[w.weaponId].reserve || 0);
    if (w.charges !== undefined) w.charges = Math.max(w.charges, 1);
  }
  for (const type of Object.keys(AMMO_TYPES)) ch.inventory.ammo[type] = AMMO_TYPES[type].max;
  if (ch.inventory.throwable) ch.inventory.throwable.amount = Math.max(ch.inventory.throwable.amount, 3);
}

// Every frame, after the game has run: infinite ammo, and god mode keeps you topped up.
function devStep(world, ch) {
  if (!ch || !ch.alive) return;
  if (ch.devAmmo) devRefill(ch);
  if (ch.devGod) {
    ch.health = Math.max(ch.health, maxHealthOf(ch));
    if (ch.downed) finishRevive(world, ch, ch);
  }
}

// Speed boost: stretches the move a character just made (from x, y) by DEV.speedBoost.
function devBoostMove(world, ch, x, y) {
  if (!ch.devSpeed || !ch.isGrounded() || ch.downed) return;
  const body = { x: x + (ch.x - x) * DEV.speedBoost, y: y + (ch.y - y) * DEV.speedBoost };
  resolveCollisions(world.map, body, ch.radius);
  ch.x = clamp(body.x, 0, world.map.size);
  ch.y = clamp(body.y, 0, world.map.size);
}

// ---- Spawning ----

// Who a dev command is for: you, or a living teammate picked by name.
function devTarget(world, ch, name) {
  if (!name) return ch;
  return world.characters.find(c => c !== ch && c.alive && c.team === ch.team && c.name === name) || null;
}

// A spot for a spawn: where you clicked the map, or a little in front of you.
function devSpot(world, ch, cmd, ahead) {
  const size = world.map.size;
  const clicked = Number.isFinite(cmd.x) && Number.isFinite(cmd.y);
  const x = clicked ? cmd.x : ch.x + Math.cos(ch.aim) * ahead;
  const y = clicked ? cmd.y : ch.y + Math.sin(ch.aim) * ahead;
  return nearestWalkable(world.map, clamp(x, 60, size - 60), clamp(y, 60, size - 60));
}

// Spawns and announcements should reach everyone, not just the dev (see asEveryone in server/world.js).
function devForEveryone(world, fn) {
  return world.asEveryone ? world.asEveryone(fn) : fn();
}

// The rarities each item comes in. Heals, shields and ammo have none (null).
function devTiers(kind, id) {
  if (kind === 'weapon') {
    const w = WEAPONS[id];
    const out = [];
    for (let t = w.minTier; t <= maxTierOf(id); t++) out.push(t);
    return out;
  }
  if (kind === 'throwable') return [0, 1, 2, 3, 4];
  return null;
}

const devHas = (table, id) => typeof id === 'string' && Object.prototype.hasOwnProperty.call(table, id);

// A fresh item from a dev "give": { kind, id, tier }. Null for anything unknown.
function devMakeItem(cmd) {
  const id = cmd.id;
  if (cmd.kind === 'weapon' && devHas(WEAPONS, id)) {
    const tiers = devTiers('weapon', id);
    const tier = clamp(Math.round(Number(cmd.tier) || 0), tiers[0], tiers[tiers.length - 1]);
    return createWeaponItem(id, tier);
  }
  if (cmd.kind === 'throwable' && devHas(THROWABLES, id)) {
    return createThrowableItem(id, clamp(Math.round(Number(cmd.tier) || 0), 0, MYTHIC - 1), THROWABLES[id].stackMax);
  }
  if (cmd.kind === 'consumable' && devHas(CONSUMABLES, id)) return createConsumableItem(id, CONSUMABLES[id].stackMax);
  if (cmd.kind === 'ammo' && devHas(AMMO_TYPES, id)) return createAmmoItem(id, AMMO_TYPES[id].max);
  if (cmd.kind === 'revive' && id === 'selfRevive') return createSelfReviveItem();
  return null;
}

// Puts an item straight into someone's inventory. Whatever doesn't fit drops at their feet.
// Returns false when nothing was given.
function devGiveItem(world, target, item) {
  const inv = target.inventory;
  let left = null;
  if (item.kind === 'weapon') {
    if (inv.freeSlot() >= 0) inv.add(item);
    else left = item;
  } else if (item.kind === 'throwable') {
    const t = inv.throwable;
    if (t && (t.throwId !== item.throwId || t.tier !== item.tier)) left = item;
    else {
      const res = inv.addThrowable(item);
      left = res.taken ? res.leftover || null : item;
    }
  } else {
    const res = inv.add(item);
    left = res.taken ? res.leftover || null : item;
  }
  // The secret Minigun Sniper can't go on the ground, so with no free slot it isn't given at all.
  if (left && isSecretItem(left)) return false;
  if (left && target.isGrounded()) spawnGroundItem(world, left, target.x, target.y, true);
  return true;
}

function devGive(world, ch, cmd) {
  const target = devTarget(world, ch, cmd.to);
  const item = devMakeItem(cmd);
  if (!target || !item || !target.alive) return false;
  if (isSecretItem(item)) {
    if (target !== ch) {
      world.toast(`The ${WEAPONS[item.weaponId].name} is yours only. It can't be given to teammates.`, '#ff8a8a');
      return false;
    }
    if (ch.inventory.freeSlot() < 0) {
      world.toast('Free up a weapon slot for it first.', '#ff8a8a');
      return false;
    }
  }
  if (!devGiveItem(world, target, item)) return false;
  world.toast(target === ch ? itemName(item) : `${itemName(item)} for ${target.name}`, itemColor(item), item);
  return true;
}

// Quick buttons: full health and shield, full ammo, and a stack of grenades and heals.
function devQuick(world, ch, cmd) {
  const target = devTarget(world, ch, cmd.to);
  if (!target || !target.alive) return false;
  const inv = target.inventory;
  if (cmd.op === 'heal') {
    if (target.downed) finishRevive(world, target, ch);
    target.health = maxHealthOf(target);
    target.shield = maxShieldOf(target);
  } else if (cmd.op === 'maxAmmo') {
    devRefill(target);
  } else if (cmd.op === 'stack') {
    for (const id of CONSUMABLE_ORDER) inv.consumables[id] = CONSUMABLES[id].stackMax;
    const t = inv.throwable;
    const most = inv.throwMax('frag');
    if (t && t.throwId === 'frag') t.amount = most;
    else devGiveItem(world, target, createThrowableItem('frag', 4, most));
  }
  if (target !== ch) world.toast(`Done for ${target.name}`, '#7ee081');
  return true;
}

// One dev command: { op, ... }. Returns false for anything it doesn't understand.
function runDevCommand(world, ch, cmd) {
  if (!ch || !cmd || typeof cmd.op !== 'string') return false;
  switch (cmd.op) {
    case 'god':
      ch.devGod = !!cmd.on;
      return true;
    case 'ammo':
      ch.devAmmo = !!cmd.on;
      return true;
    case 'speed':
      ch.devSpeed = !!cmd.on;
      return true;
    case 'give':
      // (Older panels sent just a weapon id.)
      if (!cmd.kind && cmd.weaponId) return devGive(world, ch, { kind: 'weapon', id: cmd.weaponId, tier: cmd.tier, to: cmd.to });
      return devGive(world, ch, cmd);
    case 'heal':
    case 'maxAmmo':
    case 'stack':
      return devQuick(world, ch, cmd);
    case 'teleport': {
      if (!ch.alive) return false;
      const size = world.map.size;
      const spot = nearestWalkable(world.map, clamp(Number(cmd.x) || 0, 40, size - 40), clamp(Number(cmd.y) || 0, 40, size - 40));
      if (ch.dropState) {
        ch.dropState = null;
        ch.altitude = 0;
        ch.landedTime = world.time;
      }
      ch.x = spot.x;
      ch.y = spot.y;
      ch.vx = ch.vy = 0;
      return true;
    }
    case 'supply': {
      // A normal bonus supply drop, landing next to you (or where you clicked).
      const spot = devSpot(world, ch, cmd, 160);
      devForEveryone(world, () => spawnSupplyDrop(world, true));
      const drop = world.supplyDrops[world.supplyDrops.length - 1];
      if (drop) {
        drop.x = spot.x;
        drop.y = spot.y;
      }
      return true;
    }
    case 'ultimate': {
      // An extra Ultimate Supply Drop with the usual warning for everyone. It doesn't use up the
      // match's Ultimate drops or its Mythic limit.
      const spot = devSpot(world, ch, cmd, 260);
      devForEveryone(world, () => spawnUltimateDrop(world, spot));
      return true;
    }
    case 'boss': {
      // This map's boss, in any mode: a fresh one, woken up right away near you (or where you clicked).
      const spot = devSpot(world, ch, cmd, 420);
      const old = world.boss;
      if (!old || !old.alive || old.awake) world.boss = createBoss(world);
      if (!world.bossShots) world.bossShots = [];
      if (!world.bossPools) world.bossPools = [];
      devForEveryone(world, () => wakeBoss(world, spot));
      return true;
    }
    case 'eliminateSelf':
      if (!ch.alive) return false;
      ch.devGod = false;
      eliminate(world, ch, null, 'Storm');
      return true;
    case 'killBots':
      // Every bot that isn't on your team. They go out like storm eliminations.
      for (const c of world.characters) {
        if (c.alive && !c.isPlayer && c.team !== ch.team) eliminate(world, c, null, 'Storm');
      }
      return true;
    default:
      return false;
  }
}
