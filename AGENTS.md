# AGENTS.md

Agent instructions for `BadGirls` (StoryCore Studio). Humans should start with
[CONTRIBUTING.md](CONTRIBUTING.md).

## Read first

- [SKILL.md](SKILL.md) — operational contract, security boundaries, and test matrix.
- [README.md](README.md) — architecture, configuration, and API routes.

## Rules

- Use Bun 1.5 or newer. Bun 1.3 cannot parse `bun.lock` (lockfile version 2).
- Install with `bun install --frozen-lockfile` and `python3 -m pip install -r requirements-dev.txt`.
- Run `bun run ci` before you finish. It covers type check, build, 36 unit tests, parity, and
  the 8-scenario chaos suite. Use `bun run audit` for the dependency audit.
- Keep shared behavior in one owner. For example, `scrubSecrets` lives in `src/lib/byokVault.ts`.
- Do not add `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or `new Function`.
- BYOK keys stay in `sessionStorage` and go only to same-origin `/api/gemini/*` and
  `/api/mercurysi/*` requests.
- Never soften `NOT RUN`, `BLOCKED`, or `UNKNOWN` states in evidence records. Tie each claim to
  real command output.
- CI skips Flutter unless a root `pubspec.yaml` exists. Dart files are reference sources, not a
  validated Flutter package.
- Use Conventional Commits: `type(scope): summary`.
- Repository skills live in `.agents/skills/`. `.claude/skills/` holds symlinks. Update
  `skills-lock.json` with the skills CLI when you add or remove a skill.
- `bun run start` needs `bun run build` first so `dist/` exists.
