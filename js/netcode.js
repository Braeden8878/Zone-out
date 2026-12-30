// Online play: how the server's match is packed into small update messages and unpacked again
// in each browser. The server and the browser both load this file.
//
// The world is split into collections (every array of objects on it: characters, items, bullets,
// chests, ...) and globals (everything else that isn't skipped: the zone, the boss, the flight, ...).
// Every object in a collection gets a numeric id. Each update only carries what changed since the
// one before: new objects in full, changed fields of existing ones, and the new order of a collection
// when something was added or removed. Objects that are part of a collection are sent as references
// ({$r: [collection, id]}) wherever else they appear, so `bullet.owner` is still the same character
// object in the browser. Objects from the config tables (a weapon's stats, a map theme) are sent by
// name ({$S: 'WEAPONS.rifle'}).

const NET = {
  protocol: 3,
  // Server updates per second. 20 keeps a whole match inside a free hosting plan's small CPU share.
  tickRate: 20,
  // How far behind the server other players are drawn, so there is nearly always a newer update to
  // blend towards. Each browser picks its own value from this range by how unevenly its updates
  // arrive (see pickDelay in online.js).
  minDelay: 0.09,
  maxDelay: 0.35,
  // Effects and positional sounds further than this from a player's view are not sent to them.
  eventRange: 2200,
  soundRange: 4200,
  // Bigger mistakes than this in the predicted position snap instead of sliding.
  snapDistance: 220,
  // Bots further than this from every player (and every camera) are simulated and sent less often.
  nearRange: 1500,
  // Seconds of a player's movement the server saves up while their connection stalls.
  maxHeld: 1,
  defaultPort: 8080,
};

// World fields the browser never needs, or keeps for itself.
const NET_SKIP_WORLD = new Set([
  'settings', 'best', 'camera', 'menus', 'spectateBar', 'state', 'demo', 'map', 'theme', 'effects', 'explosions',
  'toasts', 'banner', 'elimBanner', 'hitMarker', 'hurtFlash', 'slowMo', 'timeScale', 'zoomPunch', 'hud', 'demoCam',
  'stormTick', 'hazardTick', 'pendingDamage', 'damageFlushTimer', 'matchStats', 'seenMythic', 'endTimer', 'lastLocation',
  'interactable', 'rotationClaims', 'itemBuckets', 'charBuckets', 'player', 'focus', 'navBudget', 'playerBuilding',
  'playerSite', 'reviveTarget', 'quests', 'streakShown', 'teamThreats', 'mythicCheck', 'spectateHint', 'ctx', 'nobody',
  'humans', 'humanTeams', 'net', 'server', 'feedback', 'shared', 'forceMode', 'forceBoss', 'forceModifier', 'canvas',
  'ctx2d', 'lastThemeId', 'matchToken', 'fps', 'frameCount', 'fpsTimer', 'lastTime', 'lastFrameAt', 'dpr', 'width', 'height',
  'showBigMap', 'difficulty', 'noises', 'modifierAnnounced', 'endgameAnnounced', 'online', 'dev', 'devFlags',
  'updateFocus', 'createCharacters', 'checkMatchEnd', 'toast', 'showBanner', 'trackProgress', 'trackChest',
  'flushDamage', 'aiBudget', 'time', 'ended', 'endTimer', 'winnerTeam', 'withCtx', 'say', 'sayTo', 'updateFocus',
  'announceLocation', 'abilityLog', 'trapperLogged', 'rebootTarget', 'botStuckEvents',
]);

// Fields of objects in a collection that are never sent: bot brains, and bookkeeping the
// browser either doesn't need or works out itself.
const NET_SKIP_FIELDS = {
  // Speed, lean and the walk cycle are worked out in the browser from how a character moves.
  characters: new Set(['brain', 'vx', 'vy', 'lean', 'walkPhase', 'stepCount', 'reloadCue', 'lastShotPressed', 'spinDownPlayed', 'burstTimer',
    'swingHitDone', 'kbx', 'kby', 'fireCooldown', 'switchTimer', 'slotChangeTime', 'triggerHeld', 'netId', 'net',
    'input', 'humanId', 'aimDist', 'lastNoise', 'ability', 'lastCombat', 'lastFire',
    // Dev cheats are nobody else's business, and the browser keeps its own hotbar animation.
    'devGod', 'devAmmo', 'devSpeed', 'netSlot', 'slotChangeTime', 'netFar', 'netTurn', 'netMoved']),
  bullets: new Set(['hitSet']),
  items: new Set(['claim']),
  lootBoxes: new Set(['claim']),
};

