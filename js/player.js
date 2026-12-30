// Characters (shared by the player and bots), their drawing, and the player's controls.

class Character {
  constructor(name, x, y, color, isPlayer, meleeId = 'hatchet') {
    this.name = name;
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.color = color;
    this.isPlayer = isPlayer;
    this.isBot = !isPlayer;
    this.radius = CONFIG.characterRadius;
    this.health = CONFIG.maxHealth;
    this.shield = 0;
    this.alive = true;
    this.aim = 0;
    this.inventory = new Inventory(meleeId);
    this.fireCooldown = 0;
    this.reloadTimer = 0;
    this.switchTimer = 0;
    this.healing = null;
    this.recoil = 0;
    this.squash = 0;
    this.walkPhase = Math.random() * TAU;
    this.lastHurt = -9;
    this.lastShotPressed = -9;
    this.kills = 0;
    this.damageDealt = 0;
    this.deathTime = 0;
    this.placement = 0;
    this.killer = null;
    this.botType = null;
    this.brain = null;
    this.pattern = null;
    this.dropState = null;
    this.altitude = 0;
    this.landedTime = 0;
    this.revealedUntil = -9;
    this.slotChangeTime = -9;
    // Weapon handling: bow draw, minigun spin, burst fire and melee swings.
    this.charge = 0;
    this.charging = false;
    this.spin = 0;
    this.spinAngle = 0;
    this.triggerHeld = false;
    this.burstLeft = 0;
    this.burstTimer = 0;
    this.swingTime = 0;
    this.swingHitDone = true;
    this.aimingThrow = false;
    // Status effects from snowballs and stinger darts.
    this.slowUntil = -9;
    this.poison = null;
    // Opening an Ultimate Supply Drop takes a few seconds: { chest, time, start }.
    this.opening = null;
    // Looks only: { hat, backpack, glider } cosmetic ids, and the emote playing: { id, start }.
    this.cosmetics = null;
    this.emote = null;
    // Which reload sound comes next, footstep counting, knockback from hits, body lean while
    // running, and the dive during the drop.
    this.reloadCue = 0;
    this.stepCount = 0;
    this.kbx = 0;
    this.kby = 0;
    this.lean = 0;
    this.diving = false;
    this.spinDownPlayed = true;
    // Teams (squads.js): which team, and the knocked-down and revive state.
    this.team = 0;
    this.downed = null;
    this.revive = null;
  }

  startEmote(id, time) {
    if (!id || (this.emote && time - this.emote.start < EMOTE_TIME)) return false;
    this.emote = { id, start: time };
    return true;
  }

  // In the air or still riding the vehicle: not part of the fight yet.
  isGrounded() {
    return this.alive && !this.dropState;
  }

  // What is in hand: the active gun or the melee weapon. Never null.
  currentWeapon() {
    return this.inventory.held();
  }

  heldStats() {
    const item = this.inventory.current();
    return item ? WEAPONS[item.weaponId] : null;
  }

  isReloading() {
    return this.reloadTimer > 0;
  }

