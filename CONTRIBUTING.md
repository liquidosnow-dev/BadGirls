# Contributing to StoryCore Studio

Thanks for your interest in the project. This guide covers local setup, checks, code rules, and the
pull request process.

## Development setup

Requirements:

- **Bun 1.5 or newer** (`bun.lock` uses lockfile version 2; older Bun releases fail to parse it).
- **Node.js 22 or newer** for the `tsx` test runner.
- **Python 3.12 or newer** for the parity and hardening tests.
- **Git**.

Set up the project:

```bash
git clone https://github.com/liquidosnow-dev/BadGirls.git
cd BadGirls
bun install --frozen-lockfile
python3 -m pip install -r requirements-dev.txt
```

Start the dev server:

```bash
cp .env.example .env   # optional; fill in only the values you need
bun run dev
```

Open `http://localhost:3000`. The server uses Vite middleware in development and serves `dist/` when
`NODE_ENV=production`.

## Checks

Run the full contract before you open a pull request:

```bash
bun run ci
bun run audit
```

`bun run ci` runs the type check, production build, 44 unit tests, Python parity and hardening
tests, and the 8-scenario chaos suite. Individual commands:

```bash
bun run lint
bun run test
bun run test:parity
bun run test:chaos
bun run build
```

To run one unit test file:

```bash
bunx tsx --test src/domain/attestation.test.ts
```

All checks must pass. Do not skip, delete, or weaken a test to make a change pass. If a check fails
for a reason outside your change, state that in the pull request.

## Code guidelines

- Keep pure logic in `src/domain/` and UI in `src/components/`. Domain code must not import React.
- Before you write a helper, search for an existing one. Keep shared behavior in one place. For
  example, secret scrubbing lives in `src/lib/byokVault.ts`.
- Do not add `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or `new Function`.
- Keep BYOK keys in `sessionStorage` and send them only to same-origin `/api/gemini/*` and
  `/api/mercurysi/*` routes.
- Validate input at the server boundary with allowlists. Keep route-specific JSON size limits.
- Match the existing TypeScript and Python style. `bun run lint` runs `tsc --noEmit`.
- Update docs and `.env.example` when you add a setting or a route.
- Do not edit generated evidence or provenance files to make a claim pass.

## Evidence rule

This project separates tested facts from claims. When you change a behavior that has a test or an
acceptance record, update the record with real command output. Keep `NOT RUN`, `BLOCKED`, and
`UNKNOWN` states as they are until a real run replaces them. See [SKILL.md](SKILL.md) and
[recovery/README.md](recovery/README.md).

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/):

```text
type(scope): short summary
```

Common types: `feat`, `fix`, `test`, `docs`, `ci`, `refactor`, `chore`. Keep the summary in the
imperative mood and under 72 characters.

## Pull request process

1. Open an issue first for large changes so the design can be discussed.
2. Create a branch such as `fix/short-name` or `feat/short-name`.
3. Make focused commits. Keep unrelated changes in separate pull requests.
4. Fill in the pull request template. List the commands you ran and their results.
5. Add screenshots or a short recording for UI changes.
6. Wait for CI to pass. Address review comments before merging.

## Repository skills

Agent skills are installed in `.agents/skills/` and pinned in `skills-lock.json`. `.claude/skills/`
links to the same directories. To restore the pinned skills:

```bash
npx skills@latest install
```

To add or update a skill:

```bash
npx skills@latest add <source> --skill <name>
```

Commit `skills-lock.json` and the `.agents/skills/` changes together.

## Reporting security issues

Do not open a public issue for a vulnerability. Follow [SECURITY.md](SECURITY.md).

## Community standards

All participation follows [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
