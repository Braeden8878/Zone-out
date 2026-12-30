// Item creation, loot rolls, ground items, chests and every item icon.

function createWeaponItem(weaponId, tier) {
  const item = { kind: 'weapon', weaponId, tier, ammoInMag: getWeaponStats(weaponId, tier).mag };
  if (WEAPONS[weaponId].reserve) item.reserve = WEAPONS[weaponId].reserve;
  return item;
}

// Mythic weapons (Ultimate specials and merged Mythics) carry their own charges instead of
// using the shared ammo pouch.
function hasOwnCharges(item) {
  return item.reserve !== undefined;
}

function createAmmoItem(ammoType, amount = AMMO_TYPES[ammoType].pickup) {
  return { kind: 'ammo', ammoType, amount };
}

function createConsumableItem(id, amount = CONSUMABLES[id].pickup) {
  return { kind: 'consumable', id, amount };
}

// The Self Revive Kit (SELF_REVIVE in config.js): its own item kind, always Legendary.
function createSelfReviveItem() {
  return { kind: 'revive', id: 'selfRevive', tier: SELF_REVIVE.tier, amount: 1 };
}

function createThrowableItem(throwId, tier, amount = THROWABLES[throwId].pickup) {
  return { kind: 'throwable', throwId, tier, amount };
}

function createMeleeItem(meleeId) {
  return { kind: 'melee', meleeId, tier: 0 };
}

// The highest tier a weapon can reach by merging.
function maxTierOf(weaponId) {
  const w = WEAPONS[weaponId];
  return w.mythic || w.ultimate || w.secret ? MYTHIC : MYTHIC - 1;
}

// ---- The dev-only Minigun Sniper ----
// It passes for another gun (WEAPONS.devSniper.publicAs) wherever anyone else could see it: the
// online updates (netcode.js), the gunshot sound (server/world.js) and the kill feed.

function isSecretItem(item) {
  return !!item && item.kind === 'weapon' && !!WEAPONS[item.weaponId] && !!WEAPONS[item.weaponId].secret;
}

function publicWeaponId(weaponId) {
  const w = WEAPONS[weaponId];
  return (w && w.publicAs) || weaponId;
}

// What everyone else sees: a Legendary copy of the gun it passes for.
function publicItem(item) {
  if (!isSecretItem(item)) return item;
  const weaponId = WEAPONS[item.weaponId].publicAs;
  const tier = MYTHIC - 1;
  return { kind: 'weapon', weaponId, tier, ammoInMag: Math.min(item.ammoInMag, getWeaponStats(weaponId, tier).mag) };
}

// Rarity colour; Mythic shimmers through the rainbow.
function tierColor(tier) {
  if (tier !== MYTHIC) return RARITIES[tier].color;
  return `hsl(${Math.round((performance.now() / 8) % 360)}, 95%, 62%)`;
}

// Themed specials only show up on their own map. Set at the start of every match.
let lootTheme = null;

function setLootTheme(themeId) {
  lootTheme = themeId;
}

// Weapons that can drop on this map. Ultimate weapons never show up as normal loot.
function weaponPool() {
  return Object.keys(WEAPONS).filter(id => !WEAPONS[id].ultimate && !WEAPONS[id].secret && (!WEAPONS[id].themes || WEAPONS[id].themes.includes(lootTheme)));
}

function ammoPool() {
  const used = new Set(weaponPool().map(id => WEAPONS[id].ammo));
  return Object.keys(AMMO_TYPES).filter(type => used.has(type));
}

function rollTier(tiers) {
  return weightedIndex(tiers);
}

function rollKind(kinds) {
  const keys = Object.keys(kinds);
  return keys[weightedIndex(keys.map(k => kinds[k]))];
}

// Weapons whose lowest tier is above what this source can roll (a Rare-only sniper on the floor,
// an Epic-only rocket launcher in a basic chest) are left out entirely.
function rollWeapon(tiers) {
  const top = tiers.reduce((best, w, i) => (w > 0 ? i : best), 0);
  const ids = weaponPool().filter(id => WEAPONS[id].minTier <= top);
  const boost = lootModifier === 'sniper' ? SNIPER_SHOWDOWN_WEIGHTS : {};
  const id = ids[weightedIndex(ids.map(k => WEAPONS[k].spawnWeight * (boost[k] || 1)))];
  return createWeaponItem(id, Math.min(maxTierOf(id), Math.max(WEAPONS[id].minTier, rollTier(tiers))));
}

function randomConsumable() {
  const heals = LOOT_TABLE.heals;
  return createConsumableItem(CONSUMABLE_ORDER[weightedIndex(CONSUMABLE_ORDER.map(id => heals[id]))]);
}

function randomAmmo() {
  const types = ammoPool();
  return createAmmoItem(types[weightedIndex(types.map(t => AMMO_TYPES[t].spawnWeight))]);
}

