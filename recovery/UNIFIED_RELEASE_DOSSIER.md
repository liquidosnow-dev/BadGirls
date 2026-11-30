# Unified Enterprise Release Dossier — Protocol 600 / Bad Girls

This dossier consolidates the Wave 2 evidence package without declaring Protocol 600 complete or production readiness.

## Workstream reports

1. [Wave 2 workstream status](WAVE2_WORKSTREAM_STATUS.md)
2. [Second-pass discrepancy report](SECOND_PASS_DISCREPANCY_REPORT.md)
3. [Protocol 600 machine-readable taxonomy](protocol600-taxonomy.json)
4. [Mobile/native implementation gap report](MOBILE_NATIVE_GAP_REPORT.md)
5. [Security and cryptography audit](CRYPTO_AUDIT.md)
6. [WebGL runtime resilience report](WEBGL_RESILIENCE_REPORT.md)
7. [Release acceptance matrix and roadmap](RELEASE_ACCEPTANCE_MATRIX.md)

## Supporting records

- [Repository recovery manifest](RECOVERY_MANIFEST.json)
- [Source inventory](SOURCE_INVENTORY.json)
- [Working-tree freeze](wave2-working-tree-freeze.txt)
- [Desktop WebGL acceptance report](../evidence/ACCEPTANCE_REPORT.md)
- [Machine-readable desktop runtime evidence](../evidence/runtime-evidence.json)
- [Preserved attachments](attachments/)

## Recommendation

Recommend only the local desktop Chromium Liquid Glass evidence lane for Founder review. Mark Protocol 600 taxonomy recovery, Flutter/mobile/native release, context-loss resilience, public-key registry anchoring, and enterprise release readiness as BLOCKED, NOT RUN, or UNKNOWN as shown in the matrix. No deployment, publication, credential change, or release authorization has occurred.

## Wave 3 repair addendum — 2026-11-30

The isolated repair branch `wave3/evidence-provenance-repair` is committed at `503aa4c01ed0cf0d59f23ab6d78bfffd11d0ce6d`, based on pushed package commit `10d08ce92c4245a2f5a4971f3100f8d68086e42f`. The repair binds runtime source provenance to the exact build commit and downgrades unsigned offline audit entries to `L2_SANDBOX_MUTATED`; they cannot reach `L5_VERIFIED` without successful server signing.

Fresh Chromium sandbox evidence was collected from `http://127.0.0.1:3001/` against the isolated repair worktree. It observed WebGL2 availability, shader compilation, program linking, a live 536 × 334 canvas, renderer `WebKit WebGL`, source commit `503aa4c01ed0`, a real IOR interaction from `1.18` to `2.1`, pointer dispatch, and 67.2 ms frame telemetry. See [the repaired runtime record](../evidence/runtime-evidence.json), [the acceptance report](../evidence/ACCEPTANCE_REPORT.md), and [the browser capture](../evidence/material-lab-wave3-repair.webp).

The prior evidence record bound to `4c2b42d` is superseded, not silently rewritten as historical proof. Extensions and capability limits remain `unknown`; context-loss/restoration remains `NOT RUN`; mobile/native, Protocol 600, Firecrawl, enterprise signing, and production readiness remain blocked or unverified per the Wave 3 reports. This addendum does not declare Wave 3 complete.

Hosted CI follow-up: push of the repair branch at `4f3755d7e9bb629fdcd9b683943ca92831847305` created run [46516517776](https://github.com/liquidosnow-dev/BadGirls/actions/runs/46516517776), which concluded `failure` with zero jobs and no logs. The detailed record is [09-repair-branch-ci-followup.md](wave3/09-repair-branch-ci-followup.md). Local CI remains green; hosted CI remains unresolved and is not represented as passing.

## Wave 4 execution addendum — 2026-11-30

The Founder Wave 4 execution order was preserved as [Pasted_content_07.txt](attachments/Pasted_content_07.txt). The isolated candidate commit `ec18007dbff55cbba483aeab766299da07c57b4d` implements WebGL resource reconstruction after context restoration. Fresh Chromium sandbox evidence executed three controlled `WEBGL_lose_context` cycles; each cycle observed loss, reconstructed resources and scene state, returned to active rendering, passed shader compilation and program linking, and removed the waiting overlay. The runtime displayed source commit `ec18007dbff5` and `WebGL context restored; resources reconstructed`. See [WebGL resilience acceptance](wave4/WEBGL_RESILIENCE_ACCEPTANCE.md).

The hosted-CI trigger was widened to repair branches and manual dispatch, but GitHub run [46520759798](https://github.com/liquidosnow-dev/BadGirls/actions/runs/46520759798) still failed with zero jobs and unavailable logs. Hosted CI therefore remains FAIL; local CI is not substituted for hosted acceptance. See [hosted CI acceptance](wave4/HOSTED_CI_ACCEPTANCE.md).

The required eight-worker Wave 4 delegation was attempted but stopped before worker execution with `creditNotEnough`; no independent worker reports or worker commits exist. This is recorded as BLOCKED, not as completed red-team or workstream acceptance. See [the dispatch blocker](wave4/00-subprocess-dispatch-blocker.md) and [the Wave 4 status matrix](wave4/WAVE4_STATUS_MATRIX.md).
