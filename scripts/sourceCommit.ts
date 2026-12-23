import {execFileSync} from 'node:child_process';

const COMMIT_HEX = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;

export interface SourceCommitOptions {
  env?: Record<string, string | undefined>;
  runGit?: (args: string[]) => string;
}

function runGitCommand(args: string[]): string {
  return execFileSync('git', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

/**
 * Resolve the commit stamped into the build. Use an explicit VITE_SOURCE_COMMIT
 * value first, then `git rev-parse HEAD`. Fall back to 'unknown' when git is
 * missing, the folder is not a git repository, or the output is not a commit.
 */
export function resolveSourceCommit(options: SourceCommitOptions = {}): string {
  const env = options.env ?? process.env;
  const fromEnv = env.VITE_SOURCE_COMMIT?.trim();
  if (fromEnv) return fromEnv;
  const runGit = options.runGit ?? runGitCommand;
  try {
    const commit = runGit(['rev-parse', 'HEAD']).trim();
    return COMMIT_HEX.test(commit) ? commit.toLowerCase() : 'unknown';
  } catch {
    return 'unknown';
  }
}