function rollThrowable(tiers) {
  const ids = Object.keys(THROWABLES);
  return createThrowableItem(ids[weightedIndex(ids.map(id => THROWABLES[id].spawnWeight))], Math.min(MYTHIC - 1, rollTier(tiers)));
}

function rollOfKind(kind, tiers) {
  if (kind === 'weapon') return rollWeapon(tiers);
  if (kind === 'heal') return randomConsumable();
  if (kind === 'throwable') return rollThrowable(tiers);
  return randomAmmo();
}

function rollChestLoot(tierId) {
  const table = LOOT_TABLE.chests[tierId];
  const weapon = rollWeapon(table.tiers);
  const items = [weapon, createAmmoItem(WEAPONS[weapon.weaponId].ammo)];
  const extras = randInt(table.extras[0], table.extras[1]);
  for (let i = 0; i < extras; i++) items.push(rollOfKind(rollKind(LOOT_TABLE.chestExtras), table.tiers));
  if (tierId === 'epic' && chance(LOOT_TABLE.selfRevive.epicChest)) items.push(createSelfReviveItem());
  return items;
}

// Floor spots and broken crates.
function rollLooseLoot(source = 'floor') {
  const table = LOOT_TABLE[source];
  const kind = rollKind(table.kinds);
  const item = rollOfKind(kind, table.tiers);
  if (source === 'highFloor' && chance(LOOT_TABLE.selfRevive.highFloor)) return [createSelfReviveItem()];
  if (kind === 'weapon' && chance(table.weaponWithAmmo)) return [item, createAmmoItem(WEAPONS[item.weaponId].ammo)];
  return [item];
}

function itemName(item) {
  if (item.kind === 'weapon') return `${RARITIES[item.tier].name} ${WEAPONS[item.weaponId].name}`;
  if (item.kind === 'throwable') return `${RARITIES[item.tier].name} ${THROWABLES[item.throwId].name}${item.amount > 1 ? ` x${item.amount}` : ''}`;
  if (item.kind === 'melee') return MELEE[item.meleeId].name;
  if (item.kind === 'ammo') return `${AMMO_TYPES[item.ammoType].name} x${item.amount}`;
  if (item.kind === 'revive') return SELF_REVIVE.name;
  return `${CONSUMABLES[item.id].name}${item.amount > 1 ? ` x${item.amount}` : ''}`;
}

function itemColor(item) {
  if (item.kind === 'weapon' || item.kind === 'throwable' || item.kind === 'revive') return RARITIES[item.tier].color;
  if (item.kind === 'ammo') return AMMO_TYPES[item.ammoType].color;
  return item.id.startsWith('shield') ? '#4aa8ff' : '#7ee081';
}

// Supply drops always hold an Epic or Legendary weapon plus good heals.
function rollSupplyLoot() {
  const ids = weaponPool();
  const id = ids[weightedIndex(ids.map(k => WEAPONS[k].spawnWeight + 6))];
  const tiers = LOOT_TABLE.supply.tiers;
  const best = createWeaponItem(id, Math.min(maxTierOf(id), Math.max(3, rollTier(tiers))));
  const ammo = WEAPONS[id].ammo;
  return [
    best,
    createAmmoItem(ammo, AMMO_TYPES[ammo].pickup * 2),
    rollWeapon(tiers),
    createConsumableItem('shieldBig'),
    createConsumableItem('medkit'),
    rollThrowable(tiers),
  ];
}

// The Ultimate Supply Drop: one Mythic special and a full set of heals.
function rollUltimateLoot() {
  const ids = Object.keys(WEAPONS).filter(id => WEAPONS[id].ultimate);
  const loot = [createWeaponItem(pick(ids), MYTHIC), createConsumableItem('shieldBig', 2), createConsumableItem('medkit', 2)];
  if (chance(LOOT_TABLE.selfRevive.ultimate)) loot.push(createSelfReviveItem());
  return loot;
}

// ---- Ground items ----

// `claim` (optional) keeps bots off it for a while: see claimFor.
function spawnGroundItem(world, item, x, y, spill, claim = null) {
  // The dev-only Minigun Sniper never touches the ground: dropped, it's gone.
  if (isSecretItem(item)) return;
  const angle = rand(0, TAU);
  const speed = spill ? rand(120, 260) : 0;
  world.items.push({ item, x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, phase: rand(0, TAU), taken: false, born: world.time, claim });
}

// Loot a real player opened or won is theirs for a few seconds before bots may take it.
function claimFor(world, ch) {
  return ch && ch.isPlayer ? { by: ch, until: world.time + BOT_LOOTING.claim } : null;
}