// Shots your own browser shows the moment you fire (see predictShot in online.js): plain bullets
// from guns with no bow draw, spin-up or burst, and no Mythics. Everything else waits for the
// server, which skips sending your own predicted shots' flashes and sounds back to you.
function netPredictsShot(item) {
  if (!item || item.kind !== 'weapon' || item.tier === MYTHIC || !WEAPONS[item.weaponId]) return false;
  const stats = getWeaponStats(item.weaponId, item.tier);
  return (stats.projectile || 'bullet') === 'bullet' && !stats.drawTime && !stats.spinUp && !stats.burst;
}

// Fields only sent when an object first appears; the browser moves them on its own after that.
const NET_SPAWN_ONLY = {
  bullets: new Set(['x', 'y', 'travelled', 'trail', 'spin']),
};

// Big collections are checked in a rota: each update looks at every object's `hot` fields (plain
// numbers and flags that change all the time) but only every `every`-th object in full. New and
// removed objects always go out at once. `everyBot` is used instead of `every` for bots. With
// `moving`, the hot fields are only checked while the object moves (and once more as it stops).
// With `check`, the whole collection is only looked at every that many updates.
const NET_ROTA = {
  characters: {
    every: 2,
    everyBot: 8,
    everyFar: 24,
    hot: ['x', 'y', 'aim', 'health', 'shield', 'alive', 'recoil', 'squash', 'altitude', 'dropState',
      'diving', 'charge', 'charging', 'spin', 'spinAngle', 'swingTime', 'reloadTimer', 'aimingThrow', 'lastHurt', 'kills'],
  },
  items: { every: 40, hot: ['x', 'y'], moving: true },
  chests: { every: 30, hot: ['opened'], check: 3 },
  // Bullets fly themselves in the browser; only a bounce changes their course.
  bullets: { every: 10, hot: ['vx', 'vy'] },
  // Broken walls and opened doors only change through these fields.
  mapChanges: { every: 30, hot: ['hp', 'dead', 'hit', 'open'], check: 2 },
};

// World fields (not collections) checked only every so many updates. Anything else: every update.
const NET_GLOBAL_EVERY = { zone: 6, ultimate: 6, matchEvents: 3, teamPlacement: 3, squad: 15, modifier: 15, teamCount: 15 };

// Collections whose objects can be referred to from elsewhere (and from effects and sounds).
const NET_REF_COLLECTIONS = ['characters', 'chests', 'lootBoxes', 'items', 'supplyDrops', 'ultimateDrops'];

// The config tables objects can be sent by name from.
function netTables() {
  return {
    AMMO_TYPES, BOSS, BOT_TYPES, CONFIG, CONSUMABLES, DIFFICULTIES, HIGH_LOOT, LOOT_BOX, MAP_THEMES, MATCH_EVENTS,
    MATCH_MODIFIERS, MELEE, MYTHICS, RARITIES, SQUAD_MODES, SQUADS, THROWABLES, WEAPONS, ULTIMATE_DROP, SUPPLY_DROP,
    ZONE_PHASES, HAZARDS, SKINS, COSMETICS,
  };
}

// The classes whose objects keep their methods in the browser.
function netClass(name) {
  switch (name) {
    case 'Character': return Character;
    case 'Inventory': return Inventory;
    case 'Zone': return Zone;
    default: return null;
  }
}

let netStaticCache = null;

// Every object reachable a few levels into the config tables, by its path.
function netStatics() {
  if (netStaticCache) return netStaticCache;
  const byObject = new Map();
  const byPath = new Map();
  const walk = (value, path, depth) => {
    if (!value || typeof value !== 'object' || byObject.has(value)) return;
    byObject.set(value, path);
    byPath.set(path, value);
    if (depth >= 3) return;
    for (const key of Object.keys(value)) walk(value[key], `${path}.${key}`, depth + 1);
  };
  const tables = netTables();
  for (const name of Object.keys(tables)) walk(tables[name], name, 0);
  netStaticCache = { byObject, byPath };
  return netStaticCache;
}

// Big numbers (positions) to one decimal, small ones (angles, timers) to two.
function netRound(v) {
  if (!Number.isFinite(v)) return v === Infinity ? 1e12 : v === -Infinity ? -1e12 : 0;
  return v >= 100 || v <= -100 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100;
}

// ---- Packing (server) ----

const BOSS_REF = ['boss', 0];

