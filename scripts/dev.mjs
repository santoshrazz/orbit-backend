import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { ensureEnvFile, dependencyFingerprint } from './dev-utils.mjs';

// Backend-only launcher. No frontend source, packages or directory layout is required.
const directory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const children = new Set();
let stopping = false;

const run = (command, args, env = process.env) => new Promise((resolve, reject) => {
  if (stopping) return reject(new Error('Startup cancelled.'));
  const child = spawn(command, args, {
    cwd: directory, env, stdio: 'inherit', detached: process.platform !== 'win32',
  });
  children.add(child);
  child.once('error', error => { children.delete(child); reject(error); });
  child.once('exit', (code, signal) => {
    children.delete(child);
    if (stopping || code === 0) resolve();
    else reject(new Error(`${command} ${args.join(' ')} exited (${signal || code}).`));
  });
});

const stop = async () => {
  if (stopping) return;
  stopping = true;
  await Promise.all([...children].map(child => new Promise(resolve => {
    if (!child.pid || child.exitCode !== null) return resolve();
    const kill = signal => {
      try {
        if (process.platform === 'win32') child.kill(signal);
        else process.kill(-child.pid, signal);
      } catch (error) { if (error.code !== 'ESRCH') console.error(error.message); }
    };
    const timer = setTimeout(() => { kill('SIGKILL'); resolve(); }, 12000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    kill('SIGTERM');
  })));
};
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => { void stop().then(() => process.exit(0)); });
}

try {
  if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Node.js 22 or newer is required; Node 22 matches CI.');
  ensureEnvFile(directory, true);
  const marker = path.join(directory, 'node_modules/.cache/orbithr-setup');
  const fingerprint = dependencyFingerprint(directory, 'pnpm-lock.yaml');
  if (process.argv.includes('--install') || !fs.existsSync(marker) || fs.readFileSync(marker, 'utf8') !== fingerprint) {
    await run('pnpm', ['install', '--frozen-lockfile']);
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(marker, fingerprint);
  }

  const require = createRequire(path.join(directory, 'package.json'));
  const { parse } = require('dotenv');
  const local = {};
  for (const name of ['.env', '.env.development', '.env.worktree', '.env.local']) {
    const file = path.join(directory, name);
    if (fs.existsSync(file)) Object.assign(local, parse(fs.readFileSync(file)));
  }
  const env = { ...local, ...process.env };
  if (env.NODE_ENV && env.NODE_ENV !== 'development') throw new Error('dev:local requires NODE_ENV=development (or unset).');
  env.NODE_ENV = 'development';
  // The development convenience command only provisions local services and applies local migrations.
  if (!['localhost', '127.0.0.1', '::1'].includes(env.DB_HOST)) throw new Error('dev:local requires a local DB_HOST. Use explicit startup commands for an external database.');
  await run('docker', ['compose', '--env-file', '.env', '-f', 'docker/docker-compose-dev.yml', 'up', '-d', '--wait', '--wait-timeout', '120'], env);
  await run('pnpm', ['run', 'db:provision:local'], env);
  await run('pnpm', ['run', 'migrate:up'], env);
  const runtimeEnv = { ...env };
  for (const key of Object.keys(runtimeEnv)) {
    if (key.startsWith('MIGRATION_DB_') || key.startsWith('DB_BOOTSTRAP_')) delete runtimeEnv[key];
  }
  console.log('Starting the restricted backend. API startup does not run migrations.');
  console.log('Local services remain running after Ctrl+C; use pnpm services:down to stop them without deleting database volumes.');
  await run('pnpm', ['run', 'start:dev'], runtimeEnv);
} catch (error) {
  console.error(`Backend startup failed: ${error.message}`);
  await stop();
  process.exitCode = 1;
}