  update(world, dt) {
    this.fireCooldown -= dt;
    this.switchTimer -= dt;
    this.recoil = Math.max(0, this.recoil - dt * 8);
    this.squash = Math.max(0, this.squash - dt * 5);
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      this.playReloadCues();
      if (this.reloadTimer <= 0) this.finishReload();
    }
    if (this.healing) {
      this.healing.time += dt;
      if (this.healing.time >= this.healing.total) this.finishHeal(world);
    }
    this.updateBurst(world, dt);
    this.updateSpin(dt);
    this.updateOpening(world, dt);
    if (this.swingTime > 0) {
      this.swingTime -= dt;
      if (!this.swingHitDone && this.swingTime <= MELEE_STATS.swingTime * 0.5) {
        this.swingHitDone = true;
        meleeHit(world, this);
      }
    }
    this.updateStatus(world, dt);
    this.triggerHeld = false;
  }

  // Magazine out, magazine in, slide or bolt: each part of the reload plays at its moment.
  playReloadCues() {
    const item = this.inventory.current();
    if (!item) return;
    const cues = RELOAD_CUES[item.weaponId] || RELOAD_CUES.default;
    const p = this.reloadProgress();
    while (this.reloadCue < cues.length && p >= cues[this.reloadCue][0]) {
      Sound.play(cues[this.reloadCue][1], this.x, this.y);
      this.reloadCue++;
    }
  }

  updateBurst(world, dt) {
    if (this.burstLeft <= 0) return;
    this.burstTimer -= dt;
    if (this.burstTimer > 0) return;
    const item = this.inventory.current();
    if (!item || item.ammoInMag <= 0 || this.isReloading()) {
      this.burstLeft = 0;
      return;
    }
    item.ammoInMag--;
    fireWeapon(world, this, item);
    this.burstLeft--;
    this.burstTimer = WEAPONS[item.weaponId].burstDelay;
    if (item.ammoInMag <= 0) {
      this.burstLeft = 0;
      this.startReload();
    }
  }

  // The minigun winds up while the trigger is held and winds down when released.
  updateSpin(dt) {
    const stats = this.heldStats();
    if (!stats || !stats.spinUp) {
      this.spin = 0;
      return;
    }
    const before = this.spin;
    if (this.triggerHeld && !this.isReloading()) this.spin = Math.min(1, this.spin + dt / stats.spinUp);
    else this.spin = Math.max(0, this.spin - dt / (stats.spinUp * 0.7));
    // The dev-only Minigun Sniper passes for a sniper: only its holder hears it spin (a sound with
    // no position goes to just them online).
    const at = stats.publicAs ? [] : [this.x, this.y];
    if (before === 0 && this.spin > 0) Sound.play('spinUp', ...at);
    if (this.spin > before) this.spinDownPlayed = false;
    else if (!this.spinDownPlayed && before > 0.4 && this.spin < before) {
      this.spinDownPlayed = true;
      Sound.play('spinDown', ...at);
    }
    this.spinAngle += dt * this.spin * 45;
  }

  updateStatus(world, dt) {
    if (world.time < this.slowUntil && Math.random() < dt * 12) world.effects.frost(this.x + rand(-16, 16), this.y + rand(-16, 16));
    if (isFrozen(world, this) && Math.random() < dt * 10) world.effects.frost(this.x + rand(-20, 20), this.y + rand(-20, 20));
    mythicAura(world, this, dt);
    const p = this.poison;
    if (!p) return;
    if (world.time >= p.until || !this.alive) {
      this.poison = null;
      return;
    }
    p.tick -= dt;
    if (Math.random() < dt * 8) world.effects.poisonPuff(this.x + rand(-14, 14), this.y - 10);
    if (p.tick <= 0) {
      p.tick = 0.5;
      damageCharacter(world, this, p.dps * 0.5, p.attacker, p.source);
    }
  }

  // Eases toward the wanted direction (length 0..1): quick to start, a short glide to stop.
  // Each axis moves separately and the velocity is rebuilt from where the body actually
  // ended up, so running into a wall slides along it instead of sticking.
  move(world, dirX, dirY, dt) {
    this.stride(world, dt, this.walk(world, dirX, dirY, dt));
  }

  // Just the movement. Online, your browser runs this again for every input the server hasn't
  // answered yet, so it must depend on nothing but the character, its input and the map.
  walk(world, dirX, dirY, dt) {
    const stats = this.heldStats();
    let multiplier = this.healing ? CONFIG.healMoveMultiplier : 1;
    if (world.time < this.slowUntil) multiplier *= 1 - WEAPONS.snowballLauncher.slow.amount;
    if (isShrunk(world, this)) multiplier *= WEAPONS.shrinkRay.shrink.speed;
    if (this.downed) multiplier *= SQUADS.crawlSpeed;
    // Frozen solid: no walking, though a blast can still shove the ice block.
    if (isFrozen(world, this)) multiplier = 0;
    if (stats && stats.spinUp && this.spin > 0.05) multiplier *= stats.firingMoveMultiplier;
    if (this.charging) multiplier *= 0.7;
    const wet = hazardAt(world.map, this.x, this.y) === 'water';
    if (wet) multiplier *= HAZARDS.water.slow;
    // Scouts run faster, Tanks a little slower (CHARACTERS in config.js).
    multiplier *= trait(this, 'speed');
    const speed = CONFIG.moveSpeed * multiplier;
    const pushing = dirX !== 0 || dirY !== 0;
    const k = Math.min(1, dt * (pushing ? CONFIG.acceleration : CONFIG.friction));
    this.vx += (dirX * speed - this.vx) * k;
    this.vy += (dirY * speed - this.vy) * k;
    const startX = this.x;
    const startY = this.y;
    // Knockback from hits rides on top of walking and fades quickly.
    const kb = Math.exp(-dt * 10);
    this.x += (this.vx + this.kbx) * dt;
    resolveCollisions(world.map, this, this.radius);
    this.y += (this.vy + this.kby) * dt;
    resolveCollisions(world.map, this, this.radius);
    this.kbx *= kb;
    this.kby *= kb;
    if (dt > 0) {
      this.vx = (this.x - startX) / dt - this.kbx;
      this.vy = (this.y - startY) / dt - this.kby;
    }
    return wet;
  }

  // The walk cycle, footsteps and splashes that go with it.
  stride(world, dt, wet) {
    const moving = Math.hypot(this.vx, this.vy);
    // Lean a little into the direction of travel.
    const leanTarget = clamp(this.vx / CONFIG.moveSpeed, -1, 1) * 0.12;
    this.lean += (leanTarget - this.lean) * Math.min(1, dt * 10);
    if (moving > 30) {
      this.walkPhase += dt * moving * 0.05;
      const step = Math.floor(this.walkPhase / Math.PI);
      if (step !== this.stepCount) {
        this.stepCount = step;
        footstep(world, this, moving);
      }
    }
    if (wet && moving > 30 && Math.random() < dt * 10) {
      world.effects.burst(this.x + rand(-12, 12), this.y + rand(4, 14), { count: 3, speed: [30, 90], life: [0.25, 0.45], size: [2.5, 5], colors: ['#ffffff', '#bfe9f7'], drag: 4 });
    }
  }

  switchSlot(index) {
    const inv = this.inventory;
    const next = index === MELEE_SLOT ? inv.melee : inv.weapons[index];
    if (!next || next === inv.held()) return;
    inv.active = index;
    this.reloadTimer = 0;
    this.charge = 0;
    this.charging = false;
    this.burstLeft = 0;
    this.spin = 0;
    this.slotChangeTime = performance.now() / 1000;
    this.switchTimer = CONFIG.weaponSwitchTime;
    Sound.play(next.kind === 'melee' ? 'switchMelee' : 'switch', this.x, this.y);
  }

  // Mouse wheel order: melee, then gun slots 1 to 5, skipping empty ones.
  cycleSlot(direction) {
    const inv = this.inventory;
    const order = [MELEE_SLOT, ...inv.weapons.map((w, i) => (w ? i : null)).filter(i => i !== null)];
    const held = inv.held() === inv.melee ? MELEE_SLOT : inv.active;
    const at = order.indexOf(held);
    this.switchSlot(order[(at + direction + order.length * 2) % order.length]);
  }

  // Tries to use the held weapon. Returns true if a shot (or a swing) went out.
  tryFire(world, pressed) {
    const item = this.currentWeapon();
    if (this.switchTimer > 0 || isFrozen(world, this) || this.downed) return false;
    if (item.kind === 'melee') return this.trySwing(world);
    if (this.isReloading()) return false;
    const stats = getWeaponStats(item.weaponId, item.tier);
    if (stats.drawTime) return false;
    if (!stats.auto && !pressed) return false;
    if (this.fireCooldown > 0 || this.burstLeft > 0) return false;
    if (item.ammoInMag <= 0) {
      if (!this.startReload() && pressed && this.isPlayer) Sound.play('empty');
      return false;
    }
    if (stats.spinUp && this.spin < 1) return false;
    this.cancelHeal();
    this.emote = null;
    item.ammoInMag--;
    if (!stats.silent) this.revealedUntil = world.time + CONFIG.revealTime;
    this.fireCooldown = 1 / stats.fireRate;
    fireWeapon(world, this, item);
    if (stats.burst) {
      this.burstLeft = stats.burst - 1;
      this.burstTimer = stats.burstDelay;
    }
    if (item.ammoInMag <= 0 && this.burstLeft <= 0) this.startReload();
    return true;
  }

  trySwing(world) {
    if (this.fireCooldown > 0 || this.swingTime > 0) return false;
    this.cancelHeal();
    this.fireCooldown = MELEE_STATS.cooldown;
    this.swingTime = MELEE_STATS.swingTime;
    this.swingHitDone = false;
    this.revealedUntil = world.time + CONFIG.revealTime;
    world.effects.slash(this.x, this.y, this.aim, this.radius + MELEE_STATS.reach * 0.75, '#ffffff');
    Sound.play('swing', this.x, this.y);
    return true;
  }

  // Bow: holding the trigger draws the string, releasing fires with that much power.
  holdBow(world, dt) {
    const item = this.inventory.current();
    if (!item || this.switchTimer > 0 || this.isReloading() || this.fireCooldown > 0) return;
    if (item.ammoInMag <= 0) {
      this.startReload();
      return;
    }
    if (!this.charging) {
      this.charging = true;
      this.cancelHeal();
      Sound.play('bowDraw', this.x, this.y);
    }
    this.charge = Math.min(1, this.charge + dt / WEAPONS[item.weaponId].drawTime);
  }

  releaseBow(world) {
    if (!this.charging) return false;
    const item = this.inventory.current();
    const charge = this.charge;
    this.charging = false;
    this.charge = 0;
    if (!item || item.ammoInMag <= 0 || charge < 0.12) return false;
    item.ammoInMag--;
    this.revealedUntil = world.time + CONFIG.revealTime;
    this.fireCooldown = 1 / WEAPONS[item.weaponId].fireRate;
    fireWeapon(world, this, item, charge);
    this.startReload();
    return true;
  }

  startReload() {
    const item = this.inventory.current();
    if (!item || this.isReloading()) return false;
    const stats = getWeaponStats(item.weaponId, item.tier);
    if (item.ammoInMag >= stats.mag || this.inventory.spareAmmo(item) <= 0) return false;
    this.cancelHeal();
    this.charge = 0;
    this.charging = false;
    // Engineers reload slower, Brawlers reload shotguns faster.
    this.reloadTotal = stats.reload * reloadTrait(this, item.weaponId);
    this.reloadTimer = this.reloadTotal;
    this.reloadCue = 0;
    return true;
  }

  finishReload() {
    const item = this.inventory.current();
    this.reloadTimer = 0;
    if (!item) return;
    const stats = getWeaponStats(item.weaponId, item.tier);
    const taken = Math.min(stats.mag - item.ammoInMag, this.inventory.spareAmmo(item));
    item.ammoInMag += taken;
    this.inventory.useSpareAmmo(item, taken);
  }

  reloadProgress() {
    const item = this.inventory.current();
    if (!item || !this.isReloading()) return 0;
    return clamp(1 - this.reloadTimer / (this.reloadTotal || getWeaponStats(item.weaponId, item.tier).reload), 0, 1);
  }

  startHeal(id) {
    if (!id || this.healing || this.downed || this.inventory.consumables[id] <= 0) return false;
    const info = CONSUMABLES[id];
    const value = info.stat === 'health' ? this.health : this.shield;
    if (value >= healCapOf(this, info)) return false;
    this.reloadTimer = 0;
    // Medics heal faster.
    this.healing = { id, time: 0, total: info.useTime * trait(this, 'healTime') };
    Sound.play(info.stat === 'health' ? 'healStart' : 'shieldStart', this.x, this.y);
    return true;
  }

  startOpening(world, chest) {
    if (this.opening && this.opening.chest === chest) return;
    this.cancelHeal();
    this.opening = { chest, time: 0, start: world.time };
  }

  // Getting hurt or walking off stops the opening; it has to start over.
  updateOpening(world, dt) {
    const o = this.opening;
    if (!o) return;
    let stop = null;
    if (o.chest.opened) stop = '';
    else if (this.lastHurt > o.start) stop = 'Opening interrupted';
    else if (dist(this.x, this.y, o.chest.x, o.chest.y) > CONFIG.pickupRange * trait(this, 'reach') + 30) stop = 'Opening cancelled';
    if (stop !== null) {
      this.opening = null;
      if (stop && this.isPlayer) world.toast(stop, '#ff8a8a');
      return;
    }
    o.time += dt;
    if (o.time >= openTimeOf(this)) {
      this.opening = null;
      if (this.isPlayer) world.trackChest('ultimate');
      openChest(world, o.chest, this);
    }
  }

  cancelHeal() {
    this.healing = null;
  }

  finishHeal(world) {
    const id = this.healing.id;
    const info = CONSUMABLES[id];
    this.healing = null;
    if (this.inventory.consumables[id] <= 0) return;
    this.inventory.consumables[id]--;
    const isHealth = info.stat === 'health';
    const cap = healCapOf(this, info);
    if (isHealth) this.health = Math.max(this.health, Math.min(cap, this.health + info.amount));
    else this.shield = Math.max(this.shield, Math.min(cap, this.shield + info.amount));
    const color = isHealth ? '#7ee081' : '#7cc4ff';
    if (this.isPlayer && world.trackProgress) world.trackProgress('heal');
    world.effects.sparkle(this.x, this.y, [color, '#ffffff'], 12);
    Sound.play(isHealth ? 'heal' : 'shield', this.x, this.y);
  }

  // All drawing lives in characterModels.js.
  draw(ctx, time) {
    drawCharacterSafely(ctx, this, time);
  }

  drawHealthBar(ctx) {
    drawCharacterHealthBar(ctx, this);
  }
}

