# CDP Learning Accelerator: handover

Written 11 December 2026 for whoever takes over hosting, maintaining or extending the tool.
It describes the tool as it is on the `main` branch today.

Related documents:
- [README.md](../README.md): settings reference and the governance features in detail
- [rafeeq-integration.md](rafeeq-integration.md): connecting Rafeeq to an organisation's own LLM
- [floor-plan.html](floor-plan.html): a visual map of every screen

## 1. What the tool is

The CDP Learning Accelerator helps a learning team design the learning that gets people to adopt a
new Common Digital Platform. It walks one platform initiative from the business need to an
Initiative Design Document that a vendor can build from.

It is a learning-design tool. Rafeeq, the AI companion, is optional help on some steps; every step
works without it.

### The flow (12 steps)

| Phase | Steps |
|---|---|
| Define | Business Needs, Persona Selection, Proficiency Level, Capability Architecture |
| Design | Learning Modes |
| Assess | Assessment Modes, Readiness Evidence |
| Design (content) | Upload activities, Classify, Map Personas, Learning Paths, Design Document Hand-off |
| Deploy, Measure | Not built; hidden from the phase timeline and the progress figure |

Outputs: the Initiative Design Document (downloadable), learning paths per persona, and an Excel
workbook of classified activities.

### Other screens

Landing page (with the introduction video), Dashboard, the How to use manual with a Help tip on
every screen (`js/rules/help.js`; screens rebuilt with `tools/help-shots.py` after `node tests/e2e.cjs`), Ongoing and Completed Initiatives, Recently
deleted, a guided tour, and the floating Rafeeq robot (draggable; offers help after 30 seconds of
inactivity).

## 2. Where it runs today

| Item | Value |
|---|---|
| Live address | https://cdplearningaccelerator.com (`www` redirects to it) |
| Host address | https://cdp-learning-accelerator.onrender.com |
| Hosting | Render, free web service, defined in `render.yaml` |
| Code | GitHub repository `KhalidElbadrawy/cdp-learning-accelerator`, branch `main` |
| Database | PostgreSQL on Render, connected through `DATABASE_URL` |
| Domain | Registered at GoDaddy; DNS records point to Render; Render issues the TLS certificate |
| AI | Anthropic API (Claude) through the server |

Every push to `main` deploys automatically. Render runs
`npm ci && npm test && node tools/build.mjs`, then `node server.mjs`. If a test fails the deploy
stops and the current live version stays up. The health check is `/api/rafeeq/status`.

On the free plan the service sleeps when idle, so the first visit after a quiet period takes up to
a minute.

## 3. Architecture

```
Browser (one HTML file) ──► Node server (server.mjs) ──► PostgreSQL
                                     │
                                     └──► AI connector (server/ai) ──► LLM
```

- **Front end.** Plain JavaScript modules with no framework. `tools/build.mjs` inlines all
  modules, styles, fonts and images into one self-contained `index.html` (about 950 KB).
  `dev.html` loads the modules directly for development.
- **Server.** One Node process using only Node's built-in HTTP module. It serves `index.html`
  and the files in `assets/`, and exposes the API under `/api/`. Two packages are installed:
  `pg` and `@anthropic-ai/sdk`. Node 20 or later.
- **Database.** PostgreSQL. Tables are created on start-up; there are no migration scripts to run.
  Without `DATABASE_URL` the tool still works, with each browser keeping its own initiatives.
- **AI connector.** `server/ai` carries prompts to a model: `anthropic`, `openai` (any
  OpenAI-style endpoint) or `off`. The browser never sees a key.

### Repository layout

| Path | Contents |
|---|---|
| `server.mjs` | Web server, API routing, security headers, rate limits |
| `server/db.mjs` | Initiative storage and history |
| `server/auth.mjs` | Accounts, sessions, audit log (used when `signIn` is on) |
| `server/approvals.mjs` | Approval gates and escalation (when `approvals` is on) |
| `server/framework.mjs` | Framework content versions (when `contentEditor` is on) |
| `server/features.mjs` | Reads the feature switches |
| `server/ai/` | AI connector: `index.mjs`, `anthropic.mjs`, `openai.mjs` |
| `js/engine/` | The framework's logic (no screen code); covered by unit tests |
| `js/rules/` | Framework content: personas, modes, durations, document wording |
| `js/services/` | Browser-side calls to the server, file import and export |
| `js/ui/` | Screens (`views/`), actions, state (`store.js`), tour, Rafeeq robot |
| `css/app.css` | All styles |
| `assets/` | Fonts, Rafeeq image, introduction video, captions, poster, icon |
| `tools/build.mjs` | Builds `index.html` |
| `tools/rafeeq-check.mjs` | Connection check for an LLM |
| `tests/` | Unit tests (`*.test.js`) and a browser run (`e2e.cjs`) |
| `features.json` | Feature switches |
| `render.yaml` | Render deployment definition |

