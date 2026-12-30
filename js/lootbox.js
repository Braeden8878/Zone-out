// Loot boxes: everything an eliminated player carried, packed into one themed box.
// The player opens it with E to get the loot panel (menus.js); bots help themselves.

function spawnLootBox(world, ch, killer = null) {
  const inv = ch.inventory;
  const items = [];
  for (let i = 0; i < SLOT_COUNT; i++) {
    const weapon = inv.removeWeapon(i);
    // A spent Ultimate weapon is just scrap, and the dev-only Minigun Sniper just vanishes.
    if (weapon && !isSecretItem(weapon) && (inv.hasAmmoFor(weapon) || !hasOwnCharges(weapon))) items.push(weapon);
  }
  const throwable = inv.removeThrowable();
  if (throwable) items.push(throwable);
  for (const id of CONSUMABLE_ORDER) {
    const heal = inv.removeConsumable(id, inv.consumables[id]);
    if (heal) items.push(heal);
  }
  if (inv.selfRevives > 0) {
    inv.selfRevives = 0;
    items.push(createSelfReviveItem());
  }
  for (const type of Object.keys(AMMO_TYPES)) {
    const ammo = inv.removeAmmo(type);
    if (ammo) items.push(ammo);
  }
  if (!items.length) return null;
  const p = nearestWalkable(world.map, ch.x, ch.y);
  const box = { x: p.x, y: p.y, items, owner: ch.name, style: world.theme.lootBox, phase: rand(0, TAU), born: world.time + 0.42, visited: new Set(), claim: claimFor(world, killer) };
  world.lootBoxes.push(box);
  return box;
}

// Empty boxes disappear.
function updateLootBoxes(world) {
  if (world.lootBoxes.some(b => !b.items.length)) world.lootBoxes = world.lootBoxes.filter(b => b.items.length);
}

// Best rarity inside (weapons and throwables), or -1 when it only holds ammo and heals.
function lootBoxBestTier(box) {
  let best = -1;
  for (const item of box.items) {
    if ((item.kind === 'weapon' || item.kind === 'throwable' || item.kind === 'revive') && item.tier > best) best = item.tier;
  }
  return best;
}

function canMergeWith(inv, item) {
  return item.kind === 'weapon' && item.tier < maxTierOf(item.weaponId)
    && inv.weapons.some(w => w && w.weaponId === item.weaponId && w.tier === item.tier);
}

// A weapon with no ammo anywhere is worth nothing to its carrier.
function slotPower(inv, item) {
  if (!item) return -1;
  return inv.hasAmmoFor(item) || !hasOwnCharges(item) ? carryValue(item) : 0;
}

function weakestSlot(inv) {
  let worst = 0;
  for (let i = 1; i < inv.gunSlots(); i++) {
    if (slotPower(inv, inv.weapons[i]) < slotPower(inv, inv.weapons[worst])) worst = i;
  }
  return worst;
}

// Moves one item from the box into the inventory. A weapon goes into `slot` when given, otherwise
// a free slot, otherwise the held slot. Whatever it replaces goes back into the box.
function takeFromBox(world, ch, box, item, slot = null) {
  const at = box.items.indexOf(item);
  if (at < 0) return false;
  const inv = ch.inventory;
  let taken = item;
  if (item.kind === 'weapon') {
    let target = slot;
    if (target === null) target = inv.freeSlot() >= 0 ? inv.freeSlot() : inv.current() ? inv.active : weakestSlot(inv);
    const old = inv.weapons[target];
    inv.weapons[target] = item;
    if (target === inv.active) ch.reloadTimer = 0;
    if (!inv.current()) ch.switchSlot(target);
    box.items.splice(at, 1);
    if (old && !isSecretItem(old)) box.items.push(old);
  } else {
    const result = inv.add(item);
    if (!result.taken) {
      if (ch.isPlayer) world.toast('No room for that', '#ff8a8a');
      return false;
    }
    box.items.splice(at, 1);
    if (result.leftover) box.items.push(result.leftover);
    if (result.dropped) box.items.push(result.dropped);
    if (item.amount !== undefined) taken = { ...item, amount: result.amount };
  }
  if (ch.isPlayer) {
    Sound.pickup(item);
    world.toast(itemName(taken), itemColor(item), item);
  }
  return true;
}

// Ammo for guns you carry comes out automatically when you open a box.
function takeMatchingAmmo(world, ch, box) {
  const inv = ch.inventory;
  const used = new Set(inv.weapons.filter(Boolean).map(w => WEAPONS[w.weaponId].ammo));
  for (const item of [...box.items]) {
    if (item.kind === 'ammo' && used.has(item.ammoType) && inv.ammo[item.ammoType] < inv.ammoMax(item.ammoType)) {
      takeFromBox(world, ch, box, item);
    }
  }
}