// One footstep: a sound that matches the ground, plus dust, a splash or a print in snow and sand.
function footstep(world, ch, speed) {
  if (!world.focus) return;
  // A Trapper listening out hears (and sees markers for) steps from farther away.
  const hear = Math.max(900, NOISE.range.step * trait(world.player, 'stepHearing'));
  const near = distSq(ch.x, ch.y, Sound.listenerX, Sound.listenerY) < hear * hear;
  if (!near) return;
  const surface = surfaceAt(world.map, ch.x, ch.y);
  // A Trapper's own steps are silent to everyone else (they still hear themselves, softly).
  const silent = hasAbility(ch, 'trapper') && ch !== world.focus;
  if (!silent) {
    if (distSq(ch.x, ch.y, Sound.listenerX, Sound.listenerY) < 900 * 900) Sound.play(`step_${surface}`, ch.x, ch.y, { gain: ch === world.focus ? (hasAbility(ch, 'trapper') ? 0.35 : 1) : 0.7 });
    addNoise(world, ch.x, ch.y, 'step', ch);
  }
  const side = (ch.stepCount % 2 ? 1 : -1) * 7;
  const a = Math.atan2(ch.vy, ch.vx);
  const fx = ch.x - Math.sin(a) * side;
  const fy = ch.y + Math.cos(a) * side + ch.radius * 0.6;
  world.effects.footstep(fx, fy, a, surface, world.theme, speed);
}

