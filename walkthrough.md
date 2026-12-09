# Security Summary

**Reviewed Files**: 48
**Issues Resolved**: 14

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Self-Upgrade & Quota Bypass | `firestore.rules` | 245 | Non-admin user updates on `/users/{userId}` allowed self-modifying `tier`, `subscriptionStatus`, and resetting `dailyPromptCount` back to `0` on the same `usageDate`. | High | Fixed | Removed `tier` and `subscriptionStatus` from non-admin writable keys (keeping only `billingCycle` via `updateUserBillingCycle()`), enforced monotonic `dailyPromptCount`, and aligned Pricing UI copy. |
| Unconstrained Local Probe URL | `src/components/QpuConnectWizardModal.tsx` | 197 | In Custom / Local Rig mode, the client `Check` button passed arbitrary user-entered URLs to `fetch()` with cookies and redirects enabled. | Medium | Fixed | Restricted local probe targets to explicit `http://` or `https://` loopback hosts (`127.0.0.1`, `localhost`, `[::1]`) with `credentials: 'omit'` and `redirect: 'error'`. |
| Auth Metadata Leak in Error UI | `src/components/ErrorBoundary.tsx` | 20 | Serialized Firestore errors containing `authInfo` (user ID, email, provider details) were displayed directly inside the crash screen. | Medium | Fixed | Parsed structured Firestore error JSON in `getDerivedStateFromError` and extracted only the error message, operation type, and path while stripping `authInfo`. |
| Unthrottled AI & Probe Endpoints + Proxy IP Spoofing | `server.ts` | 54, 304, 353 | Express omitted `trust proxy`, causing Cloud Run callers to share a single rate-limit bucket behind the load balancer, and `/api/qpu/probe` had no rate limit. | Medium | Fixed | Enabled `app.set('trust proxy', 1)` so `req.ip` resolves per-client forwarded IPs, and attached `qpuRateLimiter` to `POST /api/qpu/probe` as well as `/api/qpu/submit`. |
| Global Shared QPU Job Queue | `server.ts`, `src/lib/sessionId.ts`, `src/components/CompilerQpuView.tsx` | 15, 449, 495 | `GET /api/qpu/jobs` returned the global server-wide `qpuJobQueue` across all visitors and leaked job metadata across sessions. | Medium | Fixed | Scoped `qpuJobQueue` by validated `x-wb-session-id` header (`/^[a-zA-Z0-9_-]{8,64}$/`), pruned entries >1h old, and stripped `sessionId` before serialization. |
| QPU Header Injection & Silent Upstream Failure | `server.ts` | 417, 424, 434 | `/api/qpu/submit` forwarded `callerToken` into an HTTP `Authorization` header without control-character validation and silently marked failed upstream calls as `dry_run_calibrated`. | High | Fixed | Validated `backendId` (`/^[a-zA-Z0-9._:-]{1,80}$/`), rejected non-printable or whitespace tokens in `callerToken` (`/^[\x21-\x7E]{4,512}$/`), set `redirect: 'error'`, and surfaced upstream HTTP errors explicitly. |
| Unbounded Chat SSE Disconnect & Envelope Directives | `server.ts`, `src/store/simulationStore.ts`, `src/App.tsx` | 108, 571, 593 | Prematurely closed SSE connections kept reading Gemini streams, and AI `[[WB_ACTION:...]]` directives or restored workspaces could push out-of-range Q15 parameters. | Medium | Fixed | Linked `res.on('close')` + `AbortSignal.timeout(60_000)` to abort upstream `generateContentStream`, added explicit Q15 clamping helpers (`clampEpsQ15`, `clampMaxDeltaQ15`, `clampMaxResyncTicks`, `clampBatchWindowTicks`), and tightened `weightsQ15` Q15 bounds (`[-32768, 32767]`) in `firestore.rules`. |
| Orphaned Thread Messages & Async Listener Throws | `src/services/firestoreService.ts` | 58, 250, 347 | `deleteChatThread()` deleted parent `/threads/{id}` before child messages (breaking rule lookups and orphaning subdocs), and `onSnapshot` error callbacks threw uncaught async exceptions. | Medium | Fixed | Batch-deleted owned messages (`<= 400`/batch) prior to deleting parent thread docs, switched listener errors to non-throwing `reportFirestoreError()` wired to a recoverable UI Retry banner, and split create-vs-update writes to preserve immutable `createdAt`. |
| Oversized Request Payloads & Error Disclosure | `server.ts` | 80, 315, 520 | Express accepted up to `2mb` JSON bodies, forwarded unbounded message histories, and returned raw upstream Gemini SDK error strings to callers. | Medium | Fixed | Lowered `express.json` limit to `512kb`, added a malformed-JSON `400` handler, sliced message history and `telemetryContext`, and mapped upstream exceptions through `sanitizeGeminiError()`. |
| Untrusted Research Citation Links | `src/components/ResearchAssistantView.tsx` | 75, 109 | Autonomous research reports and citation panels render external markdown links and image URIs returned from web search steps. | High | Fixed | Rendered markdown exclusively as React elements (zero raw HTML injection) and validated every link and external image URI with `isSafeHttpUrl()` on both server and client. |
| Missing HTTP Hardening Headers | `server.ts` | 305 | Express exposed `X-Powered-By` and omitted `X-Content-Type-Options`, `Referrer-Policy`, and `Permissions-Policy`. | Low | Fixed | Disabled `x-powered-by` and added `nosniff`, `strict-origin-when-cross-origin`, and restrictive `Permissions-Policy` headers without blocking iframe embedding. |
| Transitive Dependency Advisory (`@grpc/grpc-js`) | `bun.lock` (`firebase`) | 15 | `bun audit` flags `@grpc/grpc-js@1.9.16` (1 high, 1 low) nested under `@firebase/firestore-compat > @firebase/firestore`. | Low | Needs Follow-Up | Browser Firebase Web SDK does not invoke Node `@grpc/grpc-js` (`firebase-admin` is not installed). Track upstream `firebase` SDK releases to pull `@grpc/grpc-js >= 1.13.6`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server.ts` | `GEMINI_API_KEY` is read strictly on the server from `process.env`, validated before SDK calls, and never exposed to browser bundles or UI inputs. |
| Cloud QPU Endpoint Allowlist | `server.ts` | `/api/qpu/probe` and `/api/qpu/submit` map `providerId` strictly through `QPU_PROVIDER_ALLOWLIST` with `redirect: 'error'`, blocking SSRF targets. |
| Research Interaction IDs & Agent Allowlist | `server.ts` | `/api/research` and `/api/research/:id` restrict `agent` against `ALLOWED_RESEARCH_AGENTS` and validate interaction IDs against `/^[a-zA-Z0-9_.-]{4,200}$/`. |
| QASM Angle Parsing | `src/engine/quantumSolver.ts` | `parseQasmAngle()` evaluates numeric and `pi` symbolic angles via regex decomposition without `eval` or `Function`. |
| Firestore Ownership, RBAC & Validation | `firestore.rules` | Enforces email-verified identity (`request.auth.token.email_verified == true`), strict field allowlists (`hasAll`/`hasOnly`), Q15 range checks, parent ownership gates, join-code membership verification, and immutable `ownerId`/`createdAt` timestamps. |
| Chat & Research Markdown Rendering | `src/components/MarkdownRenderer.tsx`, `src/components/ResearchAssistantView.tsx` | All assistant outputs and reports render exclusively via React virtual DOM nodes with no `dangerouslySetInnerHTML`. |

---

## PoC Verification

### 1. User Tier Self-Upgrade & Quota Reset Bypass

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Field-Level Access Control in Firestore Rules |
| Impact | High |
| Affected File | `firestore.rules:245-263` and `src/services/firestoreService.ts:183-196` |
| Test Scenario | Non-admin signed-in user attempts an update on `/users/{uid}` setting `tier: "lab"` or resetting `dailyPromptCount: 0` on the same `usageDate`. |

#### How It Was Fixed
Removed `tier` and `subscriptionStatus` from non-admin `affectedKeys().hasOnly(...)` allowlists in `/users/{userId}`, added `updateUserBillingCycle()` for self-service monthly/annual switches on the user's current plan, and enforced monotonic `dailyPromptCount` unless `usageDate` changes.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Non-admin user submits an update targeting `/users/{uid}` with `{ tier: "lab", updatedAt: serverTimestamp() }` or `{ dailyPromptCount: 0, usageDate: existing.usageDate }`. | Enters `match /users/{userId}` `allow update` at `firestore.rules:245` |
| 2 | `isAdmin()` evaluates to `false` (`firestore.rules:20-25`). | Falls through to non-admin branches (`firestore.rules:254-262`) |
| 3 | `tier` is absent from all three non-admin `affectedKeys().hasOnly(...)` lists; same-day `dailyPromptCount < existing().dailyPromptCount` fails check at `firestore.rules:259`. | **Rejected (`PERMISSION_DENIED`)** |

#### Conclusion
**Fix Verified** — Non-admin users cannot escalate subscription tiers or reset their daily prompt counter in Firestore while retaining self-service billing-cycle updates.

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
| 2 | Guard parses the payload and strips `authInfo` while surfacing sanitized diagnostics. | Only `error`, `operationType`, and `path` remain |
| 3 | Rendered error screen displays recovery actions without email/UID/provider metadata. | **Handled Safely** |

#### Conclusion
**Fix Verified** — Account emails, UIDs, and OAuth provider metadata are stripped before rendering application error screens.

---

### 4. Unsafe Markdown Link & External URI Handling in Research Reports

#### Summary
| Field | Value |
|---|---|
| Issue Type | Script-Protocol Link Injection (`javascript:` / `data:` links) |
| Impact | High |
| Affected File | `server.ts:137-260` and `src/components/ResearchAssistantView.tsx` |
| Test Scenario | Research output or citation metadata includes `[Verify](javascript:alert(1))` or an image URI `javascript:alert(1)`. |

#### How It Was Fixed
Removed all raw HTML parsing in favor of safe React element tokenization, and gated every link and external image URL through `isSafeHttpUrl()` on both server and client so only `http:` and `https:` URLs become clickable anchors or loaded URIs.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malicious link `[Verify](javascript:alert(1))` appears in report markdown or tool output. | Enters `extractInteractionDetails()` (`server.ts:147`) or markdown inline tokenizer |
| 2 | `isSafeHttpUrl("javascript:alert(1)")` parses protocol `javascript:` and returns `false`. | Fails `http:` / `https:` allowlist check |
| 3 | Renderer outputs a plain text `<span>` rather than an `<a>` tag; server drops non-HTTP citation/image URIs. | **Handled Safely** |

#### Conclusion
**Fix Verified** — Script-scheme URLs cannot execute from autonomous research citations, markdown links, or image artifacts.

---

### 5. Proxy-Aware Rate Limits, Header Injection Guard & Session-Scoped QPU Queue

#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Session Queue Exposure, CRLF Token Injection & Shared Rate-Limit Buckets |
| Impact | High |
| Affected File | `server.ts:15-20, 304-505` and `src/lib/sessionId.ts` |
| Test Scenario | Unauthenticated caller passes `callerToken: "abc\r\nX-Injected: 1"` to `/api/qpu/submit`, sends >30 requests/min through Cloud Run's proxy to `/api/qpu/probe`, or calls `GET /api/qpu/jobs` from a different browser session. |

#### How It Was Fixed
Enabled `app.set('trust proxy', 1)`, attached `qpuRateLimiter` to `POST /api/qpu/probe`, validated `backendId` (`/^[a-zA-Z0-9._:-]{1,80}$/`) and `callerToken` (`/^[\x21-\x7E]{4,512}$/`), set `redirect: 'error'` on outbound fetches, and partitioned `qpuJobQueue` by validated `x-wb-session-id` header (`getSessionScope`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malformed token `"abc\r\nX-Injected: 1"` hits `POST /api/qpu/submit`. | Fails `/^[\x21-\x7E]{4,512}$/` check at `server.ts:435` |
| 2 | Route immediately returns HTTP `400` without constructing an `Authorization` header or calling IonQ. | **Rejected (`400 Bad Request`)** |
| 3 | Another browser polls `GET /api/qpu/jobs` with a different `x-wb-session-id`; filter `j.sessionId === sessionId` isolates job records. | **Cross-Session Isolation Verified** |

#### Conclusion
**Fix Verified** — QPU tokens cannot inject HTTP headers, probe endpoints are rate-limited per forwarded client IP, and queued jobs stay isolated per browser session.

---

### 6. Q15 Envelope Clamping & Cascading Thread Deletion Integrity

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unclamped Input Mutation & Orphaned Subcollection Documents |
| Impact | Medium |
| Affected File | `src/store/simulationStore.ts:108-126`, `firestore.rules:116-124`, `src/services/firestoreService.ts:347-370` |
| Test Scenario | Assistant emits `[[WB_ACTION:{"type":"set_envelope","epsQ15":999999}]]` or user deletes a non-empty `/threads/{threadId}` chat thread. |

#### How It Was Fixed
Clamped all Q15 parameters (`epsQ15`, `maxDeltaQ15`, `maxResyncTicks`, `batchWindowTicks`, and `weightsQ15[0..3]`) before store updates and Firestore writes, enforced Q15 bounds inside `firestore.rules:120-124`, and updated `deleteChatThread(uid, threadId)` to batch-delete owned messages while the parent thread document still exists.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | AI action `set_envelope` supplies `epsQ15: 999999`. | Calls `simulationStore.updateEnvelope` -> `clampEpsQ15(999999)` (`2048`) |
| 2 | Direct Firestore client attempt sends `weightsQ15: [99999, 0, 0, 0]` to `/workspaces/{id}`. | Rejected by `data.weightsQ15[0] <= 32767` in `firestore.rules:121` |
| 3 | `deleteChatThread(uid, threadId)` deletes child `/messages` chunks first so parent `get(...).data.ownerId == request.auth.uid` succeeds, then deletes `/threads/{threadId}`. | **Zero Orphaned Subdocuments** |

#### Conclusion
**Fix Verified** — Envelope/weight bounds hold identically across client store, service serialization, and Firestore rules, and thread deletions cascade cleanly.
