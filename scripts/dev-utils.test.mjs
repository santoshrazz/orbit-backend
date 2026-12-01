import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ensureEnvFile, dependencyFingerprint, waitFor } from './dev-utils.mjs';

test('setup generates a private local secret once and never overwrites an existing env file', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'orbithr-setup-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(path.join(directory, '.env.example'), 'JWT_SECRET=\nPORT=3000\n');
  assert.equal(ensureEnvFile(directory, true), true);
  const original = fs.readFileSync(path.join(directory, '.env'), 'utf8');
  assert.match(original, /JWT_SECRET=[a-f0-9]{64}/);
  assert.equal(ensureEnvFile(directory, true), false);
  assert.equal(fs.readFileSync(path.join(directory, '.env'), 'utf8'), original);
  assert.equal(fs.statSync(path.join(directory, '.env')).mode & 0o777, 0o600);
});

test('dependency changes invalidate the install fingerprint', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'orbithr-lock-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  fs.writeFileSync(path.join(directory, 'package.json'), '{}');
  fs.writeFileSync(path.join(directory, 'lock'), 'first');
  const before = dependencyFingerprint(directory, 'lock');
  fs.writeFileSync(path.join(directory, 'lock'), 'second');
  assert.notEqual(dependencyFingerprint(directory, 'lock'), before);
});

test('startup retries dependency failures, but stops on timeout or server exit', async () => {
  let attempts = 0;
  const response = await waitFor('http://local/ready', { intervalMs: 1, fetcher: async () => {
    if (++attempts === 1) throw new Error('not listening');
    return new Response('ok');
  } });
  assert.equal(await response.text(), 'ok');
  assert.equal(attempts, 2);
  await assert.rejects(waitFor('http://local/ready', { timeoutMs: 5, intervalMs: 1, fetcher: async () => new Response('', { status: 503 }) }), /Timed out/);
  await assert.rejects(waitFor('http://local/ready', { isRunning: () => false }), /Server exited/);
});
