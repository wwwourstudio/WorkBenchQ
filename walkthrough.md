# Security Summary

**Reviewed Files**: 42
**Issues Resolved**: 8

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Self-Upgrade & Quota Bypass | `firestore.rules` | 215 | Non-admin user updates on `/users/{userId}` allowed self-modifying `tier`, `subscriptionStatus`, and resetting `dailyPromptCount` back to `0` on the same `usageDate`. | High | Fixed | Removed `tier` and `subscriptionStatus` from non-admin writable keys (keeping only `billingCycle` user-selectable) and enforced `incoming().dailyPromptCount >= existing().dailyPromptCount` on the same `usageDate`. Rules linted locally; external project deployment requires owner permission (`Needs Follow-Up`). |
| Unconstrained Local Probe URL | `src/components/QpuConnectWizardModal.tsx` | 197 | In Custom / Local Rig mode, the client `Check` button passed arbitrary user-entered URLs to `fetch()` with cookies and redirects enabled. | Medium | Fixed | Restricted local probe targets to explicit `http://` or `https://` loopback hosts (`127.0.0.1`, `localhost`, `[::1]`) with `credentials: 'omit'` and `redirect: 'error'`. |
| Auth Metadata Leak in Error UI | `src/components/ErrorBoundary.tsx` | 20 | Serialized Firestore errors containing `authInfo` (user ID, email, provider details) were displayed directly inside the crash screen. | Medium | Fixed | Parsed structured Firestore error JSON in `getDerivedStateFromError` and extracted only the error message, operation type, and path while stripping `authInfo`. |
| Unthrottled AI Endpoints | `server.ts` | 50, 364, 453 | `/api/chat` and the new `/api/research` routes lacked per-client rate limiting, allowing automated abuse against the server `GEMINI_API_KEY`. | Medium | Fixed | Added per-IP sliding-window rate limiters (`chatRateLimiter` at 30 req/min, `researchRateLimiter` at 20 req/min) with automatic bucket pruning. |
| Oversized Request Payloads & Error Disclosure | `server.ts` | 80, 311, 380 | Express accepted up to `2mb` JSON bodies, forwarded unbounded message histories, and returned raw upstream Gemini SDK error strings to callers. | Medium | Fixed | Lowered `express.json` limit to `512kb`, added a malformed-JSON `400` handler, sliced message history and `telemetryContext`, and mapped upstream exceptions through `sanitizeGeminiError()`. |
| Missing HTTP Hardening Headers | `server.ts` | 304 | Express exposed the default `X-Powered-By` header and omitted `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy`. | Low | Fixed | Disabled `x-powered-by` and added `nosniff`, `strict-origin-when-cross-origin`, and restrictive `Permissions-Policy` headers without blocking iframe embedding. |
| Untrusted Research Citation Links | `src/components/ResearchAssistantView.tsx` | 75, 109 | Autonomous research reports and citation panels render external markdown links and image URIs returned from web search steps. | High | Fixed | Rendered markdown exclusively as React elements (zero raw HTML injection) and validated every link and external image URI with `isSafeHttpUrl()` on both server (`server.ts:131`) and client (`ResearchAssistantView.tsx:75`). |
| Outdated Packages & External Firebase Deployment | `package.json`, `firestore.rules` | 13, 215 | `npm outdated` reports newer upstream releases (`express` 4.22.3 -> 5.3.0, `dotenv` 17.4.2 -> 18.0.10, `esbuild` 0.25.12 -> 0.28.2, `lucide-react` 0.546.0 -> 1.89.0, `motion` 12.43.0 -> 15.0.2). Deploying updated `firestore.rules` to `gen-lang-client-0169320464` requires Firebase project owner permissions. | Low | Needs Follow-Up | Kept Express 4.x to preserve routing compatibility with `server.ts`; owner should deploy `firestore.rules` via Firebase CLI/Console and schedule major dependency upgrades alongside a regression test pass. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server.ts` | `GEMINI_API_KEY` is read strictly on the server from `process.env`, validated before SDK calls, and never exposed to browser bundles or UI inputs. |
| Cloud QPU Endpoint Allowlist | `server.ts` | `/api/qpu/probe` maps `providerId` strictly through `QPU_PROVIDER_ALLOWLIST` (`ibm`, `ionq`, `quera`, `rigetti`), blocking arbitrary server-side outbound URLs. |
| Research Interaction IDs & Agent Allowlist | `server.ts` | `/api/research` and `/api/research/:id` restrict `agent` against `ALLOWED_RESEARCH_AGENTS` and validate interaction IDs against `/^[a-zA-Z0-9_.-]{4,200}$/`. |
| QASM Angle Parsing | `src/engine/quantumSolver.ts` | `parseQasmAngle()` evaluates numeric and `pi` symbolic angles via regex decomposition without `eval` or `Function`. |
| Firestore Ownership, RBAC & Validation | `firestore.rules` | Enforces email-verified identity (`request.auth.token.email_verified == true`), strict field allowlists (`hasAll`/`hasOnly`), parent thread ownership gates, join-code membership verification, and immutable `ownerId`/`createdAt` timestamps. |
| Chat & Research Markdown Rendering | `src/components/ChatFirstView.tsx`, `src/components/ResearchAssistantView.tsx` | All assistant outputs and reports render via React virtual DOM nodes with no `dangerouslySetInnerHTML`. |

---

## PoC Verification

### 1. User Tier Self-Upgrade & Quota Reset Bypass

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Field-Level Access Control in Firestore Rules |
| Impact | High |
| Affected File | `firestore.rules:215-233` |
| Test Scenario | Non-admin signed-in user attempts an update on `/users/{uid}` setting `tier: "lab"` or resetting `dailyPromptCount: 0` on the same `usageDate`. |

#### How It Was Fixed
Removed `tier` and `subscriptionStatus` from non-admin `affectedKeys().hasOnly(...)` allowlists in `/users/{userId}` and added a monotonic check ensuring `dailyPromptCount` cannot decrease unless `usageDate` advances to a new day.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Non-admin user submits an update targeting `/users/{uid}` with `{ tier: "lab", updatedAt: serverTimestamp() }` or `{ dailyPromptCount: 0, usageDate: existing.usageDate }`. | Enters `match /users/{userId}` `allow update` at `firestore.rules:215` |
| 2 | `isAdmin()` evaluates to `false` (`firestore.rules:20-25`). | Falls through to non-admin branches (`firestore.rules:224-232`) |
| 3 | `tier` is absent from all three non-admin `affectedKeys().hasOnly(...)` lists; for same-day usage updates, `incoming().dailyPromptCount >= existing().dailyPromptCount` fails when `0 < existing`. | **Rejected (`PERMISSION_DENIED`)** |

#### Conclusion
**Fix Verified** — Non-admin users cannot escalate subscription tiers or reset their daily prompt counter in Firestore.

---

### 2. Unconstrained Local Rig URL Probe

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated Outbound Client Fetch |
| Impact | Medium |
| Affected File | `src/components/QpuConnectWizardModal.tsx:197-220` |
| Test Scenario | User selects `Custom / Local Rig`, enters `http://169.254.169.254/latest/meta-data/` or `file:///etc/passwd`, and clicks `Check`. |