function updateGroundItems(world, dt) {
  for (const gi of world.items) {
    if (gi.vx || gi.vy) {
      const drag = Math.max(0, 1 - dt * 5);
      gi.vx *= drag;
      gi.vy *= drag;
      if (Math.abs(gi.vx) + Math.abs(gi.vy) < 5) gi.vx = gi.vy = 0;
      const body = { x: gi.x + gi.vx * dt, y: gi.y + gi.vy * dt };
      resolveCollisions(world.map, body, 14);
      gi.x = body.x;
      gi.y = body.y;
    }
  }
  world.itemBuckets.refresh(world.items);
  // Ammo is picked up just by walking over it.
  const range = CONFIG.autoPickupRange;
  for (const ch of world.characters) {
    if (!ch.isGrounded()) continue;
    for (const gi of world.itemBuckets.query(ch.x, ch.y, range)) {
      if (gi.taken || gi.item.kind !== 'ammo') continue;
      if (distSq(ch.x, ch.y, gi.x, gi.y) > range * range) continue;
      // Bots only take ammo their guns use, and leave a player's fresh loot alone.
      if (ch.brain && (!ch.inventory.usesAmmo(gi.item.ammoType) || playerWants(world, ch, gi))) continue;
      const before = gi.item.amount;
      const left = ch.inventory.addAmmo(gi.item.ammoType, gi.item.amount);
      if (left < before && ch.isPlayer) {
        forPlayer(world, ch, () => {
          Sound.pickup(gi.item);
          world.toast(`+${before - left} ${AMMO_TYPES[gi.item.ammoType].name}`, AMMO_TYPES[gi.item.ammoType].color, gi.item);
        });
      }
      if (left <= 0) gi.taken = true;
      else gi.item.amount = left;
    }
  }
  world.items = world.items.filter(gi => !gi.taken);
}

// Picks up a ground item into the character's inventory. Returns true if anything was taken.
function pickUpGroundItem(world, ch, gi, replaceIndex = ch.inventory.active) {
  const original = gi.item;
  const result = ch.inventory.add(original, replaceIndex);
  if (!result.taken) {
    if (ch.isPlayer) world.toast('No room for that', '#ff8a8a');
    return false;
  }
  if (result.leftover) gi.item = result.leftover;
  else gi.taken = true;
  if (result.dropped) spawnGroundItem(world, result.dropped, ch.x, ch.y, true);
  if (ch.isPlayer) {
    Sound.pickup(original);
    const taken = original.kind === 'weapon' ? original : { ...original, amount: result.amount };
    world.toast(itemName(taken), itemColor(original), original);
  }
  world.items = world.items.filter(i => !i.taken);
  return true;
}

// ---- Chests ----

function openChest(world, chest, opener = null) {
  if (chest.opened) return;
  chest.opened = true;
  let loot = chest.ultimate ? rollUltimateLoot() : chest.supply ? rollSupplyLoot() : rollChestLoot(chest.tier);
  if (hasModifier(world, 'doubleLoot') && !chest.ultimate) loot = loot.concat(chest.supply ? rollSupplyLoot() : rollChestLoot(chest.tier));
  for (const item of loot) spawnGroundItem(world, item, chest.x, chest.y, true, claimFor(world, opener));
  world.effects.sparkle(chest.x, chest.y, ['#ffd23f', '#fff1b8', '#ffffff'], chest.supply ? 30 : 18);
  world.effects.ring(chest.x, chest.y, chest.supply ? 110 : 60, '#ffd23f', 0.4);
  Sound.chest(chest);
}

// ---- Supply drops ----

function updateSupplyDrops(world, dt) {
  const canDrop = !world.demo && world.flight && world.flight.done && world.supplyCount < supplyDropMax(world);
  if (canDrop && world.time >= world.nextSupplyAt) spawnSupplyDrop(world);
  for (const drop of world.supplyDrops) {
    drop.smokeTimer -= dt;
    const smoking = !drop.landed || !drop.chest.opened;
    if (smoking && drop.smokeTimer <= 0) {
      drop.smokeTimer = 0.07;
      world.effects.smokeColumn(drop.x, drop.y, SUPPLY_DROP.smokeColors);
    }
    if (drop.landed) continue;
    drop.timer -= dt;
    if (drop.timer <= 0) landSupplyDrop(world, drop);
  }
}

// `bonus` drops (the one after each zone phase) don't count toward the normal schedule.
function spawnSupplyDrop(world, bonus = false) {
  const circle = world.zone.next || world.zone.current;
  const a = rand(0, TAU);
  const d = rand(0, Math.max(0, circle.r * 0.7));
  const spot = nearestWalkable(world.map, clamp(circle.x + Math.cos(a) * d, 300, world.map.size - 300), clamp(circle.y + Math.sin(a) * d, 300, world.map.size - 300));
  world.supplyDrops.push({ x: spot.x, y: spot.y, timer: SUPPLY_DROP.fallTime, landed: false, chest: null, smokeTimer: 0 });
  if (!bonus) {
    world.supplyCount++;
    world.nextSupplyAt = world.time + supplyDropInterval(world);
  }
  world.showBanner('Supply drop incoming!', '#ff8a7a', 'Follow the red smoke. It is full of Epic and Legendary loot.');
  Sound.play('supply');
}

