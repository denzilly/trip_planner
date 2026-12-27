'use strict';
const crypto = require('node:crypto');

// Stored as "<salt hex>$<scrypt hash hex>".
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
const DUMMY_HASH = hashPassword(crypto.randomBytes(8).toString('hex'));
function checkPassword(pw, stored) {
  const [salt, hash] = String(stored || DUMMY_HASH).split('$');
  const got = crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 64);
  const want = Buffer.from(hash, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

const MIN_PASSWORD_LENGTH = 8;

module.exports = { hashPassword, checkPassword, MIN_PASSWORD_LENGTH };
