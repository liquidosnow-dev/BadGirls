# Wave 3 Audit — CI / Repository Repair

- **Workstream ID:** `03-ci-repository-repair`
- **Repository:** `/tmp/BadGirls-independent`
- **Baseline / audited HEAD:** `10d08ce92c4245a2f5a4971f3100f8d68086e42f`
- **Audit mode:** read-only. No source, workflow, branch, remote, credential, or GitHub state was changed.
- **Report status:** **FAIL** — the exact baseline has a verified failed GitHub Actions run. Fresh local checks pass, but the remote failure has no retained job/log evidence and therefore cannot be diagnosed to a step.
- **Checkout status after audit:** `main...origin/main`; only pre-existing/untracked audit output area `recovery/wave3/` is present. HEAD remained unchanged.

## Evidence classification

| Evidence | Classification | Finding |
|---|---|---|
| `git rev-parse HEAD` and commit metadata | **verified-local** | HEAD exactly matches the requested baseline SHA. |
| `.github/workflows/ci.yml`, `package.json`, `bun.lock` | **verified-local** | Workflow and package scripts are present and internally inspectable. |
| Disposable exact-HEAD execution of `bun run lint` | **verified-local** | Exit 0 (`tsc --noEmit`). |
| Disposable exact-HEAD execution of `bun run build` | **verified-local** | Exit 0; Vite emitted only a non-fatal `__dirname`/native config-loader warning. |
| Disposable exact-HEAD execution of `bun run test` | **verified-local** | Exit 0; 33 passed, 0 failed. |
| Disposable exact-HEAD execution of `bun run test:parity` | **verified-local** | Exit 0; parity and Python hardening passed. |
| Disposable exact-HEAD execution of `bun run test:chaos` | **verified-local** | Exit 0; 8/8 scenarios passed. The Flutter scenario checks file presence, not a Flutter build. |
| GitHub Actions run `46512273937` | **verified-local via read-only GitHub API/CLI** | Completed with `conclusion: failure` for the exact baseline SHA. |
| GitHub run jobs/logs | **blocked / unknown** | Run metadata reports `jobs: []`; `gh run view --log` returned `log not found` (exit 1). No failing step or runner output is retained/accessibly exposed. |
| GitHub commit status and check-runs APIs | **verified-local** | Status is `pending` with zero statuses; check-runs total is 0. This is not a passing required-check result. |
| `evidence/ACCEPTANCE_REPORT.md` and `evidence/runtime-evidence.json` | **claim-only for this baseline** | They claim prior passes but identify source commit `4c2b42dffaf915479208077cc4db29e99831e676`, not audited HEAD. They are not fresh proof for `10d08ce…`. |
| Flutter parity | **configured-not-run / blocked** | Workflow is conditional on root `pubspec.yaml`; none exists, and `flutter`/`dart` are absent locally. The status job intentionally emits NOT RUN. |

## Repository and provenance inspection

The audited checkout is `/tmp/BadGirls-independent`. `git status --short --branch` before and after checks reported:

```text
## main...origin/main
?? recovery/wave3/
```

`git rev-parse HEAD` returned:

```text
10d08ce92c4245a2f5a4971f3100f8d68086e42f
```

The commit is `feat(liquid-glass): ship evidence-backed material laboratory`, with both local `main` and `origin/main` at the same SHA. The configured remote is `https://github.com/liquidosnow-dev/BadGirls.git`.

Relevant Git blob IDs and current SHA-256 hashes are:

| Path | Git blob ID | SHA-256 |
|---|---|---|
| `.github/workflows/ci.yml` | `17330b89e0c4c8ca1ca9bd6a4b4854b572b48a56` | `d1d344a8eda9bc5c86c0f89f959b9950ed176b2c97e6b58407d0d3cc7f7e92a8` |
| `package.json` | `65273d981bf073c56c01535ddd9e480c6fda8e0c` | `66f739ff0452546e0f265a2ae93e65136490f01450ce8c38ccd38150451bfc5a` |
| `bun.lock` | `0540d072f91546a482ec580d50fd925f3ca091d9` | `9c8c2419b98c5628a2511df9dea4855d9bf8df89ba0974db292ca7e55b599116` |
| `tsconfig.json` | not separately recorded as a blob ID in the command output | `cbc914147cc208c35cb5f6d405f0f0bc3c1c76ae76bf45bbc4f588b924492d2a` |
| `vite.config.ts` | not separately recorded as a blob ID in the command output | `5c317b39e41ca016ab32286f970e72d6a20a8df2f7db81ac61e661a7d3e4760d` |

## CI configuration findings

### TypeScript / build / test / parity / chaos job

`.github/workflows/ci.yml` defines `typescript-and-chaos` on `ubuntu-latest`, triggered by pushes to `main`/`master` and pull requests. It uses `actions/checkout@v4`, `oven-sh/setup-bun@v2` with `bun-version: latest`, and Python 3.12. It then runs:

1. `bun install --frozen-lockfile`
2. `python -m pip install --disable-pip-version-check cryptography`
3. `bun run lint`
4. `bun run build`
5. `bun run test`
6. `bun run test:parity`
7. `bun run test:chaos`

The corresponding `package.json` scripts are present. `bun.lock` is present and the lockfile is used by the workflow. No missing script was found in the primary job.

### Flutter jobs

The workflow contains a conditional `flutter-parity` job with:

```yaml
if: ${{ hashFiles('pubspec.yaml') != '' }}
```

