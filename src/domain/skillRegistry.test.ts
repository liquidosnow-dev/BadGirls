import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeBodySha256,
  formatSkillExportCsv,
  normalizeCapabilityTag,
  normalizeInstructionBody,
  parseSkillFile,
  parseSkillSpreadsheetCsv,
  projectSkillRecord,
  type SkillRecord,
} from './skillRegistry';

const VALID_SKILL = `---
name: Release Notes Writer
description: Drafts release notes from merged changes.
version: 1.2.0
triggers:
  - write release notes
  - draft changelog
capability_tags:
  - Release Notes
  - documentation
required_tools:
  - github
owner:
  team: platform
  tier: 2
---
# Release Notes Writer

Use this skill to summarize merged work.

## Required Tools
- github
- filesystem

## Procedure
1. Read merged pull requests.
2. Group changes by type.
3. Draft the notes.

\`\`\`bash
rm -rf / # example text only; never executed by the registry
\`\`\`
`;

test('parseSkillFile extracts metadata, tools, steps and keeps unknown frontmatter', () => {
  const parsed = parseSkillFile(VALID_SKILL, {
    sourcePath: 'skills/release-notes/SKILL.md',
    sourceRevision: 'commit-abc123',
  });

  assert.equal(parsed.validation_status, 'valid');
  assert.deepEqual(parsed.validation_notes, []);
  assert.equal(parsed.name, 'Release Notes Writer');
  assert.equal(parsed.description, 'Drafts release notes from merged changes.');
  assert.equal(parsed.version, '1.2.0');
  assert.deepEqual(parsed.triggers, ['write release notes', 'draft changelog']);
  assert.deepEqual(parsed.capability_tags, ['release-notes', 'documentation']);
  assert.deepEqual(parsed.required_tools, ['github', 'filesystem']);
  assert.deepEqual(parsed.procedure_steps, [
    { order: 1, text: 'Read merged pull requests.', section: 'Procedure' },
    { order: 2, text: 'Group changes by type.', section: 'Procedure' },
    { order: 3, text: 'Draft the notes.', section: 'Procedure' },
  ]);
  assert.deepEqual(parsed.frontmatter.owner, { team: 'platform', tier: 2 });
  assert.equal(parsed.frontmatter.version, '1.2.0');
  assert.equal(parsed.source_path, 'skills/release-notes/SKILL.md');
  assert.equal(parsed.source_revision, 'commit-abc123');
  assert.match(parsed.normalized_body, /never executed by the registry/);
});

test('body normalization is stable across line endings, trailing spaces and blank lines', () => {
  const lf = normalizeInstructionBody('# Title\n\nStep one.  \nStep two.\n\n\n\nEnd.\n');
  const crlf = normalizeInstructionBody('\uFEFF# Title\r\n\r\nStep one.\t\r\nStep two.\r\n\r\n\r\n\r\nEnd.\r\n');
  assert.equal(lf, crlf);
  assert.equal(computeBodySha256(lf), computeBodySha256(crlf));
  assert.match(computeBodySha256(lf), /^[a-f0-9]{64}$/);
});