function takeAmmoAndHeals(world, ch, box) {
  let count = 0;
  for (const item of [...box.items]) {
    if (item.kind !== 'ammo' && item.kind !== 'consumable' && item.kind !== 'revive') continue;
    if (takeFromBox(world, ch, box, item)) count++;
  }
  return count;
}

// Takes only real upgrades: better guns than your weakest one, and a better throwable.
function takeBestFromBox(world, ch, box) {
  const inv = ch.inventory;
  let count = 0;
  const weapons = box.items.filter(i => i.kind === 'weapon').sort((a, b) => carryValue(b) - carryValue(a));
  for (const item of weapons) {
    if (inv.freeSlot() >= 0) {
      takeFromBox(world, ch, box, item, inv.freeSlot());
      count++;
      continue;
    }
    const weakest = weakestSlot(inv);
    if (carryValue(item) > slotPower(inv, inv.weapons[weakest]) + 1) {
      takeFromBox(world, ch, box, item, weakest);
      count++;
    }
  }
  const throwables = box.items.filter(i => i.kind === 'throwable').sort((a, b) => b.tier - a.tier);
  for (const item of throwables) {
    const t = inv.throwable;
    const stacks = t && t.throwId === item.throwId && t.tier === item.tier && t.amount < ch.inventory.throwMax(t.throwId);
    if (!t || stacks || item.tier > t.tier) {
      takeFromBox(world, ch, box, item);
      count++;
    }
  }
  takeMatchingAmmo(world, ch, box);
  return count;
}

// Inventory and loot box actions from the menus. In single player the menus run this directly;
// online the browser sends the action to the server, which runs this same function.
function runPlayerCommand(world, player, cmd) {
  const inv = player.inventory;
  const slot = Number.isInteger(cmd.slot) && cmd.slot >= 0 && cmd.slot < SLOT_COUNT ? cmd.slot : null;
  const near = () => ({ x: player.x + rand(-30, 30), y: player.y + rand(-30, 30) });
  const box = cmd.box && world.lootBoxes.includes(cmd.box) && dist(player.x, player.y, cmd.box.x, cmd.box.y) < LOOT_BOX.closeRange + 40 ? cmd.box : null;
  switch (cmd.op) {
    case 'equip':
      if (slot !== null || cmd.slot === MELEE_SLOT) player.switchSlot(slot !== null ? slot : MELEE_SLOT);
      return true;
    case 'merge': {
      if (slot === null) return false;
      const target = inv.merge(slot);
      if (target < 0) return false;
      const merged = inv.weapons[target];
      player.reloadTimer = 0;
      world.effects.sparkle(player.x, player.y, [RARITIES[merged.tier].color, '#ffffff', '#ffd23f'], 30);
      world.effects.ring(player.x, player.y, 80, RARITIES[merged.tier].color, 0.5);
      world.toast(`Merged into ${itemName(merged)}!`, RARITIES[merged.tier].color);
      return true;
    }
    case 'drop-weapon': {
      if (slot === null || !inv.weapons[slot]) return false;
      if (slot === inv.active) player.reloadTimer = 0;
      const p = near();
      spawnGroundItem(world, inv.removeWeapon(slot), p.x, p.y, false);
      return true;
    }
    case 'use':
      if (!CONSUMABLES[cmd.id]) return false;
      if (!player.startHeal(cmd.id)) {
        world.toast('That would not help right now', '#ff8a8a');
        return false;
      }
      return true;
    case 'drop-heal': {
      if (!CONSUMABLES[cmd.id] || !inv.consumables[cmd.id]) return false;
      const p = near();
      spawnGroundItem(world, inv.removeConsumable(cmd.id, inv.consumables[cmd.id]), p.x, p.y, false);
      return true;
    }
    case 'drop-throwable': {
      if (!inv.throwable) return false;
      const p = near();
      spawnGroundItem(world, inv.removeThrowable(), p.x, p.y, false);
      return true;
    }
    case 'drop-ammo': {
      if (!AMMO_TYPES[cmd.type] || !inv.ammo[cmd.type]) return false;
      const p = near();
      spawnGroundItem(world, inv.removeAmmo(cmd.type), p.x, p.y, false);
      return true;
    }
    case 'loot-open':
      if (box) takeMatchingAmmo(world, player, box);
      return !!box;
    case 'loot-take': {
      const item = box && box.items[cmd.index];
      if (!item) return false;
      return takeFromBox(world, player, box, item, slot);
    }
    case 'loot-best':
      if (!box) return false;
      if (!takeBestFromBox(world, player, box)) world.toast('Nothing here beats what you have', '#d8d4e6');
      return true;
    case 'loot-supplies':
      if (!box) return false;
      if (!takeAmmoAndHeals(world, player, box)) world.toast('No room for more', '#ff8a8a');
      return true;
    default:
      return false;
  }
}