class NetEncoder {
  constructor(world) {
    this.world = world;
    // Each object's id (and its reference, see buildRefs) is kept on the object itself under a
    // hidden key: much cheaper than a lookup table for the ~700 objects checked every update.
    this.idKey = Symbol('netId');
    this.refKey = Symbol('netRef');
    this.nextId = 1;
    // Per collection: the last order sent, and per object id the last value sent for each field.
    this.sent = new Map();
    this.globals = new Map();
    this.members = new Map();
    this.tick = 0;
  }

  id(obj) {
    let id = obj[this.idKey];
    if (!id) {
      id = this.nextId++;
      // Not enumerable, so copies made with {...obj} or Object.assign don't share the id.
      Object.defineProperty(obj, this.idKey, { value: id, writable: true });
    }
    return id;
  }

  // The world's own field names hardly ever change, so they're only listed again now and then.
  keys() {
    if (!this.worldKeys || this.tick % 20 === 0) this.worldKeys = Object.keys(this.world).filter(key => !NET_SKIP_WORLD.has(key));
    return this.worldKeys;
  }

  collections() {
    const out = [];
    for (const key of this.keys()) {
      const v = this.world[key];
      if (Array.isArray(v) && (v.length === 0 || (v[0] && typeof v[0] === 'object' && !Array.isArray(v[0])))) out.push(key);
    }
    return out;
  }

  // Notices which collections gained, lost or reordered objects, and marks the ones that can be
  // referred to. Most updates change almost nothing, so this only compares.
  checkMembers(collections) {
    for (const name of collections) {
      const list = this.world[name];
      let m = this.members.get(name);
      if (!m) {
        m = { list: [], ids: [], version: 0 };
        this.members.set(name, m);
      }
      let same = m.list.length === list.length;
      for (let i = 0; same && i < list.length; i++) same = m.list[i] === list[i];
      if (same) continue;
      if (NET_REF_COLLECTIONS.includes(name)) {
        const now = new Set(list);
        for (const obj of m.list) if (!now.has(obj)) obj[this.refKey] = null;
        for (const obj of list) {
          if (obj[this.refKey]) continue;
          Object.defineProperty(obj, this.refKey, { value: [name, this.id(obj)], writable: true, configurable: true });
        }
      }
      m.list = list.slice();
      m.ids = list.map(obj => this.id(obj));
      m.version++;
    }
  }

  // Turns any value into plain JSON. `top` is the object being packed itself, which is never
  // turned into a reference to itself.
  value(v, top = null, depth = 0) {
    if (v === null || v === undefined) return null;
    const type = typeof v;
    if (type === 'number') return netRound(v);
    if (type === 'string' || type === 'boolean') return v;
    if (type !== 'object' || depth > 7) return undefined;
    if (v !== top) {
      const ref = v === this.world.boss ? BOSS_REF : v[this.refKey];
      if (ref) return { $r: ref };
      const path = netStatics().byObject.get(v);
      if (path) return { $S: path };
    }
    if (Array.isArray(v)) return v.map(x => {
      const e = this.value(x, null, depth + 1);
      return e === undefined ? null : e;
    });
    if (v instanceof Map) return { $m: [...v].map(([k, x]) => [this.value(k, null, depth + 1), this.value(x, null, depth + 1)]) };
    if (v instanceof Set) return { $s: [...v].map(x => this.value(x, null, depth + 1)) };
    if (v instanceof WeakMap || v instanceof WeakSet) return undefined;
    // The dev-only Minigun Sniper goes out as the gun it passes for. Its holder learns what it
    // really is from a message only they get (see collect in server/world.js).
    if (v.kind === 'weapon' && isSecretItem(v)) v = publicItem(v);
    const out = {};
    const cls = v.constructor && v.constructor.name;
    if (cls && cls !== 'Object' && netClass(cls)) out.$k = cls;
    for (const key of Object.keys(v)) {
      const e = this.value(v[key], null, depth + 1);
      if (e !== undefined) out[key] = e;
    }
    return out;
  }

  // The fields of one object in a collection, packed.
  fields(name, obj) {
    const skip = NET_SKIP_FIELDS[name];
    const out = {};
    for (const key of Object.keys(obj)) {
      if (skip && skip.has(key)) continue;
      const e = this.value(obj[key], obj, 1);
      if (e !== undefined) out[key] = e;
    }
    const cls = obj.constructor && obj.constructor.name;
    if (cls && cls !== 'Object' && netClass(cls)) out.$k = cls;
    // Bullets from the dev-only Minigun Sniper look like the gun's it passes for.
    if (typeof obj.weaponId === 'string' && WEAPONS[obj.weaponId] && WEAPONS[obj.weaponId].secret) {
      out.weaponId = publicWeaponId(obj.weaponId);
      out.tier = MYTHIC - 1;
    }
    return out;
  }