test('malformed YAML frontmatter is retained with validation notes and a review reason', () => {
  const broken = `---
name: [Broken Skill
triggers:
  - run broken
---
# Broken Skill

This body is still retained.
`;
  const parsed = parseSkillFile(broken, { sourcePath: 'skills/broken/SKILL.md' });

  assert.equal(parsed.validation_status, 'partial');
  assert.equal(parsed.name, 'Broken Skill');
  assert.match(parsed.normalized_body, /This body is still retained\./);
  assert.equal(typeof parsed.frontmatter.__parse_error, 'string');
  assert.match(String(parsed.frontmatter.__raw_frontmatter), /name: \[Broken Skill/);
  assert.ok(parsed.validation_notes.some((note) => /Malformed YAML frontmatter/.test(note)));
  assert.ok(parsed.validation_notes.some((note) => /Fix the YAML syntax/.test(note)));
  assert.ok(parsed.review_reasons.some((entry) => entry.reason === 'frontmatter_parse_error'));
});

test('unterminated frontmatter is invalid and keeps the raw frontmatter', () => {
  const parsed = parseSkillFile('---\nname: Never Closed\nbody: text\n');
  assert.equal(parsed.validation_status, 'invalid');
  assert.equal(parsed.normalized_body, '');
  assert.match(String(parsed.frontmatter.__raw_frontmatter), /name: Never Closed/);
  assert.ok(parsed.validation_notes.some((note) => /closing "---" delimiter/.test(note)));
  assert.ok(parsed.review_reasons.some((entry) => entry.reason === 'frontmatter_parse_error'));
  assert.ok(parsed.review_reasons.some((entry) => entry.reason === 'missing_name'));
  assert.ok(parsed.review_reasons.some((entry) => entry.reason === 'missing_body'));
});

test('missing required name and body produce invalid records with actionable notes', () => {
  const parsed = parseSkillFile('---\ndescription: Missing both required fields\n---\n');
  assert.equal(parsed.validation_status, 'invalid');
  assert.equal(parsed.name, '');
  assert.ok(parsed.validation_notes.some((note) => /Missing required field "name"/.test(note)));
  assert.ok(parsed.validation_notes.some((note) => /Missing required instruction body/.test(note)));
  assert.ok(parsed.review_reasons.some((entry) => entry.reason === 'missing_name'));
  assert.ok(parsed.review_reasons.some((entry) => entry.reason === 'missing_body'));

  const noFrontmatter = parseSkillFile('# Heading Only\n\nBody text.');
  assert.equal(noFrontmatter.validation_status, 'partial');
  assert.equal(noFrontmatter.name, 'Heading Only');
  assert.ok(noFrontmatter.review_reasons.some((entry) => entry.reason === 'missing_frontmatter'));
});

test('YAML subset parser supports inline lists, folded blocks and nested mappings', () => {
  const parsed = parseSkillFile(`---
name: "Inline: Skill"
description: >-
  First folded line
  continues here.
triggers: [one, "two, three"]
tags: [Release Notes, Docs]
metadata:
  nested:
    enabled: true
  items:
    - name: first
      value: 1
---
# Inline Skill

Body.
`);
  assert.equal(parsed.validation_status, 'valid');
  assert.equal(parsed.name, 'Inline: Skill');
  assert.equal(parsed.description, 'First folded line continues here.');
  assert.deepEqual(parsed.triggers, ['one', 'two, three']);
  assert.deepEqual(parsed.capability_tags, ['release-notes', 'docs']);
  assert.deepEqual(parsed.frontmatter.metadata, {
    nested: { enabled: true },
    items: [{ name: 'first', value: 1 }],
  });
});

test('spreadsheet parser maps columns, preserves unknown columns and flags missing provenance', () => {
  const csv = [
    'name,description,version,triggers,capability_tags,required_tools,procedure_steps,body,source_path,source_revision,owner',
    'Release Notes Writer,"Drafts release notes, from merged changes.",1.0.0,write release notes|draft changelog,Release Notes|Documentation,github,Read PRs|Group changes|Draft notes,"# Release Notes Writer\nSummarize the changes.",skills/release-notes/SKILL.md,rev-1,platform',
    '"Quote ""Skill""","Line one\nLine two",2.0.0,trigger one,Ops,,,"# Quote Skill\nBody with ""quotes"".",skills/quote/SKILL.md,rev-2,team',
    'Missing Path,,3.0.0,,Ops,,,"# Missing Path\nBody.",,,team',
  ].join('\r\n');

  const result = parseSkillSpreadsheetCsv(csv, {
    sourcePath: 'imports/skills.csv',
    sourceRevision: 'batch-1',
  });
  assert.equal(result.fatalError, null);
  assert.equal(result.skills.length, 3);

  const release = result.skills[0];
  assert.equal(release.validation_status, 'valid');
  assert.equal(release.name, 'Release Notes Writer');
  assert.equal(release.description, 'Drafts release notes, from merged changes.');
  assert.equal(release.version, '1.0.0');
  assert.deepEqual(release.triggers, ['write release notes', 'draft changelog']);
  assert.deepEqual(release.capability_tags, ['release-notes', 'documentation']);
  assert.deepEqual(release.required_tools, ['github']);
  assert.deepEqual(
    release.procedure_steps.map((step) => step.text),
    ['Read PRs', 'Group changes', 'Draft notes'],
  );
  assert.equal(release.source_path, 'skills/release-notes/SKILL.md');
  assert.equal(release.source_revision, 'rev-1');
  assert.equal(release.frontmatter.owner, 'platform');
  assert.equal(release.input_kind, 'spreadsheet_row');

  const quote = result.skills[1];
  assert.equal(quote.name, 'Quote "Skill"');
  assert.match(quote.description, /Line one\nLine two/);
  assert.match(quote.normalized_body, /Body with "quotes"\./);
  assert.equal(quote.frontmatter.owner, 'team');

  const missingPath = result.skills[2];
  assert.equal(missingPath.validation_status, 'partial');
  assert.equal(missingPath.source_path, 'imports/skills.csv#row=4');
  assert.ok(missingPath.validation_notes.some((note) => /no source_path/.test(note)));
  assert.ok(missingPath.review_reasons.some((entry) => entry.reason === 'missing_provenance'));
});

test('spreadsheet parse failures are reported instead of silently dropped', () => {
  const unclosed = parseSkillSpreadsheetCsv(
    'name,body\n"Broken,Body text\n',
    { sourcePath: 'bad.csv' },
  );
  assert.equal(unclosed.skills.length, 0);
  assert.equal(unclosed.fatalError?.reason, 'spreadsheet_parse_error');
  assert.match(unclosed.fatalError?.details ?? '', /Unclosed quoted field/);

  const empty = parseSkillSpreadsheetCsv('name,body\n', { sourcePath: 'empty.csv' });
  assert.equal(empty.fatalError?.reason, 'empty_spreadsheet');

  const duplicateHeader = parseSkillSpreadsheetCsv(
    'name,body,tags,capability_tags\nA,Body,x,y\n',
    { sourcePath: 'dupe.csv' },
  );
  assert.equal(duplicateHeader.fatalError?.reason, 'spreadsheet_parse_error');
  assert.match(duplicateHeader.fatalError?.details ?? '', /duplicate column/);
});

test('normalizeCapabilityTag produces stable labels', () => {
  assert.equal(normalizeCapabilityTag('  Release Notes  '), 'release-notes');
  assert.equal(normalizeCapabilityTag('Code_Review!!'), 'code-review');
  assert.equal(normalizeCapabilityTag('---'), '');
});

test('parser rejects prototype-polluting keys and oversized spreadsheets', () => {
  const polluted = parseSkillFile(`---
name: Safe Skill
__proto__:
  polluted: true
---
# Safe Skill

Body.
`);
  assert.equal(polluted.validation_status, 'partial');
  assert.equal(polluted.name, 'Safe Skill');
  assert.match(String(polluted.frontmatter.__parse_error), /not allowed/);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);

  const prototypeColumn = parseSkillSpreadsheetCsv(
    'name,body,constructor\nA,Body,x\n',
    { sourcePath: 'pollute.csv' },
  );
  assert.equal(prototypeColumn.fatalError?.reason, 'spreadsheet_parse_error');
  assert.match(prototypeColumn.fatalError?.details ?? '', /disallowed column name/);

  const header = 'name,body';
  const dataRows = Array.from({ length: 501 }, (_, index) => `Skill ${index},Body ${index}`);
  const oversized = parseSkillSpreadsheetCsv([header, ...dataRows].join('\n'), {
    sourcePath: 'large.csv',
  });
  assert.equal(oversized.skills.length, 0);
  assert.equal(oversized.fatalError?.reason, 'spreadsheet_parse_error');
  assert.match(oversized.fatalError?.details ?? '', /MVP limit is 500 rows/);
});

