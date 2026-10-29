import { randomBytes, scryptSync } from 'node:crypto';
// Read from stdin, never command arguments or shell history. Example: read -rs PASSWORD; printf '%s' "$PASSWORD" | node scripts/hash-password.mjs; unset PASSWORD
let password = '';for await (const chunk of process.stdin) password += chunk;
password = password.replace(/\r?\n$/, '');
if (password.length < 16 || password.length > 1024) { console.error('Use a password between 16 and 1024 characters.');process.exit(1); }
const salt = randomBytes(16);
console.log('scrypt$'+salt.toString('hex')+'$'+scryptSync(password,salt,64).toString('hex'));
