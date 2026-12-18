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
    ch.health = Math.max(ch.health, CONFIG.maxHealth);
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
    case 'give': {
      if (!WEAPONS[cmd.weaponId] || !ch.alive) return false;
      const tier = clamp(Math.round(Number(cmd.tier) || 0), 0, RARITIES.length - 1);
      const item = createWeaponItem(cmd.weaponId, Math.min(tier, maxTierOf(cmd.weaponId)));
      // Straight into a free slot, or swapped for the held weapon (which drops at your feet).
      const res = ch.inventory.add(item);
      if (res.dropped && ch.isGrounded()) spawnGroundItem(world, res.dropped, ch.x, ch.y, true);
      if (ch.inventory.active < 0 || !ch.inventory.weapons[ch.inventory.active]) {
        ch.inventory.active = ch.inventory.weapons.indexOf(item);
      }
      return true;
    }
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
      // A normal bonus supply drop, landing next to you.
      spawnSupplyDrop(world, true);
      const drop = world.supplyDrops[world.supplyDrops.length - 1];
      if (drop && ch.alive) {
        const spot = nearestWalkable(world.map, ch.x + 160, ch.y);
        drop.x = spot.x;
        drop.y = spot.y;
      }
      return true;
    }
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