// Bots grab what suits their personality: rushers love close-range guns, campers long-range ones,
// looters have room for more of everything (BOT_CARRY).
function botLootBox(world, bot, box) {
  const inv = bot.inventory;
  const favorites = bot.brain.type.favorites;
  const score = item => (item ? carryValue(item) + (favorites.includes(item.weaponId) ? 8 : 0) : -1);
  takeMatchingAmmo(world, bot, box);
  const weapons = box.items.filter(i => i.kind === 'weapon' && (!hasOwnCharges(i) || i.ammoInMag + i.reserve > 0));
  weapons.sort((a, b) => score(b) - score(a));
  for (const item of weapons) {
    if (inv.freeSlot() >= 0) {
      takeFromBox(world, bot, box, item, inv.freeSlot());
      continue;
    }
    let worst = 0;
    inv.weapons.forEach((w, i) => { if (i < inv.gunSlots() && score(w) < score(inv.weapons[worst])) worst = i; });
    if (score(item) > score(inv.weapons[worst]) + 2) takeFromBox(world, bot, box, item, worst);
  }
  for (const item of [...box.items]) {
    if (item.kind === 'throwable' && itemValue(bot, item) > 0) takeFromBox(world, bot, box, item);
    if (item.kind === 'consumable' && itemValue(bot, item) > 0) takeFromBox(world, bot, box, item);
    if (item.kind === 'revive' && itemValue(bot, item) > 0) takeFromBox(world, bot, box, item);
  }
  takeMatchingAmmo(world, bot, box);
  inv.autoMerge();
  box.visited.add(bot);
}

// ---- Drawing ----

function drawLootBoxes(ctx, world, view, viewer) {
  for (const box of world.lootBoxes) {
    if (box.x < view.x0 - 40 || box.x > view.x1 + 40 || box.y < view.y0 - 40 || box.y > view.y1 + 40) continue;
    // It lands just after the knocked-out character's death animation, with a bounce.
    if (world.time < box.born) continue;
    const best = lootBoxBestTier(box);
    const glow = best >= 0 ? RARITIES[best].color : '#ffffff';
    const age = clamp((world.time - box.born) * 3.2, 0, 1);
    const pop = age < 1 ? 1 - Math.pow(1 - age, 3) + Math.sin(age * Math.PI) * 0.25 : 1;
    ctx.globalAlpha = 0.55 + Math.sin(world.time * 3 + (box.phase || 0)) * 0.25;
    ctx.drawImage(glowSprite(glow), box.x - 36, box.y - 36, 72, 72);
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.translate(box.x, box.y + (1 - pop) * -30);
    ctx.scale(0.6 + pop * 0.4, 0.6 + pop * 0.4);
    ctx.fillStyle = plainShadow(0.22);
    ctx.beginPath();
    ctx.ellipse(2, 15, 20, 7, 0, 0, TAU);
    ctx.fill();
    (LOOT_BOX_STYLES[box.style] || LOOT_BOX_STYLES.wood)(ctx, best >= 0 ? tierColor(best) : '#d8d4e6');
    ctx.restore();
    if (viewer && distSq(viewer.x, viewer.y, box.x, box.y) < CONFIG.labelRange ** 2) {
      drawItemLabel(ctx, { x: box.x, y: box.y, item: null, text: `${box.owner}'s loot`, color: glow }, viewer);
    }
  }
}

