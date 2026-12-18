// Keyboard and mouse state. "Pressed" entries only last for the frame they happened in.

const Input = {
  keys: new Set(),
  pressed: new Set(),
  mouseX: 0,
  mouseY: 0,
  mouseDown: false,
  mousePressed: false,
  middlePressed: false,
  wheel: 0,

  init(canvas) {
    window.addEventListener('keydown', e => {
      if (e.target.tagName === 'INPUT') return;
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseDown = false;
    });
    window.addEventListener('mousemove', e => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
    });
    canvas.addEventListener('mousedown', e => {
      // The middle button pings in Duos and Squads.
      if (e.button === 1) {
        e.preventDefault();
        this.middlePressed = true;
        return;
      }
      if (e.button !== 0) return;
      this.mouseDown = true;
      this.mousePressed = true;
    });
    window.addEventListener('mouseup', e => {
      if (e.button === 0) this.mouseDown = false;
    });
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      this.wheel += Math.sign(e.deltaY);
    }, { passive: false });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
  },

  isDown(code) {
    return this.keys.has(code);
  },

  wasPressed(code) {
    return this.pressed.has(code);
  },

  // Stops a key press from also triggering something else later in the same frame.
  consume(code) {
    this.pressed.delete(code);
  },

  endFrame() {
    this.pressed.clear();
    this.mousePressed = false;
    this.middlePressed = false;
    this.wheel = 0;
  },
};
