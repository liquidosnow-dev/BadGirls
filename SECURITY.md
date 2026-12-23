# Security Policy

## Supported versions

Security fixes apply to the `main` branch. The project has no published semantic version yet.

## Report a security problem

Do not open a public issue, discussion, or pull request for a security problem.

Open the [Security tab](https://github.com/liquidosnow-dev/BadGirls/security). If GitHub shows
**Report a vulnerability**, use that form. Include a clear description, affected files or routes,
reproduction steps, and impact.

If GitHub does not show that option, private reporting is not enabled yet. Contact the maintainer
[@liquidosnow-dev](https://github.com/liquidosnow-dev) on GitHub and ask for a private channel.
Do not share details in public.

## What to include

- A short summary of the issue and the affected component.
- A minimal proof of concept or exact reproduction steps.
- The runtime and versions you used (Bun, Node.js, Python, browser, OS).
- Any logs or traces with secrets removed.

Never send real API keys, private keys, tokens, or personal data. If a secret leaked, revoke it
first.

## What to expect

The maintainer aims to:

- Reply to your report within 7 days.
- Send a status update within 14 days.
- Agree on a public disclosure date after a fix is ready.

These are goals, not a guarantee. Please keep the report private until a fix is ready or we agree
on a disclosure date.

## Scope notes

Useful areas to review include:

- BYOK key storage and header injection in `src/lib/byokVault.ts`.
- BYOK header validation, JSON limits, rate limits, and concurrency limits in `server.ts`.
- Attestation signing, replay protection, and key rotation in `server.ts` and `src/domain/attestation.ts`.
- GenUI widget allowlists and URI validation in `src/domain/genUiCatalog.ts`.
- MIME type allowlists for image, audio, and video inputs and outputs.
- MIME and URI checks on model output before it reaches the UI.
- Cross-origin header leaks, XSS, SSRF, and prompt-injection paths.

Out of scope for this policy:

- Denial-of-service tests against shared or hosted services.
- Social engineering.
- Automated scanner reports with no concrete finding.
- Issues in third-party services.

## Safe harbor

We will not pursue legal action for good-faith research. Good faith means you follow this policy.
It also means you respect privacy, avoid service disruption, and give the maintainer time to fix
the issue before disclosure.

## Security design references

- [SKILL.md](SKILL.md) lists security boundaries and regression tests.
- [docs/engineering/ENTERPRISE_HARDENING_BASELINE.md](docs/engineering/ENTERPRISE_HARDENING_BASELINE.md)
  records the hardening baseline and release gates.

These documents describe tested boundaries. They are not a security certification.
