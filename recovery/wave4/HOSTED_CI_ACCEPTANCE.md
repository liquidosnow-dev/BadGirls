# Wave 4 Hosted CI Acceptance

**Status:** PASS — the focused candidate workflow schedules and completes a real hosted job.

The prior candidate runs [46520759798](https://github.com/liquidosnow-dev/BadGirls/actions/runs/46520759798), [46520926484](https://github.com/liquidosnow-dev/BadGirls/actions/runs/46520926484), and [46520948904](https://github.com/liquidosnow-dev/BadGirls/actions/runs/46520948904) concluded `failure` with `jobs: []` and no job logs. Those runs are retained as the historical zero-job failure evidence.

After the minimal workflow repair commit `2a48c3fc8dfdb2e8f0ede59dd073d4a5d8dd82f3`, GitHub created [run 46526962364](https://github.com/liquidosnow-dev/BadGirls/actions/runs/46526962364) for the `push` event on `wave3/evidence-provenance-repair`. The run completed with conclusion `success` and contains hosted job [142230423839](https://github.com/liquidosnow-dev/BadGirls/actions/runs/46526962364/job/142230423839), named **Locked lint, build, tests, parity, and chaos**.

The job completed successfully through checkout, Bun and Python setup, frozen dependency installation, Python verification dependency installation, and the repository command `bun run ci`. This is actual hosted GitHub job/check evidence, not a substitution of local results. GitHub emitted only a Node.js 20 deprecation annotation for the pinned setup actions; it did not fail the job.

Local `bun run ci` also passes lint, production build, 33 tests, cross-runtime parity, Python hardening, and 8/8 chaos scenarios. Hosted CI acceptance is now PASS for this candidate workflow and repository contract.

This acceptance is limited to the hosted Ubuntu job and the commands executed by `bun run ci`. It does not establish mobile/native, physical-device, cross-browser, Protocol 600, production cryptographic trust anchoring, full supply-chain, or independent red-team acceptance.
