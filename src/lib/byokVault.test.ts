import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BRAIN_ENDPOINTS,
  getActiveBrain,
  getByokKey,
  getByokKeys,
  installByokFetchInterceptor,
  setActiveBrain,
  setByokKey,
  setByokKeys,
  withByokHeaders,
} from './byokVault';

test('byokVault isolates dual keys and active brain in sessionStorage and injects only on same-origin /api/gemini/* and /api/mercurysi/*', async () => {
  const store = new Map<string, string>();
  const dispatchedEvents: string[] = [];
  const fetchCalls: Array<{
    url: string;
    geminiKey: string | null;
    openKey: string | null;
    brain: string | null;
  }> = [];

  (globalThis as Record<string, unknown>).sessionStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  };

  const mockFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const headers = new Headers(init?.headers);
    fetchCalls.push({
      url,
      geminiKey: headers.get('x-byok-gemini-key'),
      openKey: headers.get('x-byok-open-key'),
      brain: headers.get('x-mercurysi-brain'),
    });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  (globalThis as Record<string, unknown>).window = {
    location: { origin: 'http://localhost:3000' },
    fetch: mockFetch,
    dispatchEvent: (ev: Event) => {
      dispatchedEvents.push(ev.type);
      return true;
    },
  };

  installByokFetchInterceptor();
  setByokKeys('  AIzaTestKey123  ', '  sk-or-test-456  ');
  setActiveBrain(DEFAULT_BRAIN_ENDPOINTS[1]);

  assert.deepEqual(getByokKeys(), { geminiKey: 'AIzaTestKey123', openKey: 'sk-or-test-456' });
  assert.equal(getByokKey(), 'AIzaTestKey123');
  assert.equal(getActiveBrain().id, DEFAULT_BRAIN_ENDPOINTS[1].id);
  assert.equal(dispatchedEvents.includes('mercurysi-vault-updated'), true);

  const merged = withByokHeaders();
  assert.equal(merged.get('x-byok-gemini-key'), 'AIzaTestKey123');
  assert.equal(merged.get('x-byok-open-key'), 'sk-or-test-456');
  assert.equal(merged.get('x-mercurysi-brain'), DEFAULT_BRAIN_ENDPOINTS[1].id);

  await (globalThis.window as Window).fetch('/api/gemini/chat', { method: 'POST' });
  await (globalThis.window as Window).fetch('/api/mercurysi/teardown', { method: 'POST' });
  await (globalThis.window as Window).fetch('/api/health', { method: 'GET' });
  await (globalThis.window as Window).fetch('https://evil.example/api/gemini/chat', { method: 'POST' });
  await (globalThis.window as Window).fetch('//evil.example/api/mercurysi/teardown', { method: 'POST' });

  assert.equal(fetchCalls[0].geminiKey, 'AIzaTestKey123');
  assert.equal(fetchCalls[0].openKey, 'sk-or-test-456');
  assert.equal(fetchCalls[1].geminiKey, 'AIzaTestKey123');
  assert.equal(fetchCalls[1].brain, DEFAULT_BRAIN_ENDPOINTS[1].id);
  assert.equal(fetchCalls[2].geminiKey, null);
  assert.equal(fetchCalls[3].geminiKey, null);
  assert.equal(fetchCalls[4].openKey, null);

  setByokKey('');
  assert.deepEqual(getByokKeys(), { geminiKey: '', openKey: 'sk-or-test-456' });
  setByokKeys('', '');
  assert.deepEqual(getByokKeys(), { geminiKey: '', openKey: '' });
});
