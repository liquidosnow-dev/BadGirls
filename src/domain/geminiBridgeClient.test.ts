import test from 'node:test';
import assert from 'node:assert/strict';
import { setByokKeys } from '../lib/byokVault';
import { GeminiBridgeClient, GeminiBridgeError } from './geminiBridgeClient';

test('GeminiBridgeClient attaches dual BYOK headers, routes chat backend & REA teardown, and surfaces hint errors', async () => {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).sessionStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  };

  setByokKeys('AIzaBridgeClientKey99', 'sk-or-bridge-77');
  const seenCalls: Array<{
    url: string;
    key: string | null;
    openKey: string | null;
    body: string;
  }> = [];

  const client = new GeminiBridgeClient({
    fetchFn: async (input, init) => {
      const headers = new Headers(init?.headers);
      seenCalls.push({
        url: String(input),
        key: headers.get('x-byok-gemini-key'),
        openKey: headers.get('x-byok-open-key'),
        body: String(init?.body ?? ''),
      });
      if (String(input).endsWith('/api/gemini/genui-card')) {
        return new Response(
          JSON.stringify({
            error: 'RESOURCE_EXHAUSTED',
            hint: 'Upgrade billing tier',
          }),
          { status: 429, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (String(input).endsWith('/api/mercurysi/teardown')) {
        return new Response(
          JSON.stringify({
            card: {
              targetSummary: 'FFCA isolated case engine',
              detectedEngines: ['DialogueCubit', 'ClueManager'],
              securityFindings: ['No secret leaks'],
              recommendedActions: ['Pin Ed25519 seed in prod'],
            },
            model: 'gemini-4-hydrogen',
            elapsedMs: 18,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          text: 'Verified graph invariants.',
          model: 'gemini-3.1-flash-lite',
          thinkingLevel: 'MINIMAL',
          elapsedMs: 42,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
  });

  const audit = await client.reasonAudit({
    mode: 'fast',
    prompt: 'Summarize case',
    contextJson: '{}',
  });
  assert.equal(audit.text, 'Verified graph invariants.');
  assert.equal(seenCalls[0].url, '/api/gemini/reason-audit');
  assert.equal(seenCalls[0].key, 'AIzaBridgeClientKey99');
  assert.equal(seenCalls[0].openKey, 'sk-or-bridge-77');

  const teardown = await client.teardownAudit({
    targetLabel: 'case_001',
    sourceContext: '{"nodes":[]}',
  });
  assert.equal(teardown.card.targetSummary, 'FFCA isolated case engine');
  assert.equal(seenCalls[1].url, '/api/mercurysi/teardown');

  await assert.rejects(
    () =>
      client.generateGenUiCard({
        caseTitle: 'Case 001',
        nodeText: 'Node 1',
        unlockedClues: [],
      }),
    (err: unknown) =>
      err instanceof GeminiBridgeError &&
      err.status === 429 &&
      err.message.includes('Upgrade billing tier'),
  );

  setByokKeys('', '');
});
