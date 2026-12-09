# CDP Learning Accelerator Demo

A browser-only app that walks a platform initiative through the CDP Learning Framework:
Define → Design → Assess, ending with an Initiative Design Document for the vendor.

## Structure
- `js/`, `css/`, `assets/`: source modules
- `dev.html`: loads the modules directly (serve over HTTP)
- `index.html`: single self-contained build (`node tools/build.mjs`)
- `tests/`: unit tests (`node --test tests/`) and an end-to-end run (`node tests/e2e.cjs`, needs Playwright)

## Run locally
```
npm install
ANTHROPIC_API_KEY=sk-ant-... npm start      # http://localhost:3000
```

## Rafeeq (AI assistant)
`server.mjs` serves the app and sends Rafeeq's requests through the AI connector in `server/ai`.
Keys stay on the server; the browser only talks to `/api/rafeeq/*`.
- `RAFEEQ_PROVIDER`: `anthropic` (Claude, the demo default when `ANTHROPIC_API_KEY` is set),
  `openai` (an organisation's own OpenAI-style LLM) or `off`.
- Connecting your own model, settings and the connection check (`npm run rafeeq:check`):
  [docs/rafeeq-integration.md](docs/rafeeq-integration.md).
- `ACCESS_CODE`: optional; visitors enter it once before Rafeeq answers.
- `RATE_LIMIT`: optional; Rafeeq requests per visitor IP per 10 minutes (default 40).

Opened inside claude.ai as an artifact (no server), Rafeeq falls back to the claude.ai permission.

## Deploy on Render
In Render: **New → Blueprint**, pick this repo, enter `ANTHROPIC_API_KEY`, and apply.
`render.yaml` builds the page and starts `server.mjs` as a free web service.
Every push to `main` redeploys automatically; the tests run first, and a failing build leaves the live version untouched.

## Shared storage (PostgreSQL)
With `DATABASE_URL` set, initiatives are kept in Postgres and everyone using the site sees the same
ones. Without it, each browser keeps its own (and inside claude.ai, the artifact's database is used).
- Tables are created on start-up (`server/db.mjs`): `initiatives` and `initiative_history`.
- Every save carries the version it was based on; a save on top of someone else's newer change is
  refused, and that person is shown the newer version. Colleagues' changes appear within 15 seconds.
- Deletes are soft: deleted initiatives can be restored from **Recently deleted** on the Ongoing
  Initiatives page. History and deleted initiatives are kept for `HISTORY_DAYS` (default 90).
- Initiatives saved in a browser before the database was connected can be moved in with one click.
- `DATABASE_SSL=require` for servers that need TLS (for example an External connection string).
- Database tests: `TEST_DATABASE_URL=postgres://... npm test` (use a disposable database).


## Feature switches
`features.json` switches the three governance features on or off (pushing a change to `main`
redeploys in about a minute). An environment variable overrides each one: `FEATURE_SIGN_IN`,
`FEATURE_APPROVALS`, `FEATURE_CONTENT_EDITOR` = `on` | `off`.

| Switch | What it controls | Needs |
|---|---|---|
| `signIn` | Accounts, sign-in and the admin panel | a database |
| `approvals` | Approval gates and escalation | `signIn` |
| `contentEditor` | The framework content editor | `signIn` |

With `signIn` off, initiatives are still shared through the database but anyone with the link can
use the tool, and approvals and the content editor are off too.

## Approval gates and escalation
With `approvals` on (`server/approvals.mjs`), three gates must be approved before the next phase opens:
**Define** (submitted from Capability Architecture), **Learning and assessment** (from Readiness
Evidence) and **Hand-off** (from Design Document Hand-off; the Design Document cannot be downloaded or
sent before it is approved). Gates are listed in `GATES` and can be changed there.
- Submitting locks the initiative until the approver decides or the submitter withdraws.
- Approvers approve, or return with a comment. Nobody approves their own submission.
- Changing anything an approved gate covers marks it "changed"; it must be approved again.
- Overdue after 1 working day (Monday to Friday), escalated to the backup approver after 1 more
  (Admin panel → Approvals; `APPROVAL_TZ` sets the time zone, default UTC).
- The admin can delegate approval to a team member between two dates.
- **Review stage** for junior team members: the admin gives an account a reviewer (Accounts → Edit →
  Reviewer). That person's submissions go to the reviewer first, who passes them to the approver or
  sends them back with a comment. Whoever reviews a submission cannot also approve it; an admin can step
  in for a reviewer. The escalation clock starts when a submission reaches the approver.
- Approvals appear in the Design Document's sign-off section and in the activity log.

## Framework content editor
With `contentEditor` on (`server/framework.mjs`, `js/engine/catalog.js`), admins get **Framework
content** in the sidebar to edit the framework's wording and inventories without changing its logic:
- **Personas**: name, archetype, summary, definition, quote, typical roles; add personas (each starts
  as a copy of an existing one); retire personas (they leave new selections, stay on old initiatives).
- **Proficiency**: the three questions, capability domain names, level descriptions. The three levels,
  three questions per domain and the "first No sets the level" rule are fixed.
- **Learning modes / assessment modes**: add, rename, retire, set level, type, evidence and the default
  set. Every level keeps at least one mode, and one in its default set.
- **Design Document**: its fixed wording (`js/rules/documentText.js`); calculated content is unchanged.

Edits go into one shared draft; publishing (with a note) creates a new version, checked so no rule is
broken. New initiatives start on the latest version (`catalogVersion`); existing ones keep theirs until
an admin moves them (Versions tab). Any earlier version can be restored as a new version. With the
switch off, the built-in framework is used everywhere.

## Sign-in, accounts and the admin panel
With a database connected, everyone signs in (`server/auth.mjs`). First start creates:
- **AD-001** `admin`: the admin (Team lead). Its first password is `ADMIN_INITIAL_PASSWORD` and must be
  changed at first sign-in.
- **TM-001..TM-003** `member1..3`: team members, "not set up" until the admin issues each a one-time
  temporary password in the admin panel.

**Vendor** accounts (IDs `VN-001`, `VN-002`, …) are created by the admin with the Vendor role. A vendor
uses the whole tool (the same per-account limits as a team member) but only ever sees the initiatives
they created, under Ongoing and Completed. Each vendor needs a senior reviewer, chosen in the account
form. Vendor initiatives go through every gate, and every gate goes to the senior reviewer first:
- **Define** and **Learning and assessment**: the senior reviewer's OK approves the gate and opens the
  next phase (or they send it back with a comment).
- **Design Document** (the hand-off gate): on the hand-off screen the vendor sees or creates the Design
  Document (no "send to vendor" step) and submits it. The senior reviewer reviews it, then the team lead
  (admin) gives the final approval, after which the final document can be downloaded.

Vendors cannot review, approve or open the admin panel.

Team members can use the whole tool unless the admin restricts them. Per account the admin sets: role,
active or disabled, access end date, create / edit / delete and restore / Rafeeq, a daily Rafeeq limit
(empty for none), and whether they see all initiatives or only their own. The server enforces all of it.

Security: scrypt password hashes (N=2^14, r=8, p=5); 256-bit session tokens stored as SHA-256 hashes in
HttpOnly, SameSite=Lax (and Secure over HTTPS) cookies; 4-hour idle and 12-hour absolute session limits;
5 wrong passwords lock an account for 15 minutes; 20 sign-in attempts per IP per 10 minutes
(`LOGIN_LIMIT`); writes need the `X-CDP-Request` header and a same-site origin; a content security
policy and other security headers on every response; an audit log of sign-ins and admin actions.

Tests for sign-in and permissions: `TEST_DATABASE_URL=postgres://... npm test` (disposable database).
