import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const distIndex = path.join(repoRoot, 'dist', 'index.html');

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

async function stopServer(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return;
  child.kill('SIGTERM');
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      resolve();
    }, 3000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

test('Express 5 server handles smoke-tested error responses and serves index.html for an unknown GET', async () => {
  if (!existsSync(distIndex)) {
    execFileSync('bun', ['run', 'build'], { cwd: repoRoot, stdio: 'ignore' });
  }

  const port = await getFreePort();
  const child = spawn('bun', ['server.ts'], {
    cwd: repoRoot,
    env: { ...process.env, NODE_ENV: 'production', PORT: String(port), GEMINI_API_KEY: '' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });

  let stderr = '';
  let spawnError: Error | null = null;
  child.once('error', (error) => {
    spawnError = error;
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString();
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    let ready = false;
    for (let attempt = 0; attempt < 100 && child.exitCode === null && !spawnError; attempt += 1) {
      try {
        const res = await fetch(`${baseUrl}/api/health`);
        if (res.ok) {
          ready = true;
          break;
        }
      } catch {
        // Server is still starting.
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.equal(ready, true, `Server did not start: ${spawnError ?? stderr}`);

    // Express 5 leaves req.body undefined when no JSON body is parsed; the handler must answer 400, not 500.
    const signRes = await fetch(`${baseUrl}/api/attestation/sign`, { method: 'POST' });
    assert.equal(signRes.status, 400);
    const signBody = (await signRes.json()) as { error?: string };
    assert.match(signBody.error ?? '', /payloadHash/);

    // Express 5 rejects the old "*" route string; an unknown path must return the built SPA index.html.
    const spaRes = await fetch(`${baseUrl}/route-that-does-not-exist`);
    assert.equal(spaRes.status, 200);
    assert.match(spaRes.headers.get('content-type') ?? '', /^text\/html/);
    assert.equal(await spaRes.text(), readFileSync(distIndex, 'utf8'));

    // Malformed JSON and bodies over the 16 KB attestation limit are rejected by the body parser.
    const badJsonRes = await fetch(`${baseUrl}/api/attestation/sign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad',
    });
    assert.equal(badJsonRes.status, 400);

    const bigBodyRes = await fetch(`${baseUrl}/api/attestation/sign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payloadHash: 'a'.repeat(64), pad: 'x'.repeat(20_000) }),
    });
    assert.equal(bigBodyRes.status, 413);

    // A nonce signs once and is rejected with 409 when reused.
    const signRequest = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        payloadHash: 'a'.repeat(64),
        nonce: randomUUID(),
        timestampMs: Date.now(),
      }),
    };
    const firstSignRes = await fetch(`${baseUrl}/api/attestation/sign`, signRequest);
    assert.equal(firstSignRes.status, 200);
    const replayRes = await fetch(`${baseUrl}/api/attestation/sign`, signRequest);
    assert.equal(replayRes.status, 409);

    // With no BYOK header and an empty GEMINI_API_KEY, the chat route must answer 401.
    const noKeyRes = await fetch(`${baseUrl}/api/gemini/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'hello' }),
    });
    assert.equal(noKeyRes.status, 401);
  } finally {
    await stopServer(child);
  }
});
