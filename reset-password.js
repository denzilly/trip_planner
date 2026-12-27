#!/usr/bin/env node
'use strict';
// Admin command: set a new password for an existing account.
//
//   node reset-password.js            list accounts
//   node reset-password.js <name>     prompt for a new password (input is hidden)
//
// Piped input also works, e.g. for scripts: `echo 'new pass' | node reset-password.js bart`.
// In Docker: docker exec -it trip-planner node reset-password.js <name>
const { db } = require('./db');
const { hashPassword, MIN_PASSWORD_LENGTH } = require('./passwords');

function readHidden(question) {
  const { stdin, stdout } = process;
  return new Promise((resolve) => {
    stdout.write(question);
    let input = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\u0003') { stdout.write('\n'); process.exit(130); } // Ctrl+C
        if (ch === '\r' || ch === '\n' || ch === '\u0004') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          stdout.write('\n');
          return resolve(input);
        }
        if (ch === '\u007f' || ch === '\b') input = input.slice(0, -1);
        else input += ch;
      }
    };
    stdin.on('data', onData);
  });
}

async function readPiped() {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data.split(/\r?\n/)[0];
}

async function main() {
  const name = (process.argv[2] || '').trim();
  if (!name) {
    const users = db.prepare('SELECT name, created_at FROM users ORDER BY name').all();
    console.log('Usage: node reset-password.js <name>\n');
    console.log(users.length ? 'Accounts:\n' + users.map((u) => `  ${u.name}  (created ${u.created_at})`).join('\n') : 'No accounts yet.');
    return;
  }

  const user = db.prepare('SELECT id, name FROM users WHERE name = ?').get(name);
  if (!user) {
    console.error(`No account named "${name}". Run without a name to list accounts.`);
    process.exitCode = 1;
    return;
  }

  let pw;
  if (process.stdin.isTTY) {
    pw = await readHidden(`New password for ${user.name}: `);
    if (pw.length >= MIN_PASSWORD_LENGTH && (await readHidden('Repeat it: ')) !== pw) {
      console.error('Passwords do not match. Nothing changed.');
      process.exitCode = 1;
      return;
    }
  } else {
    pw = await readPiped();
  }

  if (pw.length < MIN_PASSWORD_LENGTH) {
    console.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters. Nothing changed.`);
    process.exitCode = 1;
    return;
  }

  db.prepare('UPDATE users SET pass = ? WHERE id = ?').run(hashPassword(pw), user.id);
  console.log(`Password updated for ${user.name}.`);
}

main();