function landSupplyDrop(world, drop) {
  drop.landed = true;
  drop.chest = { x: drop.x, y: drop.y, opened: false, supply: true, color: '#2f6fd6', phase: 0 };
  world.chests.push(drop.chest);
  world.effects.debris(drop.x, drop.y, ['#ffffff', '#ff5a5f', world.theme.groundDark], 18);
  world.effects.ring(drop.x, drop.y, 90, '#ffffff', 0.4);
  Sound.play('break', drop.x, drop.y);
  if (world.focus && dist(drop.x, drop.y, world.focus.x, world.focus.y) < 900) world.camera.shake(8);
}

function drawFallingSupplyDrops(ctx, world, view) {
  for (const drop of world.supplyDrops) {
    if (drop.landed) continue;
    if (drop.x < view.x0 - 300 || drop.x > view.x1 + 300 || drop.y < view.y0 - 600 || drop.y > view.y1 + 300) continue;
    const alt = drop.timer / SUPPLY_DROP.fallTime;
    ctx.fillStyle = `rgba(0, 0, 0, ${0.35 - alt * 0.2})`;
    ctx.beginPath();
    ctx.ellipse(drop.x, drop.y, 30 + alt * 20, 14 + alt * 8, 0, 0, TAU);
    ctx.fill();
    const scale = 1 + alt * 0.8;
    ctx.save();
    ctx.translate(drop.x + Math.sin(world.time * 1.5) * 10 * alt, drop.y - alt * 520);
    ctx.scale(scale, scale);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-20, -10);
    ctx.lineTo(-44, -60);
    ctx.moveTo(20, -10);
    ctx.lineTo(44, -60);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-62, -56);
    ctx.quadraticCurveTo(0, -120, 62, -56);
    ctx.quadraticCurveTo(0, -74, -62, -56);
    fillStroke(ctx, '#ff5a5f', 3);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(-20, -74);
    ctx.quadraticCurveTo(0, -96, 20, -74);
    ctx.quadraticCurveTo(0, -80, -20, -74);
    ctx.fill();
    drawSupplyCrate(ctx, 0, 0, false);
    ctx.restore();
  }
}

function drawSupplyCrate(ctx, x, y, opened) {
  roundRectPath(ctx, x - 26, y - 22, 52, 44, 6);
  fillStroke(ctx, opened ? '#24467a' : '#2f6fd6', 3);
  if (opened) return;
  ctx.fillStyle = '#ffd23f';
  ctx.fillRect(x - 26, y - 4, 52, 8);
  ctx.fillRect(x - 4, y - 22, 8, 44);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(x - 26, y - 4, 52, 8);
}

const glowCache = new Map();

// Pre-rendered soft glow so we are not building gradients for every item every frame.
function glowSprite(color) {
  if (!glowCache.has(color)) {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(48, 48, 4, 48, 48, 46);
    grad.addColorStop(0, withAlpha(color, 0.75));
    grad.addColorStop(1, withAlpha(color, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, 96, 96);
    glowCache.set(color, c);
  }
  return glowCache.get(color);
}

const beamCache = new Map();

function beamSprite(color) {
  if (!beamCache.has(color)) {
    const c = document.createElement('canvas');
    c.width = 40;
    c.height = 300;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 300, 0, 0);
    grad.addColorStop(0, withAlpha(color, 0.8));
    grad.addColorStop(1, withAlpha(color, 0));
    g.fillStyle = grad;
    g.fillRect(8, 0, 24, 300);
    g.fillStyle = 'rgba(255, 255, 255, 0.55)';
    g.fillRect(16, 60, 8, 240);
    beamCache.set(color, c);
  }
  return beamCache.get(color);
}

