// Loads the browser game's own scripts into Node, so the server runs the exact same rules as single
// player. The browser-only parts (canvas, audio, the page) get small stand-ins.
//
// All the scripts are joined into the body of one function, in the order index.html loads them.
// That gives them one shared scope (like a page's scripts share one), and every match gets its own
// fresh copy of it. (A `vm` context would also work, but every global lookup in one is slow.)

const fs = require('fs');
const path = require('path');

const GAME_DIR = path.join(__dirname, '..');

// The browser's side of online play, the dev panel and the graphics layer: the server doesn't need them.
const BROWSER_ONLY = new Set(['js/online.js', 'js/devPanel.js', 'js/graphics.js', 'js/characterFx.js', 'js/recordedSounds.js']);

// The scripts in the order index.html loads them.
function scriptList() {
  const html = fs.readFileSync(path.join(GAME_DIR, 'index.html'), 'utf8');
  return [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]).filter(src => !BROWSER_ONLY.has(src))
    .map(src => path.join(GAME_DIR, src));
}

// A value that accepts any property read, call or assignment: stands in for canvas contexts,
// gradients and the like, which the server never looks at.
function anything() {
  const fn = function () {};
  const proxy = new Proxy(fn, {
    get(target, key) {
      if (key === Symbol.toPrimitive) return () => 0;
      if (key === 'width' || key === 'height' || key === 'length') return 0;
      if (key === 'data') return new Uint8ClampedArray(4);
      if (key === 'then') return undefined;
      return proxy;
    },
    set() { return true; },
    apply() { return proxy; },
    construct() { return proxy; },
  });
  return proxy;
}

function fakeElement() {
  return {
    style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    children: [], hidden: true, width: 0, height: 0, textContent: '', innerHTML: '', value: '',
    getContext: () => anything(),
    addEventListener() {}, removeEventListener() {}, append() {}, appendChild() {}, remove() {},
    querySelector: () => fakeElement(), querySelectorAll: () => [], setAttribute() {}, getAttribute: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
    toDataURL: () => '',
  };
}

// The names the stand-ins are passed in as. They shadow anything Node itself has by that name.
const BROWSER = {
  window: null, document: null, localStorage: null, Image: null, OffscreenCanvas: null, Path2D: null,
  requestAnimationFrame: null, cancelAnimationFrame: null, innerWidth: 1600, innerHeight: 900, devicePixelRatio: 1,
  location: null, navigator: null, addEventListener: null, removeEventListener: null, AudioContext: undefined,
  webkitAudioContext: undefined, alert: null,
};

let compiled = null;

function compile(extraFiles, exportNames) {
  const files = scriptList().concat(extraFiles);
  const body = files.map(f => `// ---- ${path.basename(f)} ----\n${fs.readFileSync(f, 'utf8')}`).join('\n;\n') +
    `\n;return { ${exportNames.map(n => `${n}: typeof ${n} === 'undefined' ? undefined : ${n}`).join(', ')} };`;
  // eslint-disable-next-line no-new-func
  return new Function(...Object.keys(BROWSER), body);
}

const EXPORTS = ['createServerMatch', 'CONFIG', 'MAP_THEMES', 'DIFFICULTIES', 'SQUAD_MODES', 'WEAPONS', 'RARITIES',
  'MELEE', 'SKINS', 'COSMETICS', 'CHARACTERS', 'devPasswordHash', 'DEV', 'NET', 'NetEncoder', 'NET_SKIP_WORLD', 'netStatics', 'maxTierOf'];

function createSandbox(extraFiles = [path.join(__dirname, 'world.js')]) {
  if (!compiled) compiled = compile(extraFiles, EXPORTS);
  const memory = new Map();
  const env = { ...BROWSER };
  env.window = env;
  env.document = {
    createElement: () => fakeElement(),
    getElementById: () => fakeElement(),
    querySelector: () => fakeElement(),
    querySelectorAll: () => [],
    body: fakeElement(),
    addEventListener() {},
  };
  env.localStorage = {
    getItem: k => (memory.has(k) ? memory.get(k) : null),
    setItem: (k, v) => memory.set(k, String(v)),
    removeItem: k => memory.delete(k),
  };
  env.Image = function () { return fakeElement(); };
  env.OffscreenCanvas = function () { return fakeElement(); };
  env.Path2D = function () { return anything(); };
  env.requestAnimationFrame = () => 0;
  env.cancelAnimationFrame = () => {};
  env.location = { href: 'server', search: '', hostname: 'server' };
  env.navigator = { userAgent: 'node' };
  env.addEventListener = () => {};
  env.removeEventListener = () => {};
  env.alert = () => {};
  return compiled(...Object.keys(BROWSER).map(k => env[k]));
}

module.exports = { createSandbox, GAME_DIR };
