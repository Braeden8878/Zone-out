// The storm: a safe circle that waits, then shrinks toward a smaller circle, phase by phase.
// It runs faster as players are eliminated, but every wait and shrink has a minimum length.

class Zone {
  constructor(size) {
    this.size = size;
    const startR = size * 0.72;
    this.startRadius = startR;
    this.current = { x: size / 2, y: size / 2, r: startR };
    this.from = { ...this.current };
    this.next = null;
    this.phase = 0;
    this.state = 'waiting';
    this.timer = ZONE_PHASES[0].wait;
    this.dps = ZONE_PHASES[0].dps;
    this.speed = 1;
    // Above 1 in a Fast Storm match. `surge` is set while a storm surge event is running.
    this.baseSpeed = 1;
    this.surge = false;
    this.elapsed = 0;
    // Seconds since take-off, and the shortest the whole storm may take (a Fast Storm match
    // sets a shorter one).
    this.clock = 0;
    this.minLength = PACING.minMatchLength;
    this.pickNext();
  }

  pickNext() {
    const phase = ZONE_PHASES[this.phase];
    const r = this.startRadius * phase.radius;
    const room = Math.max(0, this.current.r - r) * 0.85;
    const a = rand(0, TAU);
    const d = rand(0, room);
    const size = this.size;
    this.next = {
      x: clamp(this.current.x + Math.cos(a) * d, r + 200, size - r - 200),
      y: clamp(this.current.y + Math.sin(a) * d, r + 200, size - r - 200),
      r,
    };
    if (r <= 0) {
      this.next.x = clamp(this.next.x, 300, size - 300);
      this.next.y = clamp(this.next.y, 300, size - 300);
    }
    // Every bot heads for its own random spot inside the new circle.
    this.version = (this.version || 0) + 1;
  }

  // Full lobby: normal speed. Two players left: STORM_SCALING.fastest. Either way the storm
  // is held back so it can't fully close before `minLength` seconds into the match.
  setSpeed(alive, total) {
    const k = clamp((total - alive) / Math.max(1, total - 2), 0, 1);
    let speed = this.baseSpeed * (1 + (STORM_SCALING.fastest - 1) * k);
    const timeLeft = this.minLength - this.clock;
    const remaining = this.phaseSecondsLeft();
    if (timeLeft > 0 && remaining > 0) speed = Math.min(speed, Math.max(0.5, remaining / timeLeft));
    this.speed = speed;
  }

  // Phase seconds (at normal speed) until the last circle closes.
  phaseSecondsLeft() {
    if (this.state === 'done') return 0;
    let left = this.timer + (this.state === 'waiting' ? ZONE_PHASES[this.phase].shrink : 0);
    for (let i = this.phase + 1; i < ZONE_PHASES.length; i++) left += ZONE_PHASES[i].wait + ZONE_PHASES[i].shrink;
    return left;
  }

  // Shortest the current wait or shrink is allowed to take, in real seconds.
  minDuration() {
    const phase = ZONE_PHASES[this.phase];
    const s = STORM_SCALING;
    if (this.state === 'waiting') return Math.max(phase.wait * s.minFraction, Math.min(phase.wait, s.minWait));
    return Math.max(phase.shrink * s.minFraction, Math.min(phase.shrink, s.minShrink));
  }

  // Real seconds until the current wait or shrink ends at the current speed.
  timeLeft() {
    if (this.state === 'done') return 0;
    return Math.max(this.timer / this.speed, this.minDuration() - this.elapsed);
  }

  // Returns an event name when something changes, so the game can show a banner.
  update(dt) {
    this.clock += dt;
    if (this.state === 'done') return null;
    this.elapsed += dt;
    // `timer` counts phase seconds, which tick faster when the storm is sped up,
    // but never so fast that the phase ends before its minimum length.
    this.timer = Math.max(this.timer - dt * this.speed, Math.min(this.timer, this.minDuration() - this.elapsed));
    const phase = ZONE_PHASES[this.phase];
    if (this.state === 'shrinking') {
      const k = clamp(1 - this.timer / phase.shrink, 0, 1);
      this.current.x = lerp(this.from.x, this.next.x, k);
      this.current.y = lerp(this.from.y, this.next.y, k);
      this.current.r = lerp(this.from.r, this.next.r, k);
    }
    if (this.timer > 0) return null;
    this.elapsed = 0;
    if (this.state === 'waiting') {
      this.state = 'shrinking';
      this.timer = phase.shrink;
      this.from = { ...this.current };
      this.dps = phase.dps;
      return 'shrinking';
    }
    this.current = { ...this.next };
    this.phase++;
    if (this.phase >= ZONE_PHASES.length) {
      this.state = 'done';
      this.phase = ZONE_PHASES.length - 1;
      return 'closed';
    }
    this.state = 'waiting';
    this.timer = ZONE_PHASES[this.phase].wait;
    this.pickNext();
    return 'next';
  }

  isInside(x, y, margin = 0) {
    return distSq(x, y, this.current.x, this.current.y) < Math.max(0, this.current.r - margin) ** 2;
  }

  isInsideNext(x, y, margin = 0) {
    const target = this.next || this.current;
    return distSq(x, y, target.x, target.y) < Math.max(0, target.r - margin) ** 2;
  }

  // Seconds until the edge of the storm reaches the circle it is heading to.
  timeUntilClosed() {
    if (this.state !== 'waiting') return this.timeLeft();
    const phase = ZONE_PHASES[this.phase];
    const s = STORM_SCALING;
    return this.timeLeft() + Math.max(phase.shrink / this.speed, phase.shrink * s.minFraction, Math.min(phase.shrink, s.minShrink));
  }

  // Real seconds until the storm's edge reaches (x, y), assuming the circle keeps shrinking
  // toward the next one in a straight line. Bots use this to decide when to leave.
  timeUntilEdgeReaches(x, y) {
    if (!this.isInside(x, y)) return 0;
    if (this.state === 'done' || !this.next) return Infinity;
    const phase = ZONE_PHASES[this.phase];
    const s = STORM_SCALING;
    const wait = this.state === 'waiting' ? this.timeLeft() : 0;
    const shrink = this.state === 'waiting'
      ? Math.max(phase.shrink / this.speed, phase.shrink * s.minFraction, Math.min(phase.shrink, s.minShrink))
      : this.timeLeft();
    const from = this.current;
    const to = this.next;
    for (let i = 1; i <= 24; i++) {
      const k = i / 24;
      const cx = from.x + (to.x - from.x) * k;
      const cy = from.y + (to.y - from.y) * k;
      const r = from.r + (to.r - from.r) * k;
      if (distSq(x, y, cx, cy) > r * r) return wait + shrink * k;
    }
    return Infinity;
  }

  label() {
    if (this.state === 'done') return 'Zone closed';
    return this.state === 'waiting' ? 'Zone shrinks in' : 'Zone closing';
  }
}