// Ground loot: a round token with a rarity ring, a light beam for Epic and Legendary,
// and a name label that pops up when the viewer walks close.
function drawGroundItems(ctx, world, view, viewer) {
  const time = world.time;
  const labelRange = CONFIG.labelRange;
  const labels = [];
  for (const gi of world.items) {
    if (gi.x < view.x0 || gi.x > view.x1 || gi.y < view.y0 || gi.y > view.y1) continue;
    const color = itemColor(gi.item);
    const tier = gi.item.kind === 'weapon' || gi.item.kind === 'throwable' || gi.item.kind === 'revive' ? gi.item.tier : -1;
    const bob = Math.sin(time * 3 + gi.phase) * 2;
    const pop = clamp((time - gi.born) * 6, 0, 1);
    if (tier >= 3) {
      ctx.globalAlpha = 0.75 + Math.sin(time * 4 + gi.phase) * 0.2;
      ctx.drawImage(beamSprite(color), gi.x - 20, gi.y - 290);
      ctx.globalAlpha = 1;
    }
    ctx.drawImage(glowSprite(color), gi.x - 38, gi.y - 38, 76, 76);
    const r = 22 * (0.6 + pop * 0.4);
    ctx.fillStyle = plainShadow(0.22);
    ctx.beginPath();
    ctx.ellipse(gi.x + 2, gi.y + 6, r, r * 0.55, 0, 0, TAU);
    ctx.fill();
    circlePath(ctx, gi.x, gi.y + bob, r);
    fillStroke(ctx, shade(color, -0.55), 3);
    ctx.strokeStyle = tier === MYTHIC ? tierColor(tier) : color;
    ctx.lineWidth = 3;
    circlePath(ctx, gi.x, gi.y + bob, r - 4);
    ctx.stroke();
    drawItemIcon(ctx, gi.item, gi.x, gi.y + bob, r * 1.45);
    if (viewer && distSq(viewer.x, viewer.y, gi.x, gi.y) < labelRange * labelRange) labels.push(gi);
  }
  for (const gi of labels) drawItemLabel(ctx, gi, viewer);
}

function drawItemLabel(ctx, gi, viewer) {
  const d = dist(viewer.x, viewer.y, gi.x, gi.y);
  const k = clamp((CONFIG.labelRange - d) / 50, 0, 1);
  const text = gi.text || itemName(gi.item);
  ctx.font = `800 14px ${FONT_BODY}`;
  const w = ctx.measureText(text).width + 18;
  const y = gi.y - 44 - k * 4;
  ctx.globalAlpha = k;
  roundRectPath(ctx, gi.x - w / 2, y - 12, w, 24, 8);
  fillStroke(ctx, 'rgba(31, 29, 43, 0.88)', 2.5);
  ctx.fillStyle = gi.color || itemColor(gi.item);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, gi.x, y + 1);
  ctx.globalAlpha = 1;
}

// How each chest tier looks: its glow, the colour of its minimap marker and its body colours.
const CHEST_LOOK = {
  basic: { glow: '#ffd23f', mini: '#c98b4a', glowSize: 88 },
  rare: { glow: '#7cc4ff', mini: '#9fd0ff', glowSize: 104 },
  epic: { glow: '#d27bff', mini: '#ffc531', glowSize: 130 },
};

function chestLabel(world, chest) {
  if (chest.ultimate) return 'Open Ultimate Drop';
  if (chest.supply) return 'Open Supply Drop';
  const name = LOOT_TABLE.chests[chest.tier].name;
  const style = world.theme.chestStyle;
  if (style === 'present') return `Open ${name.replace('Chest', 'Present')}`;
  if (style === 'candy') return `Open ${name.replace('Chest', 'Candy Jar')}`;
  return `Open ${name}`;
}

function drawChests(ctx, world, view) {
  const style = world.theme.chestStyle;
  for (const chest of world.chests) {
    if (chest.x < view.x0 || chest.x > view.x1 || chest.y < view.y0 || chest.y > view.y1) continue;
    if (chest.ultimate) {
      drawUltimateCrate(ctx, chest.x, chest.y, chest.opened, world.time);
      continue;
    }
    const look = chest.supply ? { glow: '#7cc4ff', glowSize: 88 } : CHEST_LOOK[chest.tier];
    if (!chest.opened) {
      const pulse = 0.7 + Math.sin(world.time * 3 + chest.phase) * 0.3;
      ctx.globalAlpha = pulse;
      const g = look.glowSize;
      ctx.drawImage(glowSprite(look.glow), chest.x - g / 2, chest.y - g / 2, g, g);
      ctx.globalAlpha = 1;
    }
    if (chest.supply) drawSupplyCrate(ctx, chest.x, chest.y, chest.opened);
    else if (style === 'present') drawPresent(ctx, chest);
    else if (style === 'candy') drawCandyJar(ctx, chest, world.time);
    else drawTieredChest(ctx, chest);
    if (!chest.opened && chest.tier === 'epic' && Math.sin(world.time * 2.3 + chest.phase) > 0.96) {
      world.effects.sparkle(chest.x + rand(-18, 18), chest.y + rand(-18, 10), ['#ffc531', '#ffffff'], 1);
    }
  }
  drawChestTags(ctx, world, view);
}

