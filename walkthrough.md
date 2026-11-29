# Security Summary

**Reviewed Files:** Full manual audit of 17 application, server, domain, and configuration files (`server.ts`, `src/App.tsx`, `src/lib/byokVault.ts`, `src/domain/storyEngine.ts`, `src/domain/attestation.ts`, `src/domain/genUiCatalog.ts`, `src/domain/blueprintData.ts`, `src/components/TopBar.tsx`, `src/components/Sidebar.tsx`, `src/components/ArchitectureView.tsx`, `src/components/StoryEngineView.tsx`, `src/components/ClueTimelineViz.tsx`, `src/components/AttestationView.tsx`, `src/components/MultimodalLabView.tsx`, `src/components/ChatbotView.tsx`, `vite.config.ts`, `package.json`, `index.html`, `metadata.json`, `.env.example`), plus dependency vulnerability scanning (`bun audit`: 0 vulnerabilities across 329 packages).

**Issues Resolved:**
- **Cross-Origin API Key Header Guard (`src/lib/byokVault.ts`):** Tightened the fetch interceptor URL matcher so `x-byok-gemini-key` is attached only when both the resolved origin matches the application's own origin and the pathname begins with `/api/gemini/`. Third-party and protocol-relative URLs (`https://evil.example/api/gemini/chat`, `//evil.example/api/gemini/chat`) no longer receive the header.
- **Server-Side Input, MIME & GenUI Output Hardening (`server.ts`):** Added strict MIME allowlists for uploaded image, audio, and video payloads and for returned generated media `data:` URIs (plus `https://` enforcement on generated video URIs). Added input length bounds on prompts, chat history, and scene context; redacted `AIza...` key substrings in formatted error messages; and enforced `validateGenUIPayload` server-side on `/api/gemini/genui-card` model JSON output before returning responses.
- **HTTP Response Headers (`server.ts`):** Disabled `x-powered-by` and added `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin` while preserving iframe compatibility.

**Safeguards Verified:**

| Control | Scope | Verification Result |
| --- | --- | --- |
| Secret Isolation & Key Handling | `server.ts`, `.env.example`, `src/lib/byokVault.ts` | Server-side `GEMINI_API_KEY` stays in `process.env`; BYOK headers stripped from `req.headers` onto `req.byokKey` and restricted to same-origin `/api/gemini/*` calls. |
| XSS & Safe Rendering | `src/components/*`, `src/domain/genUiCatalog.ts` | Zero `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or `new Function` sinks; D3 renders via `.text(...)`; GenUI widgets pass an allowlisted component catalog and `<`/`>` stripping on both server and client. |
| Upload & Model Input Bounds | `server.ts` | Image, audio, and video endpoints reject non-allowlisted MIME types with HTTP `400`; chat history, prompts, and context strings are bounded. |
| Cryptographic Attestation Integrity | `src/domain/attestation.ts`, `server.ts` | `/api/attestation/sign` enforces 64-char hex SHA-256 `payloadHash` format; Ed25519 signatures verify cleanly against SPKI DER public key; Merkle tree enforces `0x00`/`0x01` domain separation. |
| Dependency Audit | `package.json`, `bun.lock` | `bun audit` completed with 0 vulnerabilities across 329 checked packages. |

---

## PoC Verification

All checks below ran live after applying fixes and restarting the server on `http://localhost:3000`:

1. **Cross-Origin BYOK Header Isolation (`src/lib/byokVault.test.ts`)**
   - **Check:** Invoked `window.fetch` against `/api/gemini/chat`, `http://localhost:3000/api/gemini/genui-card`, `/api/health`, `https://evil.example/api/gemini/chat`, and `//evil.example/api/gemini/chat` with a test key loaded in `sessionStorage`.
   - **Result:** Same-origin `/api/gemini/*` calls received `x-byok-gemini-key`; `/api/health` and both external/protocol-relative origins received `null` (`13/13` unit tests passed).

2. **Disallowed MIME-Type & Malformed Digest Rejection (`http://localhost:3000`)**
   - `POST /api/gemini/analyze-image` with `mimeType: "text/html"` -> **HTTP 400**
   - `POST /api/gemini/transcribe` with `mimeType: "application/javascript"` -> **HTTP 400**
   - `POST /api/gemini/chat` with `attachment.mimeType: "image/svg+xml"` -> **HTTP 400**
   - `POST /api/attestation/sign` with `payloadHash: "not-a-sha256"` -> **HTTP 400**

3. **Security Headers & Live Ed25519 + GenUI Schema Verification (`http://localhost:3000`)**
   - `GET /api/health` -> **HTTP 200**, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `x-powered-by: null`.
   - `POST /api/attestation/sign` -> **HTTP 200**, Ed25519 signature verified `true` via `crypto.verify` against returned `publicKeyHex`.
   - `POST /api/gemini/genui-card` -> **HTTP 200** (`1010.3 ms` wall / `875 ms` model time), validated `CaseSummaryCard` returned through `validateGenUIPayload`.
