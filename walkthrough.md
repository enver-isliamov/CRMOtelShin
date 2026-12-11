# Security Summary

**Reviewed Files**: 14
**Issues Resolved**: 5

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Git Secret Exposure & Repo Hygiene | `.gitignore`, `.env.example`, `services/firebaseAuth.ts` | 1–10 | `.gitignore` was empty and `firebase-applet-config.json` (containing the Firebase web API key) was tracked in a public GitHub repository, triggering GitHub Secret Scanning. | Medium | Needs Follow-Up | Added `.gitignore` (`firebase-applet-config.json`, `.env*`, `node_modules/`, `dist/`), `.env.example`, and updated `services/firebaseAuth.ts` to support `VITE_FIREBASE_*` env vars cleanly. Follow-up needed: untrack `firebase-applet-config.json` from Git (`git rm --cached firebase-applet-config.json`), restrict/rotate the API key in Google Cloud Console, and add `VITE_FIREBASE_*` vars in Vercel. |
| Server-Side Request Forgery (SSRF) | `api/crm.ts`, `vite.config.ts`, `utils/googleSheetUrl.ts` | 206 | The `fetch_google_sheet_csv` proxy fetched arbitrary URLs with automatic redirect following, potentially allowing requests to non-Google or internal network hosts. | High | Fixed | Replaced raw `fetch` with `fetchAllowedGoogleSheetCsv`, enforcing `https:`, Google-only host allowlists (`docs.google.com`, `sheets.googleapis.com`, `drive.google.com`, `*.googleusercontent.com`), and manual redirect validation. |
| Unauthenticated Cron Triggers | `api/ping.ts`, `api/cron-reminders.ts`, `utils/firebaseServerAuth.ts` | 42 | Cron handlers skipped authorization whenever `CRON_SECRET` was unset in the environment, leaving reminder dispatch open to anonymous callers. | High | Fixed | Enforced fail-closed `verifyCronOrAdminRequest` using constant-time `CRON_SECRET` comparison or verified Firebase Admin Bearer token check. |
| HTML Injection in Telegram Bot Messages | `api/bot.ts`, `api/crm.ts` | 95 | User-supplied Telegram text, phone numbers, and car numbers were inserted raw into Telegram `HTML` messages, and webhook secret headers were unchecked. | Medium | Fixed | Added `escapeHtml` sanitization on all untrusted fields before sending Telegram HTML messages, and added `TELEGRAM_WEBHOOK_SECRET` timing-safe verification + registration support. |
| Unsanitized HTML Rendering in Message Preview | `components/ClientDetailsPage.tsx`, `components/ui/VisualEditor.tsx`, `utils/sanitizeHtml.ts` | 814 | Client fields interpolated into templates/receipts and raw HTML previews were rendered via `dangerouslySetInnerHTML` and `innerHTML` without sanitization. | Medium | Fixed | Added `escapeHtmlText` on interpolated client fields and `sanitizeHtmlForEditor` DOMParser allowlist sanitization before rendering HTML in `ClientDetailsPage` and `VisualEditor`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Admin Authentication & API Gate | `utils/firebaseServerAuth.ts`, `api/crm.ts`, `api/messages.ts`, `api/setup.ts` | Verifies Firebase RS256 ID tokens against Google public X.509 certificates, checks `email_verified === true`, and restricts all CRM API routes to the allowlisted owner email (`enverphoto@gmail.com`). |
| Database Queries | `api/crm.ts`, `api/bot.ts`, `api/messages.ts`, `api/cron-reminders.ts` | All PostgreSQL statements use parameterized `$1`, `$2` bindings with no string-interpolated SQL values. |
| Private Server Secrets | `api/bot.ts`, `api/crm.ts`, `api/messages.ts`, `.env.example` | `POSTGRES_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, and `CRON_SECRET` remain strictly server-side in `process.env` and never enter the client bundle. |
| Firestore Security Rules | `firestore.rules` | Restricts `users/{userId}` document reads and role-safe writes to the verified account owner; verified cleanly with `@firebase/eslint-plugin-security-rules`. |

## PoC Verification

### Unauthenticated Access to Cron Endpoints Without `CRON_SECRET`
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Fail-Closed Authorization |
| Impact | High |
| Affected File | `api/cron-reminders.ts:65` |
| Test Scenario | `GET /api/cron-reminders` sent with no `Authorization` header while `process.env.CRON_SECRET` is unset |

#### How It Was Fixed
Replaced the conditional check (`if (process.env.CRON_SECRET && ...)`) with `verifyCronOrAdminRequest(req)`, which rejects requests unless either a configured `CRON_SECRET` matches in constant time or a valid owner Firebase ID token is supplied.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Anonymous request enters `handler` at `api/cron-reminders.ts:65` | Enters try block |
| 2 | `verifyCronOrAdminRequest(req)` runs in `utils/firebaseServerAuth.ts:175` | `CRON_SECRET` check fails; `verifyFirebaseAdminRequest(req)` throws missing Bearer token error |
| 3 | Catch block executes `return res.status(401).json({ error: 'Unauthorized' })` | **Handled Safely (HTTP 401)** |

#### Conclusion
**Fix Verified** - Cron endpoints no longer execute database queries or send Telegram messages without valid authorization even if `CRON_SECRET` has not been configured yet.

### SSRF via Google Sheet Proxy URL
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated Outbound Proxy Fetch (SSRF) |
| Impact | High |
| Affected File | `api/crm.ts:200` |
| Test Scenario | `POST /api/crm` (`action: 'fetch_google_sheet_csv'`, `url: 'http://169.254.169.254/latest/meta-data/'`) |

#### How It Was Fixed
Added `validateGoogleSheetUrl` and `fetchAllowedGoogleSheetCsv` in `utils/googleSheetUrl.ts` enforcing `https:` protocol and strict Google domain allowlisting on both the initial request and every manual redirect hop.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Payload enters `fetch_google_sheet_csv` in `api/crm.ts:200` | Admin auth checked first, then passes `targetUrl` to `fetchAllowedGoogleSheetCsv` |
| 2 | `validateGoogleSheetUrl` parses URL in `utils/googleSheetUrl.ts:15` | Rejects `http:` protocol and non-Google host `169.254.169.254` immediately |
| 3 | Error caught in `api/crm.ts:231` and returned safely without outbound `fetch` | **Handled Safely (Blocked Before Network Request)** |

#### Conclusion
**Fix Verified** - The backend Google Sheet CSV proxy can only connect over HTTPS to verified Google Sheets/Drive/usercontent hosts.

### Stored HTML Script Payload in Client Message Preview
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsanitized Client Field Interpolation into HTML Preview |
| Impact | Medium |
| Affected File | `components/ClientDetailsPage.tsx:496` |
| Test Scenario | Client `Имя клиента` set to `Иван <img src=x onerror=alert(1)>` rendered in receipt/template preview |

#### How It Was Fixed
Applied `escapeHtmlText` to interpolated client values when assembling HTML templates and receipts, and passed the resulting markup through the `sanitizeHtmlForEditor` DOMParser allowlist before rendering into `dangerouslySetInnerHTML` and `VisualEditor`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Receipt/template preview builds from `client` fields in `ClientDetailsPage.tsx:496` | `<img src=x onerror=alert(1)>` is escaped to literal text via `escapeHtmlText` |
| 2 | Preview renders via `sanitizeHtmlForEditor(preview)` in `ClientDetailsPage.tsx:814` | Disallowed elements and event attributes (`onerror`) are stripped by `utils/sanitizeHtml.ts` |
| 3 | Browser inserts sanitized DOM nodes | **Handled Safely (Script Never Executes)** |

#### Conclusion
**Fix Verified** - Untrusted HTML or script payloads inside client fields or message templates are rendered safely as plain text and cannot execute scripts in the browser.