  // Everything that changed since the last call. With `full`, everything, without touching what
  // the regular updates have sent (for someone joining or rejoining mid-match).
  encode(full = false) {
    if (!full) this.tick++;
    const collections = this.collections();
    this.checkMembers(collections);
    const msg = { c: {}, g: {} };
    for (const name of collections) {
      const list = this.world[name];
      let state = this.sent.get(name);
      if (!state) {
        state = { ids: [], objects: new Map(), moving: new Set(), version: -1 };
        this.sent.set(name, state);
      }
      const { ids, version } = this.members.get(name);
      const same = state.version === version;
      if (!full && same && (!list.length || (NET_ROTA[name] && this.tick % (NET_ROTA[name].check || 1)))) continue;
      const part = {};
      if (full) part.o = ids;
      else if (!same) {
        // Usually some objects went and new ones were added at the end: just say which.
        const now = new Set(ids);
        const before = new Set(state.ids);
        const removed = state.ids.filter(id => !now.has(id));
        const kept = state.ids.filter(id => now.has(id));
        const added = ids.slice(kept.length);
        if (kept.every((id, k) => ids[k] === id) && added.every(id => !before.has(id))) {
          if (removed.length) part.r = removed;
          if (added.length) part.a = added;
        } else {
          part.o = ids;
        }
      }
      const spawnOnly = NET_SPAWN_ONLY[name];
      const rota = NET_ROTA[name];
      // Same objects as last time: update the record in place instead of building a new one.
      const sameOrder = !full && same;
      const seen = sameOrder ? state.objects : new Map();
      for (let i = 0; i < list.length; i++) {
        const id = ids[i];
        const obj = list[i];
        // Items lying still, when it isn't their turn: nothing to look at.
        if (sameOrder && rota && rota.moving && !obj.vx && !obj.vy && (id + this.tick) % rota.every !== 0 && !state.moving.has(id)) continue;
        const last = state.objects.get(id);
        // Not this object's turn: just its hot fields (less often for bots nobody is near).
        const every = rota && (rota.everyBot && obj.humanId === undefined ? (obj.netFar ? rota.everyFar : rota.everyBot) : rota.every);
        if (!full && last && rota && (id + Math.floor(this.tick / (rota.check || 1))) % every !== 0) {
          if (rota.moving) {
            const moving = !!(obj.vx || obj.vy);
            const was = state.moving.has(id);
            if (!moving && !was) {
              if (!sameOrder) seen.set(id, last);
              continue;
            }
            if (moving) state.moving.add(id);
            else state.moving.delete(id);
          }
          // A bot nobody is near, between its turns (see world.js).
          if (obj.netFar && !obj.netMoved) {
            if (!sameOrder) seen.set(id, last);
            continue;
          }
          let changed = null;
          const hot = rota.hot;
          for (let h = 0; h < hot.length; h++) {
            const key = hot[h];
            let v = obj[key];
            if (typeof v === 'number') v = netRound(v);
            else if (v === undefined) v = null;
            else if (typeof v === 'object' && v !== null) continue;
            if (last[key] !== v) {
              (changed || (changed = {}))[key] = v;
              last[key] = v;
            }
          }
          if (obj.netMoved) obj.netMoved = false;
          if (changed) (part.u || (part.u = {}))[id] = changed;
          if (!sameOrder) seen.set(id, last);
          continue;
        }
        const fields = this.fields(name, list[i]);
        const strings = {};
        for (const key of Object.keys(fields)) {
          const f = fields[key];
          strings[key] = typeof f === 'object' && f !== null ? JSON.stringify(f) : f;
        }
        if (full || !last) {
          (part.n || (part.n = {}))[id] = fields;
        } else {
          let changed = null;
          for (const key of Object.keys(strings)) {
            if (spawnOnly && spawnOnly.has(key)) continue;
            if (last[key] !== strings[key]) (changed || (changed = {}))[key] = fields[key];
          }
          for (const key of Object.keys(last)) {
            if (!(key in strings)) (changed || (changed = {}))[key] = null;
          }
          if (changed) (part.u || (part.u = {}))[id] = changed;
        }
        seen.set(id, strings);
      }
      if (!full) {
        state.ids = ids;
        state.version = version;
        state.objects = seen;
      }
      if (part.o || part.r || part.a || part.n || part.u) msg.c[name] = part;
    }
    for (const key of this.keys()) {
      if (collections.includes(key)) continue;
      const v = this.world[key];
      if (typeof v === 'function') continue;
      if (!full && this.globals.has(key) && this.tick % (NET_GLOBAL_EVERY[key] || 1) !== 0) continue;
      const e = this.value(v, v, 0);
      if (e === undefined) continue;
      const s = JSON.stringify(e);
      if (full || this.globals.get(key) !== s) msg.g[key] = e;
      if (!full) this.globals.set(key, s);
    }
    return msg;
  }

