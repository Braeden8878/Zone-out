// A small WebSocket server (RFC 6455) on top of Node's own http module, so the game server has
// no packages to install. Text messages only, which is all the game uses.

const crypto = require('crypto');
const { EventEmitter } = require('events');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MESSAGE = 256 * 1024;

class Socket extends EventEmitter {
  constructor(socket, ip) {
    super();
    this.socket = socket;
    this.ip = ip;
    this.open = true;
    this.buffer = Buffer.alloc(0);
    this.fragments = null;
    socket.setNoDelay(true);
    socket.on('data', data => this.onData(data));
    socket.on('close', () => this.closed());
    socket.on('error', () => this.closed());
    socket.on('drain', () => this.emit('drain'));
  }

  // Bytes waiting to go out: a client on a slow connection builds this up.
  get buffered() {
    return this.socket.writableLength;
  }

  send(text) {
    if (!this.open) return;
    const payload = Buffer.from(text, 'utf8');
    this.socket.write(Buffer.concat([frameHeader(0x1, payload.length), payload]));
  }

  close(code = 1000) {
    if (!this.open) return;
    const body = Buffer.alloc(2);
    body.writeUInt16BE(code, 0);
    try {
      this.socket.write(Buffer.concat([frameHeader(0x8, 2), body]));
      this.socket.end();
    } catch (err) {
      // Already gone.
    }
    this.closed();
  }

  closed() {
    if (!this.open) return;
    this.open = false;
    this.socket.destroy();
    this.emit('close');
  }

  onData(data) {
    this.buffer = Buffer.concat([this.buffer, data]);
    while (this.open) {
      const frame = readFrame(this.buffer);
      if (!frame) break;
      if (frame.error) {
        this.close(1002);
        return;
      }
      this.buffer = this.buffer.subarray(frame.size);
      this.onFrame(frame);
    }
  }

  onFrame({ fin, opcode, payload }) {
    if (opcode === 0x8) {
      this.close();
      return;
    }
    if (opcode === 0x9) {
      this.socket.write(Buffer.concat([frameHeader(0xA, payload.length), payload]));
      return;
    }
    if (opcode === 0xA) return;
    if (opcode === 0x1 || opcode === 0x2) this.fragments = [payload];
    else if (opcode === 0x0 && this.fragments) this.fragments.push(payload);
    else return;
    const size = this.fragments.reduce((n, b) => n + b.length, 0);
    if (size > MAX_MESSAGE) {
      this.close(1009);
      return;
    }
    if (!fin) return;
    const message = Buffer.concat(this.fragments).toString('utf8');
    this.fragments = null;
    this.emit('message', message);
  }
}

function frameHeader(opcode, length) {
  if (length < 126) return Buffer.from([0x80 | opcode, length]);
  if (length < 65536) {
    const b = Buffer.alloc(4);
    b[0] = 0x80 | opcode;
    b[1] = 126;
    b.writeUInt16BE(length, 2);
    return b;
  }
  const b = Buffer.alloc(10);
  b[0] = 0x80 | opcode;
  b[1] = 127;
  b.writeBigUInt64BE(BigInt(length), 2);
  return b;
}

// One frame from the start of the buffer, or null if it hasn't all arrived yet.
function readFrame(buf) {
  if (buf.length < 2) return null;
  const fin = (buf[0] & 0x80) !== 0;
  const opcode = buf[0] & 0x0f;
  const masked = (buf[1] & 0x80) !== 0;
  let length = buf[1] & 0x7f;
  let offset = 2;
  if (length === 126) {
    if (buf.length < 4) return null;
    length = buf.readUInt16BE(2);
    offset = 4;
  } else if (length === 127) {
    if (buf.length < 10) return null;
    const big = buf.readBigUInt64BE(2);
    if (big > BigInt(MAX_MESSAGE)) return { error: true };
    length = Number(big);
    offset = 10;
  }
  // Browsers always mask what they send.
  if (!masked) return { error: true };
  if (buf.length < offset + 4 + length) return null;
  const mask = buf.subarray(offset, offset + 4);
  offset += 4;
  const payload = Buffer.alloc(length);
  for (let i = 0; i < length; i++) payload[i] = buf[offset + i] ^ mask[i & 3];
  return { fin, opcode, payload, size: offset + length };
}

// Upgrades http requests on `path` to WebSockets and emits 'connection' with each Socket.
class WebSocketServer extends EventEmitter {
  constructor(httpServer, path = '/ws') {
    super();
    httpServer.on('upgrade', (req, socket) => {
      const key = req.headers['sec-websocket-key'];
      const url = (req.url || '').split('?')[0];
      if (url !== path || !key || (req.headers.upgrade || '').toLowerCase() !== 'websocket') {
        socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
        return;
      }
      const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');
      socket.write([
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '', '',
      ].join('\r\n'));
      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
      this.emit('connection', new Socket(socket, ip));
    });
  }
}

module.exports = { WebSocketServer };
