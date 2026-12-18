// Smooth follow camera with a lead toward the mouse, eased zoom changes and screen shake.

class Camera {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.zoom = 1;
    this.baseZoom = 1;
    this.zoomFactor = 1;
    this.targetZoom = 1;
    this.width = 1;
    this.height = 1;
    this.trauma = 0;
    this.offsetX = 0;
    this.offsetY = 0;
    // A short push away from the aim when firing, which springs back.
    this.kickX = 0;
    this.kickY = 0;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.baseZoom = clamp(width / CONFIG.cameraViewWidth, 0.55, 1.3);
    this.zoom = this.baseZoom * this.zoomFactor;
  }

  snapTo(x, y) {
    this.x = x;
    this.y = y;
  }

  // Zoom is a multiplier on the window-based zoom: below 1 shows more of the map.
  setZoom(factor, instant = false) {
    this.targetZoom = factor;
    if (instant) this.zoomFactor = factor;
  }

  follow(x, y, dt, speed = 8) {
    const k = Math.min(1, dt * speed);
    this.x += (x - this.x) * k;
    this.y += (y - this.y) * k;
    this.zoomFactor += (this.targetZoom - this.zoomFactor) * Math.min(1, dt * 3);
    this.zoom = this.baseZoom * this.zoomFactor;
  }

  // Offset that nudges the view toward where the mouse is pointing.
  mouseLead(mouseX, mouseY) {
    const max = 220;
    return {
      x: clamp(((mouseX - this.width / 2) / this.zoom) * CONFIG.cameraLead, -max, max),
      y: clamp(((mouseY - this.height / 2) / this.zoom) * CONFIG.cameraLead, -max, max),
    };
  }

  shake(amount) {
    this.trauma = Math.min(28, this.trauma + amount);
  }

  kick(angle, amount) {
    this.kickX = clamp(this.kickX - Math.cos(angle) * amount, -24, 24);
    this.kickY = clamp(this.kickY - Math.sin(angle) * amount, -24, 24);
  }

  update(dt) {
    this.trauma = Math.max(0, this.trauma - dt * 45);
    const decay = Math.exp(-dt * 14);
    this.kickX *= decay;
    this.kickY *= decay;
    // Shake is smoothed noise rather than a fresh random jump every frame, so it reads as a
    // rumble instead of jitter.
    const t = performance.now() / 1000;
    const k = this.trauma > 0.3 ? this.trauma : 0;
    this.offsetX = k * (Math.sin(t * 61) * 0.6 + Math.sin(t * 37.3) * 0.4) + this.kickX;
    this.offsetY = k * (Math.sin(t * 53.7) * 0.6 + Math.sin(t * 29.1) * 0.4) + this.kickY;
  }

  apply(ctx, dpr) {
    const z = this.zoom * dpr;
    ctx.setTransform(z, 0, 0, z,
      dpr * (this.width / 2) - (this.x + this.offsetX) * z,
      dpr * (this.height / 2) - (this.y + this.offsetY) * z);
  }

  // World rectangle currently on screen, grown by `margin` pixels.
  view(margin = 0) {
    const halfW = this.width / 2 / this.zoom + margin;
    const halfH = this.height / 2 / this.zoom + margin;
    return { x0: this.x - halfW, y0: this.y - halfH, x1: this.x + halfW, y1: this.y + halfH };
  }

  screenToWorld(sx, sy) {
    return {
      x: this.x + (sx - this.width / 2) / this.zoom,
      y: this.y + (sy - this.height / 2) / this.zoom,
    };
  }
}