// A rarity tag over unopened chests near you. Engineers see them from farther away (chestSight).
const CHEST_TAG_COLOR = { basic: '#ffd23f', rare: '#7cc4ff', epic: '#d27bff' };
function drawChestTags(ctx, world, view) {
  const viewer = world.focus || world.player;
  if (!viewer || !viewer.alive || !viewer.isGrounded || !viewer.isGrounded()) return;
  const range = CHEST_TAG_RANGE * trait(viewer, 'chestSight');
  for (const chest of world.chests) {
    if (chest.opened || chest.ultimate || chest.supply) continue;
    if (chest.x < view.x0 || chest.x > view.x1 || chest.y < view.y0 || chest.y > view.y1) continue;
    const d = dist(viewer.x, viewer.y, chest.x, chest.y);
    if (d > range) continue;
    ctx.globalAlpha = clamp((range - d) / 60, 0, 1);
    const name = LOOT_TABLE.chests[chest.tier].name.replace(' Chest', '').toUpperCase();
    drawOutlinedText(ctx, name, chest.x, chest.y - 34, 13, CHEST_TAG_COLOR[chest.tier] || '#ffffff', 'center', FONT_BODY);
    ctx.globalAlpha = 1;
  }
}

// Basic: plain wood with brass bands. Rare: riveted steel with blue bands. Epic: dark purple with gold trim.
function drawTieredChest(ctx, chest) {
  const x = chest.x - 22;
  const y = chest.y - 16;
  const body = { basic: '#a56a37', rare: '#8f9bab', epic: '#5b2a86' }[chest.tier];
  const band = { basic: '#ffc531', rare: '#3aa0ff', epic: '#ffc531' }[chest.tier];
  ctx.fillStyle = plainShadow(0.2);
  ctx.fillRect(x + 4, y + 6, 44, 32);
  if (chest.opened) {
    roundRectPath(ctx, x, y, 44, 32, 5);
    fillStroke(ctx, shade(body, -0.45), 3);
    roundRectPath(ctx, x, y - 14, 44, 14, 4);
    fillStroke(ctx, body, 3);
    return;
  }
  roundRectPath(ctx, x, y, 44, 32, chest.tier === 'basic' ? 5 : 7);
  fillStroke(ctx, body, 3);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
  ctx.fillRect(x + 2, y + 20, 40, 10);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.fillRect(x + 4, y + 3, 36, 3);
  if (chest.tier === 'basic') {
    ctx.strokeStyle = shade(body, -0.35);
    ctx.lineWidth = 1.5;
    for (const ly of [y + 8, y + 24]) {
      ctx.beginPath();
      ctx.moveTo(x + 3, ly);
      ctx.lineTo(x + 41, ly);
      ctx.stroke();
    }
  }
  ctx.fillStyle = band;
  ctx.fillRect(x + 2, y + 11, 40, 5);
  ctx.fillRect(x + 6, y, 5, 32);
  ctx.fillRect(x + 33, y, 5, 32);
  if (chest.tier === 'rare') {
    ctx.fillStyle = '#dfe6ee';
    for (const [rx, ry] of [[x + 4, y + 4], [x + 40, y + 4], [x + 4, y + 28], [x + 40, y + 28]]) {
      circlePath(ctx, rx, ry, 1.8);
      ctx.fill();
    }
  }
  if (chest.tier === 'epic') {
    ctx.strokeStyle = '#ffc531';
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, x + 2.5, y + 2.5, 39, 27, 5);
    ctx.stroke();
  }
  roundRectPath(ctx, x + 17, y + 8, 10, 12, 2);
  fillStroke(ctx, chest.tier === 'rare' ? '#dfe6ee' : '#ffc531', 2);
  if (chest.tier === 'epic') {
    ctx.fillStyle = '#d27bff';
    circlePath(ctx, chest.x, y + 13, 2.2);
    ctx.fill();
  }
}

// Christmas maps: a plain present, a silver one with a blue bow, or a gold one with a purple bow.
function drawPresent(ctx, chest) {
  const s = chest.tier === 'epic' ? 44 : 40;
  const x = chest.x - s / 2;
  const y = chest.y - s / 2;
  const wrap = { basic: chest.color, rare: '#c3ccd8', epic: '#ffc531' }[chest.tier];
  const ribbon = { basic: '#ffd23f', rare: '#3aa0ff', epic: '#9b3ff0' }[chest.tier];
  ctx.fillStyle = plainShadow(0.2);
  ctx.fillRect(x + 4, y + 6, s, s);
  if (chest.opened) {
    ctx.beginPath();
    ctx.moveTo(x - 6, y + s * 0.4);
    ctx.lineTo(x + s * 0.4, y + s + 4);
    ctx.lineTo(x + s + 6, y + s * 0.6);
    ctx.lineTo(x + s * 0.5, y - 4);
    ctx.closePath();
    fillStroke(ctx, wrap, 3);
    return;
  }
  roundRectPath(ctx, x, y, s, s, 5);
  fillStroke(ctx, wrap, 3);
  if (chest.tier === 'rare') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    for (let i = 0; i < 4; i++) ctx.fillRect(x + 5 + i * 9, y + 5 + (i % 2) * 22, 3, 3);
  }
  if (chest.tier === 'epic') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.fillRect(x + 4, y + 4, s - 8, 4);
  }
  ctx.fillStyle = ribbon;
  ctx.fillRect(x + s / 2 - 4, y, 8, s);
  ctx.fillRect(x, y + s / 2 - 4, s, 8);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.5;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(chest.x + side * 8, y + 2, 8, 5, side * 0.5, 0, TAU);
    ctx.fill();
    ctx.stroke();
  }
}

