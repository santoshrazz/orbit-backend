import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

export const ensureEnvFile = (directory, backend = false) => {
  const destination = path.join(directory, '.env');
  if (fs.existsSync(destination)) return false;
  let content = fs.readFileSync(path.join(directory, '.env.example'), 'utf8');
  if (backend) content = content
    .replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${randomBytes(32).toString('hex')}`)
    .replace(/^AUTH_ENCRYPTION_KEY=.*$/m, `AUTH_ENCRYPTION_KEY=${randomBytes(32).toString('hex')}`);
  try {
    fs.writeFileSync(destination, content, { flag: 'wx', mode: 0o600 });
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
};

export const dependencyFingerprint = (directory, lockfile) => createHash('sha256')
  .update(fs.readFileSync(path.join(directory, 'package.json')))
  .update(fs.readFileSync(path.join(directory, lockfile)))
  .update(process.versions.node.split('.')[0])
  .digest('hex');

export const waitFor = async (url, { timeoutMs = 60000, intervalMs = 500, fetcher = fetch, isRunning = () => true } = {}) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isRunning()) throw new Error(`Server exited before becoming ready: ${url}`);
    try {
      const response = await fetcher(url, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return response;
      await response.body?.cancel();
    } catch { /* Retry while dependencies and development servers start. */ }
    await delay(intervalMs);
  }
  throw new Error(`Timed out waiting for ${url}. Check the server output and local service configuration.`);
};