#### How It Was Fixed
Parsed the URL via `new URL()`, enforced `http:`/`https:` plus explicit loopback hostnames (`localhost`, `127.0.0.1`, `[::1]`), and configured `fetch()` with `credentials: 'omit'` and `redirect: 'error'`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | User clicks `Check` with `providerId === 'local_wgpu'` and `endpointUrl = "http://169.254.169.254/latest/meta-data/"`. | Enters `handleCheckEndpoint()` at `QpuConnectWizardModal.tsx:193` |
| 2 | `parsed = new URL(...)` extracts `parsed.protocol` (`http:`) and `parsed.hostname` (`169.254.169.254`). | Reaches loopback guard at `QpuConnectWizardModal.tsx:198-204` |
| 3 | `isLoopbackHost` evaluates to `false` (`169.254.169.254` is not `localhost`, `127.0.0.1`, or `[::1]`), returning early before `fetch()`. | **Blocked Safely** |

#### Conclusion
**Fix Verified** — Arbitrary internal metadata hosts, LAN IPs, and non-HTTP schemes are rejected before any network request is issued.

---

### 3. Auth PII Exposure in Error Boundary

#### Summary
| Field | Value |
|---|---|
| Issue Type | Sensitive Context Exposure in UI |
| Impact | Medium |
| Affected File | `src/components/ErrorBoundary.tsx:17-41` |
| Test Scenario | A component throws the serialized `FirestoreErrorInfo` JSON string containing `authInfo: { userId, email, providerInfo }`. |