It would run `flutter pub get`, `flutter analyze --fatal-infos`, and `flutter test test/parity_test.dart` only when a root `pubspec.yaml` is present. The root manifest is absent (`pubspec.yaml: absent`), although `test/parity_test.dart` exists. The separate always-on `flutter-source-status` job is designed to emit `## Flutter validation: NOT RUN` and a warning in this state. Therefore Flutter validation is **configured-not-run**, not a failure or pass. Local `flutter` and `dart` executables are also absent.

The TypeScript chaos runner includes a scenario named `flutter_dart_parity_artifacts` and reports six Dart parity/hardening files present. That scenario is **simulated/presence-based evidence**, not execution of Flutter or Dart. It must not be read as Flutter parity validation.

### Minor configuration observations

- `package.json` has a `ci` script using `npm run ...`, while GitHub runs each check explicitly with Bun. This script was not part of the workflow and was not used as evidence.
- `bun-version: latest` is mutable rather than pinned. This is a reproducibility risk, but no local or remote evidence proves it caused the failed run.
- The local Vite build emits a non-fatal warning that `__dirname` is unsupported by the native config loader and recommends `import.meta.dirname`. The build still exits 0; this is a warning/maintenance defect, not the observed CI failure root cause.
- No ESLint, Playwright, or `glslangValidator` check is configured in this workflow. This is an absence of checks, not an execution failure.

## Fresh local execution evidence

To preserve read-only behavior, `git archive HEAD` was extracted to a disposable `/tmp/badgirls-ci.*` directory and linked to the existing dependency tree. Commands ran against that exact exported HEAD; the audited checkout itself was not built into.

Tool versions in the disposable run:

```text
bun 1.4.5
Python 3.12.3
Node v22.23.4
```

Results:

| Command | Exit | Result |
|---|---:|---|
| `bun run lint` | 0 | `tsc --noEmit` passed. |
| `bun run build` | 0 | Vite production build passed; 1 non-fatal config-loader warning. |
| `bun run test` | 0 | 33 passed, 0 failed. |
| `bun run test:parity` | 0 | `ALL PARITY & CRYPTO CHECKS PASSED`; `PYTHON HARDENING & WAL CHAOS TESTS PASSED`. |
| `bun run test:chaos` | 0 | All 8 deterministic fail-closed scenarios passed. |

These are **verified-local** results only. They do not override the failed remote run, because the remote environment may have failed before jobs were created or may have had a transient service/setup issue.

## GitHub run and required-check evidence

Read-only GitHub CLI/API queries against `liquidosnow-dev/BadGirls` and the exact baseline SHA found:

```json
[
  {
    "conclusion": "failure",
    "createdAt": "2026-11-30T21:01:25Z",
    "databaseId": 46512273937,
    "event": "push",
    "headSha": "10d08ce92c4245a2f5a4971f3100f8d68086e42f",
    "status": "completed",
    "updatedAt": "2026-11-30T21:01:25Z",
    "workflowName": ".github/workflows/ci.yml"
  }
]
```

`gh run view 46512273937 --json ...` returned exit 0 with `jobs: []`. `gh run view 46512273937 --log` returned exit 1:

```text
failed to get run log: log not found
```

The commit status endpoint returned exit 0 with:

```json
{"state":"pending","statuses":[],"total_count":0}
```

The check-runs endpoint returned exit 0 with:

```json
{"check_runs":[],"total_count":0}
```

Consequences: a failed Actions run is independently verified, but the concrete failed step is **unknown** because GitHub retained/exposed neither jobs nor logs. No claim that local success repairs or explains the GitHub failure is justified. The baseline is not eligible for a clean CI PASS verdict.

## Existing evidence mismatch

`evidence/ACCEPTANCE_REPORT.md` and `evidence/runtime-evidence.json` record local browser and test claims for source commit `4c2b42dffaf915479208077cc4db29e99831e676`. They state passes such as 33 unit tests, parity, hardening, and 8/8 chaos, but the source commit differs from the requested baseline. They are retained evidence for that earlier state and **claim-only** for this audit's baseline until independently rerun. The disposable exact-HEAD rerun independently reproduced the local command results, so the command results are verified-local even though the older report is not baseline evidence.

## Defects and gaps

1. **Blocking defect: remote CI failure is unresolved.** Run `46512273937` for exact HEAD completed with failure; no jobs/logs are available. Root cause is blocked/unknown rather than safely attributable to a source step.
2. **Required-check evidence is incomplete.** GitHub reports zero check-runs and zero statuses with aggregate state pending. There is no retained successful required-check result for this SHA.
3. **Flutter parity is not executable in this repository snapshot.** No root `pubspec.yaml`, Flutter SDK, or Dart SDK is present. The workflow correctly gates the job, but this means Flutter release acceptance remains unvalidated.
4. **`latest` Bun is unpinned in CI.** This can make future runs non-reproducible; no evidence establishes it as the cause of run `46512273937`.
5. **No CI artifact/log retention was available for the failed run.** This prevents step-level diagnosis and replay from GitHub evidence.
6. **No browser/WebGL runtime check is in CI.** Existing browser evidence is local and older-commit-specific; it is not a GitHub required check.

## Verdict

**FAIL.** The repository is locally reproducible for the configured non-Flutter checks on exact HEAD, but the baseline has one verified failed GitHub Actions run and no accessible job/log evidence to diagnose it. Flutter validation is configured-not-run by the absent `pubspec.yaml`. The appropriate next action is to obtain/re-run the GitHub workflow with retained logs (or inspect GitHub's run-level failure details) before claiming repository repair or CI health.
