# Security Policy

## Reporting a Vulnerability

Please **do not** report suspected security vulnerabilities through public GitHub issues, discussions, or pull requests.

Instead, report them privately via **GitHub Security Advisories**: open [**Report a vulnerability**](../../security/advisories/new) under the repository's _Security_ tab.

To help reproduce and triage the issue quickly, please include:

- The affected component or surface (`apps/web`, `apps/api`, `apps/compiler_workers`, `packages/*`, or `compose.yaml` / Nginx configuration).
- Step-by-step reproduction instructions or a minimal proof-of-concept (such as a `#share=` payload, legacy XML snippet, or `curl` request).
- Any non-default configuration required to trigger the issue.
- Your assessment of the potential impact (especially regarding classroom/student data protection or cross-session escalation).

### What to Expect

EDU Lab is a non-commercial, independently maintained open-source educational project (there is no paid bug bounty program). Reports are handled on a best-effort basis:

- **Acknowledgement:** Usually within **3–5 days**.
- **Remediation & Disclosure:** Confirmed vulnerabilities are fixed on `main`, and we welcome coordinated disclosure once a fix has been released and deployed. Credit in the advisory or release notes is gladly given if desired.

Please test exclusively against your own local instance (`pnpm run dev` or `podman compose up`) and **never** run automated scanners, fuzzers, or denial-of-service tests against public EDU Lab deployments.

## Supported Versions

EDU Lab follows a rolling release model from `main`. Security fixes are applied solely to the latest state of `main`:

| Version / Branch | Supported |
| :--------------- | :-------- |
| `main`           | Yes       |
| Older commits    | No        |

## Scope and Architecture Context

Before reporting an issue, please review [`docs/security_analysis.md`](docs/security_analysis.md) (threat model, trust boundaries, and baseline controls) and [`docs/security_guidelines.md`](docs/security_guidelines.md).

### In Scope

- **Authentication, sessions & access control:** Login/reset flaws, CSRF bypasses, session/token handling, or authorization (IDOR) bugs across individual accounts, teacher groups, student picture-password accounts, templates, and program version histories.
- **Cross-session client attacks:** XSS, SVG script injection, or tab crashes triggered by opening an untrusted `#share=` link, legacy XML file, or student group program.
- **Codegen & workspace integrity:** Blockly field/identifier injection into generated Python or C++, MakeCode (`pxt`) extension sanitization bypasses, or canvas desynchronization that compiles hidden code not visible on the Blockly workspace.
- **Compiler worker & container boundaries:** Authentication bypasses, host/secret access, or sandbox escapes in `apps/compiler_workers` or `compose.yaml`.
- **Resource exhaustion & abuse controls:** Pre-auth memory/CPU exhaustion (ReDoS, unbounded allocations, stack overflows), storage quota bypasses, or mail/chat rate-limit bypasses.
- **Robot pairing (`token-daemon`):** Unauthorized takeover of paired `ev3dev` robot sessions or header/path injection on `/rest/*`.

### Out of Scope (By Design)

- **Local physical hardware state:** Classroom microcontrollers are designed to be reprogrammed; editing target code in the local _Code_ drawer or reconnecting to a single browser-authorized USB/serial device in the user's physical possession is intended behavior.
- **Development-only modes on public networks:** Issues that require starting the server with `--dev`, `EDU_LAB_ALLOW_LOCAL_CPP=true` (in-process C++ compilation without an isolated compiler worker), `COOKIE_SECURE=false`, or unconfigured reverse-proxy `X-Forwarded-For` trust (`docs/deployment.md`).
- **LLM output quality:** Non-deterministic or inaccurate programming hints from the optional AI chat buddy ("Eddi") that do not involve XSS, server-side injection, quota bypass, or personal-data leakage.