#### How It Was Fixed
Updated `ErrorBoundary.getDerivedStateFromError` to detect structured Firestore error JSON, extract only `error`, `operationType`, and `path`, and omit all `authInfo` identity fields from rendered state.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `handleFirestoreError()` throws `new Error(JSON.stringify({ error, authInfo: { userId, email }, operationType, path }))`. | Caught by `ErrorBoundary.getDerivedStateFromError` at `ErrorBoundary.tsx:17` |
| 2 | Guard `raw.startsWith('{') && raw.includes('"operationType"')` parses the payload (`ErrorBoundary.tsx:20-26`). | Extracts only `error`, `operationType`, and `path` |
| 3 | Rendered `<p>` (`ErrorBoundary.tsx:52`) displays sanitized diagnostic text without `authInfo` PII. | **Handled Safely** |

#### Conclusion
**Fix Verified** — Account emails, UIDs, and OAuth provider metadata are stripped before rendering application error screens.

---

### 4. Unsafe Markdown Link & External URI Handling in Research Reports

#### Summary
| Field | Value |
|---|---|
| Issue Type | Script-Protocol Link Injection (`javascript:` / `data:` links) |
| Impact | High |
| Affected File | `server.ts:131-188` and `src/components/ResearchAssistantView.tsx:75-124` |
| Test Scenario | Research output or citation metadata includes `[Verify](javascript:alert(1))` or an image URI `javascript:alert(1)`. |

#### How It Was Fixed
Removed all raw HTML parsing in favor of safe React element tokenization, and gated every link and external image URL through `isSafeHttpUrl()` on both server and client so only `http:` and `https:` URLs become clickable anchors or loaded URIs.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malicious link `[Verify](javascript:alert(1))` appears in report markdown or tool output. | Enters `extractInteractionDetails()` (`server.ts:141`) or `renderInlineMarkdown()` (`ResearchAssistantView.tsx:84`) |
| 2 | `isSafeHttpUrl("javascript:alert(1)")` parses protocol `javascript:` and returns `false`. | Fails `http:` / `https:` allowlist check |
| 3 | `renderInlineMarkdown()` renders a plain `<span>Verify</span>` rather than an `<a>` tag; server extraction drops non-HTTP citation/image URIs. | **Handled Safely** |

#### Conclusion
**Fix Verified** — Script-scheme URLs cannot execute from autonomous research citations, markdown links, or image artifacts.

---

### 5. Rate-Limited & Bounded Gemini API Proxy Routes

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unthrottled Server Endpoints & Upstream Error Disclosure |
| Impact | Medium |
| Affected File | `server.ts:50-116, 311-315, 364-627` |
| Test Scenario | Automated caller sends >30 req/min to `/api/chat`, >20 req/min to `/api/research`, a >512 KB malformed JSON payload, or triggers a Gemini 403/500 error. |

#### How It Was Fixed
Configured `express.json({ limit: '512kb' })` with a JSON syntax error handler returning `400`, attached per-IP sliding-window limiters (`chatRateLimiter`, `researchRateLimiter`), sliced message history (`-40` / `-16`) and telemetry (`2200` chars), and sanitized upstream Gemini errors via `sanitizeGeminiError()`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Burst caller sends a 31st request within 60s to `/api/chat` or 21st request to `/api/research`. | Enters `createRateLimiter()` at `server.ts:53` |
| 2 | `entry.timestamps.length >= maxRequests` evaluates to `true` (`server.ts:60`). | Returns HTTP `429` before invoking Gemini SDK |
| 3 | Malformed JSON hits middleware at `server.ts:621` -> HTTP `400`; upstream SDK error enters `sanitizeGeminiError()` (`server.ts:80`) -> clean status/message without stack traces. | **Handled Safely** |

#### Conclusion
**Fix Verified** — Server proxy routes reject oversized/malformed bodies, throttle burst traffic, and mask internal SDK details.