### Database tables

| Table | Created by | Purpose |
|---|---|---|
| `initiatives`, `initiative_history` | `server/db.mjs` | Initiatives and their change history |
| `users`, `sessions`, `audit_log`, `rafeeq_usage` | `server/auth.mjs` | Sign-in (only when on) |
| `approval_requests`, `approval_delegations`, `app_settings` | `server/approvals.mjs` | Approvals (only when on) |
| `framework_versions`, `framework_draft` | `server/framework.mjs` | Content editor (only when on) |

Saves carry a version number, so one person cannot silently overwrite another's newer change.
Deletes are soft. History and deleted initiatives are kept for 90 days (`HISTORY_DAYS`).

## 4. Running it

```bash
npm ci
node tools/build.mjs
node server.mjs            # http://localhost:3000
```

Tests:

```bash
npm test                                         # unit tests; database tests are skipped
TEST_DATABASE_URL=postgres://... npm test        # all 112 tests; use a disposable database
node tests/e2e.cjs                               # browser run, needs Playwright; prints 20 "ok" lines
npm run rafeeq:check                             # proves an LLM connection works
```

One build rule to know: the build replaces the text `assets/rafeeq.webp` with the embedded image
wherever it appears in JavaScript, including comments. Keep that text in one place only
(`js/ui/views/auth.js`).

## 5. Settings (environment variables)

Values are secrets or deployment choices. They are set in the host's environment settings and are
never stored in the repository.

| Variable | Needed | Purpose |
|---|---|---|
| `PORT` | no | Listening port, default 3000 |
| `DATABASE_URL` | for shared storage | PostgreSQL connection string |
| `DATABASE_SSL` | no | `require` for servers that need TLS |
| `HISTORY_DAYS` | no | Days to keep history and deleted initiatives, default 90 |
| `RAFEEQ_PROVIDER` | no | `anthropic`, `openai` or `off` |
| `ANTHROPIC_API_KEY` | for Claude | Key for the Anthropic API |
| `RAFEEQ_BASE_URL`, `RAFEEQ_MODEL`, `RAFEEQ_API_KEY` | for own LLM | See rafeeq-integration.md |
| `RAFEEQ_AUTH_HEADER`, `RAFEEQ_JSON_MODE`, `RAFEEQ_TIMEOUT_MS`, `RAFEEQ_MAX_TOKENS` | no | LLM options |
| `ACCESS_CODE` | no | Code visitors enter before Rafeeq answers |
| `RATE_LIMIT` | no | Rafeeq requests per IP per 10 minutes, default 40 |
| `WRITE_LIMIT` | no | Save requests per IP per 10 minutes, default 900 |
| `LOGIN_LIMIT` | no | Sign-in attempts per IP per 10 minutes, default 20 |
| `ADMIN_INITIAL_PASSWORD` | when sign-in is on | First password of admin account AD-001 |
| `APPROVAL_TZ` | no | Time zone for approval deadlines, default UTC |
| `FEATURE_SIGN_IN`, `FEATURE_APPROVALS`, `FEATURE_CONTENT_EDITOR` | no | `on` or `off`; override `features.json` |

Set on Render today: `ANTHROPIC_API_KEY`, `DATABASE_URL`, `ADMIN_INITIAL_PASSWORD`.

## 6. Feature switches

`features.json` is currently:

```json
{ "signIn": false, "approvals": false, "contentEditor": false }
```

All three governance features are built and tested but switched off. As it runs today, anyone with
the link can use the tool and sees the same shared initiatives.

