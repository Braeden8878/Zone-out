// What a character carries: a melee weapon, 5 gun slots, one throwable stack, an ammo pouch and heals.

const SLOT_COUNT = 5;
// `active` uses this value when the melee weapon is out.
const MELEE_SLOT = -1;

class Inventory {
  constructor(meleeId = 'hatchet') {
    this.weapons = new Array(SLOT_COUNT).fill(null);
    this.melee = createMeleeItem(meleeId);
    this.throwable = null;
    // Extra throwables that fit on top of each kind's stackMax (the Demolitionist's).
    this.throwCap = 0;
    // Bots carry less than players: a key of BOT_CARRY, or null for the full limits.
    this.carry = null;
    this.active = MELEE_SLOT;
    this.ammo = {};
    this.consumables = {};
    for (const type of Object.keys(AMMO_TYPES)) this.ammo[type] = 0;
    for (const id of CONSUMABLE_ORDER) this.consumables[id] = 0;
    // Self Revive Kits carried (at most one).
    this.selfRevives = 0;
  }

  // The gun in the active slot, or null when holding the melee weapon or an empty slot.
  current() {
    return this.active === MELEE_SLOT ? null : this.weapons[this.active];
  }

  // Whatever is in hand: the active gun, otherwise the melee weapon.
  held() {
    return this.current() || this.melee;
  }

  hasGun() {
    return this.weapons.some(w => w && this.hasAmmoFor(w));
  }

  gunSlots() {
    return this.carry ? BOT_CARRY[this.carry].guns : SLOT_COUNT;
  }

  ammoMax(type) {
    return this.carry ? Math.ceil(AMMO_TYPES[type].max * BOT_CARRY[this.carry].ammo) : AMMO_TYPES[type].max;
  }

  healMax(id) {
    return this.carry ? BOT_CARRY[this.carry].heals[id] : CONSUMABLES[id].stackMax;
  }

  usesAmmo(type) {
    return this.weapons.some(w => w && WEAPONS[w.weaponId].ammo === type);
  }

  freeSlot() {
    const free = this.weapons.indexOf(null);
    return free < this.gunSlots() ? free : -1;
  }

  // Returns how much could not fit.
  addAmmo(type, amount) {
    const room = this.ammoMax(type) - this.ammo[type];
    const taken = Math.max(0, Math.min(room, amount));
    this.ammo[type] += taken;
    return amount - taken;
  }

  // Adds a ground item. A weapon with no free slot replaces `replaceIndex` (the held slot by default)
  // and the old weapon comes back as `dropped`.
  add(item, replaceIndex = this.active) {
    if (item.kind === 'ammo') {
      const left = this.addAmmo(item.ammoType, item.amount);
      const amount = item.amount - left;
      return { taken: amount > 0, amount, leftover: left > 0 ? createAmmoItem(item.ammoType, left) : null };
    }
    if (item.kind === 'throwable') return this.addThrowable(item);
    if (item.kind === 'revive') {
      if (this.selfRevives >= 1) return { taken: false };
      this.selfRevives = 1;
      return { taken: true, amount: 1 };
    }
    if (item.kind === 'consumable') {
      const room = this.healMax(item.id) - this.consumables[item.id];
      const amount = Math.min(room, item.amount);
      if (amount <= 0) return { taken: false };
      this.consumables[item.id] += amount;
      const left = item.amount - amount;
      return { taken: true, amount, leftover: left > 0 ? createConsumableItem(item.id, left) : null };
    }
    const free = this.freeSlot();
    if (free >= 0) {
      this.weapons[free] = item;
      if (!this.current()) this.active = free;
      return { taken: true, amount: 1 };
    }
    // With the melee weapon out there is no held gun to swap, so the weakest one goes.
    if (replaceIndex === MELEE_SLOT) replaceIndex = weakestSlot(this);
    const dropped = this.weapons[replaceIndex];
    this.weapons[replaceIndex] = item;
    return { taken: true, amount: 1, dropped };
  }

  // Same kind and rarity stacks up; anything else swaps with what you carry.
  addThrowable(item) {
    const max = this.throwMax(item.throwId);
    const t = this.throwable;
    if (t && t.throwId === item.throwId && t.tier === item.tier) {
      const amount = Math.min(max - t.amount, item.amount);
      if (amount <= 0) return { taken: false };
      t.amount += amount;
      const left = item.amount - amount;
      return { taken: true, amount, leftover: left > 0 ? createThrowableItem(item.throwId, item.tier, left) : null };
    }
    this.throwable = { ...item, amount: Math.min(max, item.amount) };
    return { taken: true, amount: this.throwable.amount, dropped: t };
  }

