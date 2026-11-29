import test from 'node:test';
import assert from 'node:assert/strict';
import { validateGenUIPayload } from './genUiCatalog';

test('validateGenUIPayload accepts trusted catalog widgets and sanitizes angle brackets', () => {
  const result = validateGenUIPayload([
    {
      type: 'CaseSummaryCard',
      title: 'Archive Breach <script>',
      subtitle: 'Leaf #14 mismatch detected',
      riskLevel: 'Critical',
      recommendedAction: 'Audit Soren Kael',
    },
    {
      type: 'EvidenceSpotlight',
      clueTitle: 'Brass Key',
      category: 'Physical',
      cryptographicNote: 'Matches annex lock 0x01',
    },
  ]);

  assert.equal(result.valid, true);
  assert.equal(result.widgets.length, 2);
  assert.equal(result.rejectedCount, 0);
  assert.equal(result.widgets[0].type, 'CaseSummaryCard');
  if (result.widgets[0].type === 'CaseSummaryCard') {
    assert.equal(result.widgets[0].title, 'Archive Breach script');
  }
});

test('validateGenUIPayload rejects unregistered widget types', () => {
  const result = validateGenUIPayload([
    {
      type: 'ArbitraryHtmlWidget',
      html: '<img src=x onerror=alert(1)>',
    },
    {
      type: 'TimelineBeat',
      timestamp: '23:55',
      actor: 'Elena Rostova',
      eventSummary: 'Flagged mismatched JCS checksum.',
    },
  ]);

  assert.equal(result.valid, false);
  assert.equal(result.rejectedCount, 1);
  assert.equal(result.widgets.length, 1);
  assert.ok(result.errors[0].includes('ArbitraryHtmlWidget'));
});
