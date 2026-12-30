// Testing only: makes this server behave like a small free host reached over real home internet, so
// lag shows up on one computer the way it does for real players. Off unless ZONE_OUT_SIM is set.
//
//   ZONE_OUT_SIM=1                                     everything, with the usual values below
//   ZONE_OUT_SIM="ping=80-150,jitter=20-50,loss=1-3"   just the connection
//   ZONE_OUT_SIM="cpu=10"                              just the slow server
//
//   ping    round trip in ms. Each player gets their own value from the range.
//   jitter  up to this many extra ms on every message, each way.
//   loss    percent of messages lost. The game's connection (TCP) never drops a message: it sends it
//           again, and everything behind it waits. So a lost one arrives late and the rest bunch up.
//   cpu     percent of one CPU core the server may use, in 100 ms slices like a hosting container:
//           once a slice's share is used up, the whole server stops until the next slice.
//   slow    how many times slower the host's core is than this computer's (1.2 by default, which matches what Render's free plan did in December 2026).

const net = require('net');
const os = require('os');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

const USUAL = { ping: [80, 150], jitter: [20, 50], loss: [1, 3], cpu: [10, 10], slow: [1.2, 1.2] };

function readSettings(text) {
  if (!text || text === '0') return null;
  if (!text.includes('=')) return USUAL;
  const out = { ping: [0, 0], jitter: [0, 0], loss: [0, 0], cpu: [0, 0], slow: USUAL.slow };
  for (const part of text.split(',')) {
    const [key, value] = part.split('=').map(s => s.trim());
    if (!out[key]) continue;
    const [low, high] = String(value).split('-').map(Number);
    out[key] = [low || 0, Number.isFinite(high) ? high : low || 0];
  }
  return out;
}

const SIM = readSettings(process.env.ZONE_OUT_SIM);
const pick = ([low, high]) => low + Math.random() * (high - low);

const lagging = !!SIM && !!(SIM.ping[1] || SIM.jitter[1] || SIM.loss[1]);

// One direction of one connection: data arrives late, unevenly, and always in order.
function lane(link, to) {
  const waiting = [];
  let due = 0;
  const wake = () => setTimeout(() => {
    const now = performance.now();
    while (waiting.length && waiting[0].due <= now + 0.5) {
      const { data } = waiting.shift();
      if (data) to.write(data);
      else to.end();
    }
    if (waiting.length) wake();
  }, Math.max(1, waiting[0].due - performance.now()));
  return data => {
    let late = link.ping / 2 + Math.random() * link.jitter;
    // Noticing the loss and sending again takes a round trip and a bit.
    if (Math.random() < link.loss) late += link.ping + 100;
    due = Math.max(performance.now() + late, due);
    waiting.push({ due, data });
    if (waiting.length === 1) wake();
  };
}

// The bad connection runs on its own thread, between the players and the server, so it keeps
// going (like the real internet) while the slow server is stopped.
function relay({ port, host, inside }) {
  net.createServer(player => {
    const link = { ping: pick(SIM.ping), jitter: pick(SIM.jitter), loss: pick(SIM.loss) / 100 };
    const server = net.connect(inside, '127.0.0.1');
    for (const [from, to] of [[player, server], [server, player]]) {
      const send = lane(link, to);
      from.setNoDelay(true);
      from.on('data', send);
      from.on('end', () => send(null));
      from.on('error', () => to.destroy());
      from.on('close', () => setTimeout(() => to.destroy(), 1000));
    }
  }).listen(port, host, () => parentPort.postMessage('ready'));
}

// Starts the game's server on `port`, behind the bad connection if it's on.
function listen(server, port, host, ready) {
  if (!lagging) {
    server.listen(port, host, ready);
    return;
  }
  server.listen(0, '127.0.0.1', () => {
    const thread = new Worker(__filename, { workerData: { badnet: { port, host, inside: server.address().port } } });
    thread.once('message', ready);
    thread.on('error', err => { throw err; });
  });
}

const SLICE = 100;
const budget = { slice: 0, used: 0, stopped: 0 };
const sleeper = new Int32Array(new SharedArrayBuffer(4));

// Keep this computer's other programs from slowing the test down: the limit below should be the only one.
if (SIM && SIM.cpu[0]) {
  try {
    os.setPriority(os.constants.priority.PRIORITY_HIGH);
  } catch (err) {
    // Not allowed here: the numbers are just a little noisier.
  }
}

// Runs a piece of the server's work, then stops the server for as long as the host would have.
function work(fn) {
  if (!SIM || !SIM.cpu[0]) return fn();
  const t0 = performance.now();
  const result = fn();
  const t1 = performance.now();
  const share = SIM.cpu[0] / 100 * SLICE;
  const slice = Math.floor(t0 / SLICE);
  if (slice !== budget.slice) {
    budget.used = 0;
    budget.slice = slice;
  }
  budget.used += (t1 - t0) * SIM.slow[0];
  if (budget.used >= share) {
    const slices = Math.floor(budget.used / share);
    const until = (slice + slices) * SLICE;
    budget.used -= slices * share;
    budget.slice = slice + slices;
    if (until > t1) {
      budget.stopped += until - t1;
      Atomics.wait(sleeper, 0, 0, until - t1);
    }
  }
  return result;
}

function describe() {
  if (!SIM) return null;
  const r = ([a, b]) => (a === b ? `${a}` : `${a}-${b}`);
  return `ping ${r(SIM.ping)} ms, jitter ${r(SIM.jitter)} ms, loss ${r(SIM.loss)}%, CPU ${SIM.cpu[0] ? `${SIM.cpu[0]}% of a core ${SIM.slow[0]}x slower` : 'not limited'}`;
}

if (!isMainThread && workerData && workerData.badnet) relay(workerData.badnet);

module.exports = { listen, work, describe };