// Gingerbread Town: a glass jar of sweets. Basic has gumdrops, Rare peppermints, Epic golden bonbons.
function drawCandyJar(ctx, chest, time) {
  const x = chest.x;
  const y = chest.y;
  const lid = { basic: '#e94f6a', rare: '#3aa0ff', epic: '#ffc531' }[chest.tier];
  ctx.fillStyle = plainShadow(0.2);
  ctx.beginPath();
  ctx.ellipse(x + 4, y + 18, 22, 8, 0, 0, TAU);
  ctx.fill();
  if (chest.opened) {
    ctx.beginPath();
    ctx.ellipse(x, y + 4, 22, 14, 0.3, 0, TAU);
    fillStroke(ctx, 'rgba(220, 240, 255, 0.7)', 3);
    roundRectPath(ctx, x + 10, y - 22, 22, 10, 4);
    fillStroke(ctx, lid, 3);
    return;
  }
  roundRectPath(ctx, x - 20, y - 16, 40, 34, 12);
  fillStroke(ctx, 'rgba(220, 240, 255, 0.85)', 3);
  ctx.save();
  roundRectPath(ctx, x - 17, y - 13, 34, 28, 10);
  ctx.clip();
  const sweets = chest.tier === 'epic' ? ['#ffc531', '#ffe08a'] : chest.tier === 'rare' ? ['#ffffff', '#e0313f'] : GUMDROP_COLORS;
  for (let i = 0; i < 9; i++) {
    const sx = x - 12 + (i % 3) * 12 + ((i / 3) | 0) % 2 * 4;
    const sy = y + 10 - ((i / 3) | 0) * 9;
    circlePath(ctx, sx, sy, 5.5);
    fillStroke(ctx, sweets[i % sweets.length], 1.5);
    if (chest.tier === 'rare') {
      ctx.strokeStyle = '#e0313f';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, 3, time, time + 2);
      ctx.stroke();
    }
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
  ctx.fillRect(x - 14, y - 10, 4, 18);
  roundRectPath(ctx, x - 16, y - 24, 32, 10, 4);
  fillStroke(ctx, lid, 3);
  circlePath(ctx, x, y - 27, 4);
  fillStroke(ctx, lid, 2);
}

// ---- Icons ----

function part(ctx, x, y, w, h, color, r = 2) {
  roundRectPath(ctx, x, y, w, h, r);
  fillStroke(ctx, color, 2.5);
}

function drawConsumableIcon(ctx, id) {
  switch (id) {
    case 'bandage':
      ctx.rotate(-0.5);
      part(ctx, -16, -7, 32, 14, '#f0d9b5', 6);
      part(ctx, -6, -7, 12, 14, '#ffffff', 2);
      break;
    case 'medkit':
      part(ctx, -15, -12, 30, 24, '#ffffff', 5);
      ctx.fillStyle = '#3cb371';
      ctx.fillRect(-3, -8, 6, 16);
      ctx.fillRect(-8, -3, 16, 6);
      part(ctx, -6, -16, 12, 5, '#8a8f99', 2);
      break;
    case 'shieldSmall':
      part(ctx, -4, -14, 8, 8, '#d9e6f2', 2);
      circlePath(ctx, 0, 2, 10);
      fillStroke(ctx, '#4aa8ff', 2.5);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
      circlePath(ctx, -3, -1, 3);
      ctx.fill();
      break;
    case 'shieldBig':
      part(ctx, -5, -17, 10, 9, '#d9e6f2', 2);
      roundRectPath(ctx, -12, -9, 24, 26, 9);
      fillStroke(ctx, '#2f7de0', 2.5);
      ctx.fillStyle = '#7cc4ff';
      ctx.fillRect(-9, 2, 18, 11);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.fillRect(-7, -5, 4, 9);
      break;
  }
}

