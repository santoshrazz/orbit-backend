import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureEnvFile } from './dev-utils.mjs';

if (Number(process.versions.node.split('.')[0]) < 22) {
  throw new Error('Use Node.js 22 or newer; Node 22 matches CI.');
}
const directory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
console.log(ensureEnvFile(directory, true)
  ? 'Created backend .env with a private local signing secret. Add your existing Resend settings when needed.'
  : 'Kept the existing backend .env unchanged. See .env.example for available settings.');
