// Doors: open and close with E (bots open them as they walk through), swing smoothly,
// block movement, bullets and line of sight while closed, and can be shot or blown down.

const DOOR_REACH = 80;

function doorCenter(door) {
  return { x: door.cx, y: door.cy };
}

// The closest working door within reach of a character, or null.
function nearestDoor(world, ch, reach = DOOR_REACH) {
  let best = null;
  let bestD = reach * reach;
  for (const ob of world.map.grid.query(ch.x - reach, ch.y - reach, ch.x + reach, ch.y + reach)) {
    if (ob.kind !== 'door' || ob.dead) continue;
    const d = distSq(ch.x, ch.y, ob.cx, ob.cy);
    if (d < bestD) {
      bestD = d;
      best = ob;
    }
  }
  return best;
}

// Opens or closes a door. A door never closes on someone standing in the doorway.
function setDoorOpen(world, door, open, who = null) {
  if (door.dead || door.open === open) return false;
  if (!open) {
    for (const ch of world.characters) {
      if (!ch.isGrounded() || Math.abs(ch.x - door.cx) > 90 || Math.abs(ch.y - door.cy) > 90) continue;
      if (obstacleOverlapsCircle(door, ch.x, ch.y, ch.radius)) return false;
    }
  }
  door.open = open;
  door.solid = !open;
  door.toggleTime = world.time;
  Sound.play(open ? 'doorOpen' : 'doorClose', door.cx, door.cy);
  addNoise(world, door.cx, door.cy, 'door', who);
  return true;
}

function toggleDoor(world, door, who) {
  return setDoorOpen(world, door, !door.open, who);
}

function updateDoors(world, dt) {
  for (const door of world.map.doors) {
    if (door.dead) continue;
    door.swing = approach(door.swing, door.open ? 1 : 0, dt, 9);
  }
}

// Bots open any closed door just ahead of them on their way through.
function botUseDoors(world, bot, heading) {
  const door = nearestDoor(world, bot, 62);
  if (!door || door.open) return;
  const toward = angleTo(bot.x, bot.y, door.cx, door.cy);
  if (Math.abs(angleDiff(heading, toward)) < 1.2) setDoorOpen(world, door, true, bot);
}