  throwMax(throwId) {
    return THROWABLES[throwId].stackMax + (this.throwCap || 0);
  }

  takeThrowable() {
    const t = this.throwable;
    if (!t) return null;
    t.amount--;
    if (t.amount <= 0) this.throwable = null;
    return { throwId: t.throwId, tier: t.tier };
  }

  removeThrowable() {
    const t = this.throwable;
    this.throwable = null;
    return t;
  }

  removeWeapon(index) {
    if (index === MELEE_SLOT) return null;
    const item = this.weapons[index];
    this.weapons[index] = null;
    return item;
  }

  removeConsumable(id, amount) {
    const n = Math.min(amount, this.consumables[id]);
    this.consumables[id] -= n;
    return n > 0 ? createConsumableItem(id, n) : null;
  }

  removeAmmo(type) {
    const n = this.ammo[type];
    this.ammo[type] = 0;
    return n > 0 ? createAmmoItem(type, n) : null;
  }

  // Index of another weapon this one can merge with (same weapon, same tier, below its top tier).
  // Two Legendaries only become a Mythic while this match still has room for one (MYTHICS.maxPerMatch).
  mergePartner(index) {
    const a = this.weapons[index];
    if (!a || a.tier >= maxTierOf(a.weaponId) || isSecretItem(a)) return -1;
    if (a.tier + 1 === MYTHIC && !mythicAvailable()) return -1;
    return this.weapons.findIndex((b, i) => i !== index && b && b.weaponId === a.weaponId && b.tier === a.tier);
  }

  // Combines two matching weapons into one of the next tier. Returns the slot it ends up in.
  merge(index) {
    const partner = this.mergePartner(index);
    if (partner < 0) return -1;
    const a = this.weapons[index];
    const b = this.weapons[partner];
    const merged = createWeaponItem(a.weaponId, a.tier + 1);
    // A merged Mythic carries its own charges, which can't be refilled from the ammo pouch.
    if (merged.tier === MYTHIC) {
      merged.reserve = MYTHICS.mergeCharges[a.weaponId] || 0;
      claimMythic();
    }
    const loaded = a.ammoInMag + b.ammoInMag;
    merged.ammoInMag = Math.min(loaded, merged.ammoInMag);
    this.addAmmo(WEAPONS[a.weaponId].ammo, loaded - merged.ammoInMag);
    const target = Math.min(index, partner);
    this.weapons[index] = null;
    this.weapons[partner] = null;
    this.weapons[target] = merged;
    if (!this.current()) this.active = target;
    return target;
  }

  // Merges every possible pair. Bots use this right after picking something up.
  autoMerge() {
    let merged = false;
    for (let i = 0; i < SLOT_COUNT; i++) {
      if (this.mergePartner(i) >= 0) {
        this.merge(i);
        merged = true;
        i = -1;
      }
    }
    return merged;
  }

  // Spare ammo for a gun: the shared pouch, or the gun's own charges for Mythic weapons.
  spareAmmo(item) {
    return hasOwnCharges(item) ? item.reserve : this.ammo[WEAPONS[item.weaponId].ammo];
  }

  useSpareAmmo(item, amount) {
    if (hasOwnCharges(item)) item.reserve -= amount;
    else this.ammo[WEAPONS[item.weaponId].ammo] -= amount;
  }

  hasAmmoFor(item) {
    return item.ammoInMag > 0 || this.spareAmmo(item) > 0;
  }

  gearScore() {
    return this.weapons.reduce((sum, w) => sum + (w && this.hasAmmoFor(w) ? 2 + w.tier * 1.5 : 0), 0);
  }

  // The heal that makes the most sense right now, or null if nothing would help.
  // `owner` (optional) is who carries it: Scouts and Tanks hold a different amount (healCapOf).
  bestHeal(health, shield, owner = null) {
    const has = id => this.consumables[id] > 0;
    const helps = id => (CONSUMABLES[id].stat === 'health' ? health : shield) < healCapOf(owner, CONSUMABLES[id]);
    const order = [];
    if (health < 50) order.push('medkit', 'bandage');
    order.push('shieldSmall', 'shieldBig', 'bandage', 'medkit');
    return order.find(id => has(id) && helps(id)) || null;
  }
}