// ---- Player controls ----

function findInteractable(world, ch) {
  const range = CONFIG.pickupRange;
  let best = null;
  let bestD = range * range;
  // Engineers reach chests and loot boxes from a bit farther away. Their distance is scaled down
  // so a chest at the edge of their reach still competes fairly with nearby items.
  const reach = trait(ch, 'reach');
  for (const chest of world.chests) {
    if (chest.opened) continue;
    const d = distSq(ch.x, ch.y, chest.x, chest.y) / (reach * reach);
    if (d < bestD) {
      bestD = d;
      best = { type: 'chest', target: chest };
    }
  }
  for (const box of world.lootBoxes) {
    if (world.time < box.born) continue;
    const d = distSq(ch.x, ch.y, box.x, box.y) / (reach * reach);
    if (d < bestD) {
      bestD = d;
      best = { type: 'lootbox', target: box };
    }
  }
  for (const gi of world.itemBuckets.query(ch.x, ch.y, range)) {
    if (gi.taken) continue;
    const d = distSq(ch.x, ch.y, gi.x, gi.y);
    if (d < bestD) {
      bestD = d;
      best = { type: 'item', target: gi };
    }
  }
  // Doors lose ties to loot, so standing in a doorway next to a chest still opens the chest.
  const door = nearestDoor(world, ch);
  if (door && distSq(ch.x, ch.y, door.cx, door.cy) + 400 < bestD) best = { type: 'door', target: door };
  return best;
}