test('export projection returns only requested fields and CSV guards formula cells', () => {
  const record: SkillRecord = {
    skill_id: '11111111-1111-4111-8111-111111111111',
    name: '=HYPERLINK("https://example.invalid","Click")',
    description: 'Line one\nLine two',
    version: '1.0.0',
    triggers: ['run'],
    capability_tags: ['ops'],
    source: {
      source_id: '22222222-2222-4222-8222-222222222222',
      source_type: 'local_file',
      display_name: 'Local',
      locator: 'user-upload://local',
      access_mode: 'read-only (user-provided copy)',
      source_path: 'skills/test/SKILL.md',
      source_revision: 'rev-1',
    },
    current_artifact_id: '33333333-3333-4333-8333-333333333333',
    content_sha256: 'a'.repeat(64),
    validation_status: 'valid',
    validation_notes: [],
    required_tools: ['github'],
    procedure_steps: [{ order: 1, text: 'Do the thing.', section: 'Procedure' }],
    status: 'active',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  };

  const projected = projectSkillRecord(record, ['name', 'source', 'content_sha256']);
  assert.deepEqual(Object.keys(projected), ['name', 'source', 'content_sha256']);
  assert.deepEqual(projected.source, record.source);
  assert.equal(projected.content_sha256, 'a'.repeat(64));

  const csv = formatSkillExportCsv(['name', 'content_sha256', 'description'], [record]);
  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'name,content_sha256,description');
  assert.ok(lines[1].startsWith('"\'=HYPERLINK(""https://example.invalid"",""Click"")"'));
  assert.ok(csv.includes('"Line one\nLine two"'));
});