// The Self Revive Kit: a gold syringe-style injector with a heart window, on a Legendary glow.
function drawSelfReviveIcon(ctx) {
  ctx.fillStyle = 'rgba(255, 197, 49, 0.28)';
  circlePath(ctx, 0, 0, 19);
  ctx.fill();
  ctx.save();
  ctx.rotate(-0.7);
  part(ctx, -5, -21, 10, 6, '#8a8f99', 2);
  part(ctx, -2.5, -26, 5, 6, '#d9e6f2', 1.5);
  part(ctx, -9, -16, 18, 28, '#ffc531', 5);
  part(ctx, -5, -9, 10, 14, '#fff6d8', 3);
  ctx.fillStyle = '#ff5a5f';
  ctx.beginPath();
  ctx.moveTo(0, 4);
  ctx.bezierCurveTo(-6, -1, -4, -7, 0, -4);
  ctx.bezierCurveTo(4, -7, 6, -1, 0, 4);
  ctx.fill();
  part(ctx, -2, 12, 4, 9, '#d9e6f2', 1.5);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 21);
  ctx.lineTo(0, 26);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#ffffff';
  for (const [x, y, s] of [[13, -12, 3], [-14, 10, 2.4]]) {
    ctx.fillRect(x - s, y - 0.8, s * 2, 1.6);
    ctx.fillRect(x - 0.8, y - s, 1.6, s * 2);
  }
}

function drawAmmoIcon(ctx, ammoType) {
  const color = AMMO_TYPES[ammoType].color;
  if (ammoType === 'arrows') {
    for (let i = -1; i <= 1; i++) {
      ctx.save();
      ctx.translate(i * 6, 0);
      ctx.rotate(-0.25 + i * 0.12);
      part(ctx, -1.5, -14, 3, 26, '#a0663a', 1);
      ctx.beginPath();
      ctx.moveTo(-4, -12);
      ctx.lineTo(0, -19);
      ctx.lineTo(4, -12);
      ctx.closePath();
      fillStroke(ctx, '#7d8696', 2);
      part(ctx, -3.5, 8, 7, 6, '#ffd23f', 1);
      ctx.restore();
    }
    return;
  }
  if (ammoType === 'rockets') {
    part(ctx, -5, -10, 10, 22, '#5f6f3c', 3);
    ctx.beginPath();
    ctx.moveTo(-5, -10);
    ctx.lineTo(0, -19);
    ctx.lineTo(5, -10);
    ctx.closePath();
    fillStroke(ctx, color, 2.5);
    part(ctx, -9, 6, 4, 8, '#2d3039', 1);
    part(ctx, 5, 6, 4, 8, '#2d3039', 1);
    return;
  }
  if (ammoType === 'snowballs') {
    for (const [x, y] of [[-7, 4], [7, 4], [0, -6]]) {
      circlePath(ctx, x, y, 7);
      fillStroke(ctx, '#ffffff', 2.5);
    }
    return;
  }
  if (ammoType === 'hives') {
    ctx.beginPath();
    ctx.ellipse(0, 0, 13, 15, 0, 0, TAU);
    fillStroke(ctx, color, 2.5);
    ctx.strokeStyle = '#8a5a2b';
    ctx.lineWidth = 2.5;
    for (const y of [-6, 0, 6]) {
      ctx.beginPath();
      ctx.moveTo(-11 + Math.abs(y) * 0.5, y);
      ctx.lineTo(11 - Math.abs(y) * 0.5, y);
      ctx.stroke();
    }
    return;
  }
  if (ammoType === 'darts') {
    for (let i = -1; i <= 1; i++) {
      part(ctx, i * 7 - 1.5, -12, 3, 22, '#3b2a1e', 1);
      part(ctx, i * 7 - 3, 7, 6, 6, color, 1);
    }
    return;
  }
  if (ammoType === 'gifts') {
    part(ctx, -10, -10, 20, 20, '#e94fa0', 3);
    ctx.fillStyle = '#ffd23f';
    ctx.fillRect(-2, -10, 4, 20);
    ctx.fillRect(-10, -2, 20, 4);
    return;
  }
  const w = ammoType === 'shells' ? 9 : ammoType === 'heavy' ? 7 : 6;
  for (let i = -1; i <= 1; i++) {
    part(ctx, i * (w + 3) - w / 2, -9, w, 18, color, 3);
    ctx.fillStyle = ammoType === 'shells' ? '#ffd23f' : '#c9a24c';
    ctx.fillRect(i * (w + 3) - w / 2 + 1, 4, w - 2, 4);
  }
}

// Draws any item icon centred at (x, y) and fitting roughly inside `size` pixels.
function drawItemIcon(ctx, item, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.lineJoin = 'round';
  if (modelIdOf(item)) {
    drawModelIcon(ctx, item, size);
  } else {
    const scale = size / 40;
    ctx.scale(scale, scale);
    if (item.kind === 'ammo') drawAmmoIcon(ctx, item.ammoType);
    else if (item.kind === 'revive') drawSelfReviveIcon(ctx);
    else drawConsumableIcon(ctx, item.id);
  }
  ctx.restore();
}