  // Arguments of an effect or sound call: characters and chests by reference, the rest by value.
  args(list) {
    return list.map(a => {
      const e = this.value(a, null, 1);
      return e === undefined ? null : e;
    });
  }
}

// ---- Unpacking (browser) ----

class NetDecoder {
  constructor(world) {
    this.world = world;
    this.maps = new Map();
  }

  map(name) {
    let m = this.maps.get(name);
    if (!m) {
      m = new Map();
      this.maps.set(name, m);
    }
    return m;
  }

  ref(name, id) {
    if (name === 'boss') return this.world.boss || null;
    return this.map(name).get(id) || null;
  }

  value(v) {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(x => this.value(x));
    if (v.$r) return this.ref(v.$r[0], v.$r[1]);
    if (v.$S) return netStatics().byPath.get(v.$S) || null;
    if (v.$m) return new Map(v.$m.map(([k, x]) => [this.value(k), this.value(x)]));
    if (v.$s) return new Set(v.$s.map(x => this.value(x)));
    const cls = v.$k && netClass(v.$k);
    const out = cls ? Object.create(cls.prototype) : {};
    for (const key of Object.keys(v)) {
      if (key !== '$k') out[key] = this.value(v[key]);
    }
    return out;
  }

  // Applies one update. Returns the collections whose membership changed.
  apply(msg) {
    const changed = new Set();
    const world = this.world;
    // New objects first, so references inside this same update can find them.
    for (const name of Object.keys(msg.c)) {
      const part = msg.c[name];
      if (!part.n) continue;
      const m = this.map(name);
      for (const id of Object.keys(part.n)) {
        const fields = part.n[id];
        if (m.has(Number(id))) continue;
        const cls = fields.$k && netClass(fields.$k);
        const obj = cls ? Object.create(cls.prototype) : {};
        obj.netId = Number(id);
        m.set(Number(id), obj);
      }
    }
    for (const name of Object.keys(msg.c)) {
      const part = msg.c[name];
      const m = this.map(name);
      for (const group of [part.n, part.u]) {
        if (!group) continue;
        for (const id of Object.keys(group)) {
          const obj = m.get(Number(id));
          if (!obj) continue;
          const fields = group[id];
          for (const key of Object.keys(fields)) {
            if (key === '$k') continue;
            obj[key] = this.value(fields[key]);
          }
        }
      }
      if (part.o) {
        const list = part.o.map(id => m.get(id)).filter(Boolean);
        const keep = new Set(part.o);
        for (const id of [...m.keys()]) if (!keep.has(id)) m.delete(id);
        world[name] = list;
        changed.add(name);
      } else if (part.r || part.a) {
        let list = world[name] || [];
        if (part.r) {
          const gone = new Set(part.r);
          for (const id of part.r) m.delete(id);
          list = list.filter(o => !gone.has(o.netId));
        }
        // Someone who joined from a full state already has these.
        if (part.a) {
          const have = new Set(list.map(o => o.netId));
          list = list.concat(part.a.filter(id => !have.has(id)).map(id => m.get(id)).filter(Boolean));
        }
        world[name] = list;
        changed.add(name);
      }
    }
    for (const key of Object.keys(msg.g)) {
      const v = msg.g[key];
      const current = world[key];
      // Plain objects (the boss, the flight) are updated in place, so anything holding on to
      // them (and the boss's own methods) stays valid.
      if (current && typeof current === 'object' && !Array.isArray(current) && !(current instanceof Map) &&
          v && typeof v === 'object' && !Array.isArray(v) && !v.$r && !v.$S && !v.$m && !v.$s &&
          (current.constructor === Object || (v.$k && current.constructor && current.constructor.name === v.$k))) {
        for (const k of Object.keys(v)) if (k !== '$k') current[k] = this.value(v[k]);
      } else {
        world[key] = this.value(v);
      }
    }
    return changed;
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { NET };
