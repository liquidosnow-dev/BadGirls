import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveSourceCommit } from '../../scripts/sourceCommit';
import { unknownRuntimeEvidence } from '../design-system/liquid-glass/runtimeEvidence';

const HEAD = '0123456789abcdef0123456789abcdef01234567';

test('source commit uses an explicit VITE_SOURCE_COMMIT value before git', () => {
  let gitCalls = 0;
  const commit = resolveSourceCommit({
    env: { VITE_SOURCE_COMMIT: `  ${HEAD}  ` },
    runGit: () => {
      gitCalls += 1;
      return 'a'.repeat(40);
    },
  });
  assert.equal(commit, HEAD);
  assert.equal(gitCalls, 0);
});

test('source commit reads HEAD from git when VITE_SOURCE_COMMIT is unset', () => {
  const commit = resolveSourceCommit({
    env: {},
    runGit: (args) => {
      assert.deepEqual(args, ['rev-parse', 'HEAD']);
      return `${HEAD.toUpperCase()}\n`;
    },
  });
  assert.equal(commit, HEAD);
});

test('source commit falls back to unknown when git fails or returns a bad value', () => {
  assert.equal(
    resolveSourceCommit({
      env: {},
      runGit: () => {
        throw new Error('git: command not found');
      },
    }),
    'unknown',
  );
  for (const output of ['', 'not-a-commit', 'abc123\n']) {
    assert.equal(resolveSourceCommit({ env: {}, runGit: () => output }), 'unknown', output);
  }
});

test('runtime evidence uses unknown when no build source commit is defined', () => {
  assert.equal(unknownRuntimeEvidence().sourceCommit, 'unknown');
});