| Switch | Turns on | Needs |
|---|---|---|
| `signIn` | Accounts, roles (admin, team member, vendor), admin panel, audit log | a database |
| `approvals` | Three approval gates, review stage, escalation, delegation | `signIn` |
| `contentEditor` | Editing framework wording and inventories, with versions | `signIn` |

The README describes each in detail.

## 7. Security

- Security headers on every response: content security policy, `X-Content-Type-Options`,
  frame restrictions, and HSTS over HTTPS.
- Only `index.html` and listed file types under `assets/` are served. Server source is not reachable.
- Rate limits per IP on Rafeeq, saves and sign-in.
- AI keys stay on the server.
- With sign-in on: scrypt password hashes, hashed session tokens in HttpOnly cookies, 4-hour idle
  and 12-hour absolute session limits, account lock after 5 wrong passwords, a required request
  header and same-site origin on writes.
- Data sent to the model: platform name, outcomes, processes, personas, levels, activity names,
  modes and unit titles. No names, passwords or contact details.

## 8. Moving it on premises

The package to hand to IT is this repository. What they need to provide:

1. A server or container with Node 20 or later.
2. A PostgreSQL database, with its connection string in `DATABASE_URL`. Backups are the
   database's backups; the application keeps no other state.
3. HTTPS in front of the Node process (a reverse proxy or load balancer) and an internal address.
4. For Rafeeq, an OpenAI-style LLM endpoint: set `RAFEEQ_PROVIDER=openai`, `RAFEEQ_BASE_URL`,
   `RAFEEQ_MODEL` and, if needed, `RAFEEQ_API_KEY`, then run `npm run rafeeq:check`. Or set
   `RAFEEQ_PROVIDER=off`.
5. Their own build and deploy step in place of Render's: `npm ci`, `npm test`,
   `node tools/build.mjs`, `node server.mjs`.

Decisions still needed from IT:

- **Identity.** The built-in sign-in uses its own user names and passwords. Connecting the
  organisation's single sign-on is not built and would be new work in `server/auth.mjs`.
- **Technology stack.** Whether Node and PostgreSQL are acceptable as they are.
- **Outbound access.** See the SheetJS item below.

## 9. Known gaps and open items

| Item | Detail |
|---|---|
| Excel library loaded from the internet | Uploading or downloading a workbook loads SheetJS from `cdnjs.cloudflare.com` (`js/services/files.js`). On a closed network this fails. It should be bundled into the build before an on-premises move. |
| Single sign-on | Not built (see above). |
| Email notifications | Approvals do not send email; that needs a mail service. |
| Approval time zone | Deadlines are counted in UTC unless `APPROVAL_TZ` is set. |
| Deploy and Measure phases | Not built; hidden. Remove `locked` in `js/rules/framework.js` to show them again. |
| "Ask Rafeeq" chat | Built and kept working on the server, hidden in the interface. |
| Lists | No filter by owner on the initiative lists. |
| Browser tab title | Still reads "CDP Learning Accelerator Demo". |
| Introduction video | A faint grey circle shows for a fraction of a second near 1:27. |
| Free hosting plan | The Render service sleeps when idle; the first load is slow. |
| Workplace security filters | Some filters flag new or shared hosting domains. The custom domain was added to help; whether it passes the organisation's filter is not yet confirmed. |
| Not tested by hand | Search and filter interactions, "Save as PDF", and the sign-in label path. |

## 10. Accounts and access to transfer

Ownership of these sits with the current owner and has to be transferred or re-created:

- The GitHub repository
- The Render account (web service, database, environment values)
- The GoDaddy domain `cdplearningaccelerator.com`
- The Anthropic API key

## Contingency workbook

If the tool cannot be reached, the same framework can be worked through in Excel:
`docs/contingency/CDP-Learning-Accelerator-contingency.xlsx`. It covers every step up to the Design
Document with formulas only (no macros). Rafeeq is not part of it, so lesson plans are written by hand.

- Rebuild it after any change to the framework rules: `python3 tools/contingency-workbook.py`
  (needs Python 3 with `openpyxl`, and Node).
- Check it against the tool's engine: `python3 tools/contingency-check.py` (also needs LibreOffice).
  It fills a test scenario, recalculates, and compares classifications, levels and learning-path minutes.
- Keep a copy outside the tool (shared drive), since it is needed exactly when the tool is down.
