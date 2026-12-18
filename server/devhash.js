// Prints the hash of a dev controls password, for DEV.passwordHash in js/config.js (single player).
//   node server/devhash.js "your new password"
'use strict';
const { createSandbox } = require('./sandbox');

const password = process.argv[2];
if (!password) {
  console.log('Usage: node server/devhash.js "your new password"');
  process.exit(1);
}
const game = createSandbox();
console.log(`Paste this into js/config.js as DEV.passwordHash:\n\n  passwordHash: '${game.devPasswordHash(password)}',\n`);