// One look per map theme. `accent` is the colour of the best item inside.
const LOOT_BOX_STYLES = {
  wood(ctx, accent) {
    roundRectPath(ctx, -18, -14, 36, 28, 4);
    fillStroke(ctx, '#b07a45', 3);
    ctx.strokeStyle = '#7a4a26';
    ctx.lineWidth = 2;
    for (const y of [-5, 4]) {
      ctx.beginPath();
      ctx.moveTo(-16, y);
      ctx.lineTo(16, y);
      ctx.stroke();
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-15, -11);
    ctx.lineTo(15, 11);
    ctx.stroke();
    roundRectPath(ctx, -6, -18, 12, 7, 2);
    fillStroke(ctx, accent, 2.5);
    ctx.fillStyle = '#5fa04a';
    ctx.beginPath();
    ctx.ellipse(14, -14, 6, 3.5, -0.6, 0, TAU);
    ctx.fill();
    ctx.stroke();
  },
  sack(ctx, accent) {
    ctx.beginPath();
    ctx.moveTo(-8, -12);
    ctx.quadraticCurveTo(-22, -6, -18, 8);
    ctx.quadraticCurveTo(-14, 16, 0, 16);
    ctx.quadraticCurveTo(14, 16, 18, 8);
    ctx.quadraticCurveTo(22, -6, 8, -12);
    ctx.closePath();
    fillStroke(ctx, '#d9b27a', 3);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.15)';
    ctx.fillRect(-14, 6, 28, 7);
    ctx.strokeStyle = '#a7804b';
    ctx.lineWidth = 1.5;
    for (const x of [-7, 0, 7]) {
      ctx.beginPath();
      ctx.moveTo(x, -6);
      ctx.lineTo(x + 1, 12);
      ctx.stroke();
    }
    roundRectPath(ctx, -9, -15, 18, 6, 3);
    fillStroke(ctx, accent, 2.5);
    poly(ctx, [[-6, -15], [-10, -22], [-2, -17]], '#d9b27a');
    poly(ctx, [[6, -15], [10, -22], [2, -17]], '#d9b27a');
  },
  gift(ctx, accent) {
    roundRectPath(ctx, -17, -13, 34, 27, 4);
    fillStroke(ctx, '#2f9a5a', 3);
    ctx.save();
    roundRectPath(ctx, -17, -13, 34, 27, 4);
    ctx.clip();
    ctx.fillStyle = '#ffffff';
    for (let i = -3; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 10 - 4, 14);
      ctx.lineTo(i * 10 + 10, -14);
      ctx.lineTo(i * 10 + 14, -14);
      ctx.lineTo(i * 10, 14);
      ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = accent;
    ctx.fillRect(-3, -13, 6, 27);
    roundRectPath(ctx, -17, -13, 34, 27, 4);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.stroke();
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(side * 6, -15, 6, 4, side * 0.5, 0, TAU);
      fillStroke(ctx, accent, 2.5);
    }
    roundRectPath(ctx, 8, 2, 10, 7, 2);
    fillStroke(ctx, '#fff1c9', 2);
  },
  cooler(ctx, accent) {
    roundRectPath(ctx, -19, -12, 38, 26, 5);
    fillStroke(ctx, '#3aa0ff', 3);
    roundRectPath(ctx, -20, -16, 40, 9, 4);
    fillStroke(ctx, '#ffffff', 3);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.fillRect(-15, -4, 30, 3);
    roundRectPath(ctx, -7, -20, 14, 5, 2);
    fillStroke(ctx, accent, 2);
  },
  briefcase(ctx, accent) {
    roundRectPath(ctx, -19, -11, 38, 25, 4);
    fillStroke(ctx, '#6b4a2f', 3);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, -12, 6, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#e0b04a';
    ctx.fillRect(-12, -4, 6, 5);
    ctx.fillRect(6, -4, 6, 5);
    roundRectPath(ctx, -4, 4, 8, 6, 2);
    fillStroke(ctx, accent, 2);
  },
  obsidian(ctx, accent) {
    poly(ctx, [[-18, 10], [-14, -12], [0, -17], [15, -11], [19, 9], [0, 15]], '#2a2230');
    ctx.strokeStyle = '#ff7a1a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-10, -6);
    ctx.lineTo(-2, 2);
    ctx.lineTo(8, -4);
    ctx.stroke();
    circlePath(ctx, 0, 6, 4);
    fillStroke(ctx, accent, 2);
  },
  cookieTin(ctx, accent) {
    circlePath(ctx, 0, 0, 18);
    fillStroke(ctx, '#3a7bd5', 3);
    circlePath(ctx, 0, 0, 13);
    fillStroke(ctx, '#ffffff', 2);
    for (let i = 0; i < 5; i++) {
      circlePath(ctx, Math.cos(i * 1.256) * 7, Math.sin(i * 1.256) * 7, 3);
      ctx.fillStyle = GUMDROP_COLORS[i];
      ctx.fill();
    }
    circlePath(ctx, 0, 0, 4);
    fillStroke(ctx, accent, 2);
  },
  toy(ctx, accent) {
    roundRectPath(ctx, -19, -10, 38, 24, 4);
    fillStroke(ctx, '#3a7bd5', 3);
    roundRectPath(ctx, -21, -16, 42, 8, 3);
    fillStroke(ctx, '#e94f4f', 3);
    ctx.fillStyle = '#ffd23f';
    for (const x of [-11, 0, 11]) {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 2 : 4.5;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        ctx.lineTo(x + Math.cos(a) * r, 3 + Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
    }
    roundRectPath(ctx, -5, -18, 10, 5, 2);
    fillStroke(ctx, accent, 2);
  },
};