function interact(world, ch) {
  const found = findInteractable(world, ch);
  if (!found) return;
  if (found.type === 'chest' && found.target.ultimate) ch.startOpening(world, found.target);
  else if (found.type === 'chest') {
    if (ch.isPlayer) world.trackChest(found.target.supply ? 'supply' : found.target.tier);
    openChest(world, found.target, ch);
  }
  else if (found.type === 'lootbox') world.menus.openLoot(found.target);
  else if (found.type === 'door') toggleDoor(world, found.target, ch);
  else pickUpGroundItem(world, ch, found.target);
}

function dropCurrentWeapon(world, ch) {
  if (!ch.inventory.current()) return;
  const item = ch.inventory.removeWeapon(ch.inventory.active);
  if (!item) return;
  ch.reloadTimer = 0;
  spawnGroundItem(world, item, ch.x + Math.cos(ch.aim) * 30, ch.y + Math.sin(ch.aim) * 30, false);
}

function updatePlayerControls(game, player, dt) {
  const menuOpen = game.state !== 'playing';
  let dx = 0;
  let dy = 0;
  if (Input.isDown('KeyW')) dy -= 1;
  if (Input.isDown('KeyS')) dy += 1;
  if (Input.isDown('KeyA')) dx -= 1;
  if (Input.isDown('KeyD')) dx += 1;
  const len = Math.hypot(dx, dy) || 1;
  if (player.dropState === 'bus') {
    if (Input.wasPressed('Space') && !menuOpen) jumpOut(game, player);
    return;
  }
  if (player.dropState === 'glide') {
    const dive = !menuOpen && (Input.isDown('ShiftLeft') || Input.isDown('ShiftRight'));
    glideStep(game, player, dx / len, dy / len, dt, dive);
    return;
  }
  player.move(game, dx / len, dy / len, dt);

  // Frozen by a Frost Nova: you can't move, aim, shoot or use anything until it thaws.
  if (isFrozen(game, player)) {
    player.aimingThrow = false;
    return;
  }
  const mouse = game.camera.screenToWorld(Input.mouseX, Input.mouseY);
  player.aim = angleTo(player.x, player.y, mouse.x, mouse.y);
  player.aimDist = dist(player.x, player.y, mouse.x, mouse.y);
  if (!menuOpen) squadPlayerControls(game, player, mouse, dt);
  // Knocked down: you can only crawl and ping.
  if (player.downed) {
    player.aimingThrow = false;
    return;
  }
  if (menuOpen) {
    player.aimingThrow = false;
    player.releaseBow(game);
    return;
  }

  if (Input.mousePressed) player.lastShotPressed = game.time;
  // A click just before the gun is ready still counts, so semi-auto weapons feel responsive.
  const pressed = game.time - player.lastShotPressed < 0.15;
  const stats = player.heldStats();
  if (stats && stats.drawTime) {
    if (Input.mouseDown) player.holdBow(game, dt);
    else player.releaseBow(game);
  } else if (Input.mouseDown || pressed) {
    player.triggerHeld = Input.mouseDown;
    if (player.tryFire(game, pressed)) player.lastShotPressed = -9;
  }

  // Hold G to aim a throwable, release to throw it.
  if (Input.isDown('KeyG')) {
    if (player.inventory.throwable) player.aimingThrow = true;
    else if (Input.wasPressed('KeyG')) game.toast('No throwables', '#ff8a8a');
  } else if (player.aimingThrow) {
    player.aimingThrow = false;
    throwGrenade(game, player, mouse.x, mouse.y);
  }

  for (let i = 0; i < SLOT_COUNT; i++) {
    if (Input.wasPressed(`Digit${i + 1}`)) player.switchSlot(i);
  }
  // In Duos and Squads Q pings (squads.js), so the melee weapon moves to V.
  if (Input.wasPressed('KeyQ') && !isTeamMode(game)) player.switchSlot(MELEE_SLOT);
  if (Input.wasPressed('KeyV')) player.switchSlot(MELEE_SLOT);
  if (Input.wheel) player.cycleSlot(Input.wheel);
  if (Input.wasPressed('KeyR')) player.startReload();
  // Holding E next to a downed teammate revives them instead.
  if (Input.wasPressed('KeyE') && !game.reviveTarget && !game.rebootTarget) interact(game, player);
  if (Input.wasPressed('KeyB') && player.startEmote(player.cosmetics && player.cosmetics.emote, game.time)) Sound.play('emote');
  if (Input.wasPressed('KeyX')) dropCurrentWeapon(game, player);
  if (Input.wasPressed('KeyF')) {
    const id = player.inventory.bestHeal(player.health, player.shield, player);
    if (!id) game.toast('Nothing to heal with', '#ff8a8a');
    else player.startHeal(id);
  }
}
