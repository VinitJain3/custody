# Custody

> Every key has a borrower, a purpose, an access limit, and a lifecycle. No complete record, no key.

A database-backed prototype for credential accountability at the fictional company Kestrel. All integrations are **simulated** and no real secrets are ever created, stored or shown.

## Run it

Needs Node.js 20.11 or later. PostgreSQL comes from npm, so nothing else has to be installed.

```bash
npm install
cp .env.example .env      # if you don't already have one
npm run db                # terminal 1: PostgreSQL on port 5433, keep it running
npm run setup             # terminal 2: client, migrations, seed
npm run dev               # http://localhost:3000
```

Prefer Docker? Use `docker compose up -d` instead of `npm run db`.

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | PostgreSQL connection |
| `DEMO_PASSWORD` | Password of every seeded account |
| `DEMO_MODE` | `true` shows the account selector, demo clock, failure switch and reset |
| `COOKIE_SECURE` | Set to `true` when served over HTTPS |

Set `DEMO_MODE=false` before putting this anywhere other people can reach. In demo mode anyone can sign in as any seeded user, including Security.

## Accounts

The sign-in page has a one-click selector. Emails are `first.last@kestrel.demo`, for example `tool.admin@kestrel.demo`. New sign-ups are always requesters.

To use two people at once, open a second browser or a private window. Screens refresh every few seconds.

## The four demo journeys

Reset the demo first.

1. **R-1, automatic approval.** As Meera, open R-1. It was approved by `DW-READ-USAGE` and issued. Samir sees it under the team's requests.
2. **R-2, narrower approval.** As Tool Admin, open R-2 and choose "Approve narrower access". Omar gets a 7-day loan for settings on six projects. Katrin sees the outcome.
3. **R-3, no new key.** As Chloe, open R-3. It was settled with the Sales Dashboard. Nadia was asked to share it and Elena was told.
4. **R-4, emergency.** As Tool Admin, open R-4 (or press "+10 min" and use Backup Admin), confirm the safety check and approve. Press "+1 day": the key expires into review, which Security completes.

To see failure and retry, tick "Fail next issuance" before an approval.

## Asking for a key

Pick what you need (suggestions come from your own request and your team's existing keys in the workbook), then say in one sentence what it is for. Only requests that are not low risk also say what stops if the key is turned off. Everything else is filled in and can be changed under "Change details". Approving as requested needs no written reason; narrowing, sending back and declining do. This is simpler than the original build prompt and the six questions in the brief.

## The four requests

The workbook's four requests have already been sent when the demo starts. R-1 is issued, R-2 and R-4 wait for a decision, and R-3 was settled with the existing dashboard. Each person sees their own requests, a manager also sees the team's, and anyone can still create new ones. R-4 uses a made-up incident ID, `DEMO-INC-001`, because the workbook has none.

## The brief's rules and where they are

| Rule | Where |
|---|---|
| Ignored review: manager at day 3, department head at day 7, decision by day 14 | Use +1 day / +30 days, then "Reviews waiting" |
| Important keys are never cut off silently | Critical keys don't auto-expire; long loans outlast the 14-day follow-up |
| Borrower leaves: new borrower within 14 days | Security, Checks & rules, "Someone is leaving" |
| Unused 6 months: check, pause 14 days, turn off | Open K-12 as Tool Admin |
| Reduced access, then confirm the next run | Open K-04 as Tool Admin |
| Monthly key list check | Checks & rules |
| Business owner approves customer or financial data | Approval step on the request |
| R-3: owner shares the dashboard | Sign in as Nadia |
| Success numbers | Home screen of Security or Tool Admin |

Demo assumptions the workbook doesn't cover: Finance Systems owns billing and finance data, Marketing owns CRM data, other customer data falls to Security, and "Department Head" is a demo account. Reminders and escalations run while the app is in use; messages stay inside the app.

## The single-page prototype

`prototype/index.html` is the clickable prototype: the four requests, for the requester and the person deciding. It needs no database or sign-in and saves in the visitor's browser. `vercel.json` makes Vercel serve it. To host the full app below instead, delete `vercel.json`.

## Put it online (Vercel)

1. Import this repository at vercel.com/new.
2. In the project's Storage tab, add a Postgres database (Neon). This sets `DATABASE_URL`.
3. Add `DEMO_MODE` = `true` and `DEMO_PASSWORD` = any demo-only password.
4. Deploy again. The first build creates the tables and loads the demo data.

The hosted demo is open to anyone: visitors sign in with one click and can change or reset the data. It resets itself when someone arrives more than two hours after the last reset.

## How it works

```
src/server/policy.ts     risk and routing rules (pure, no AI)
src/server/matching.ts   existing-connection detection
src/server/workflow.ts   request state machine; the only way state changes
src/server/requests.ts   drafts, validation, submit, decisions
src/server/tick.ts       issuance jobs, escalation, expiry, reminders
src/server/lifecycle.ts  renew, narrow, reassign, suspend, replace, recall, turn off
src/server/provider.ts   credential provider adapter (simulator)
src/server/views.ts      read models with visibility rules
src/app/api              one JSON API with server-side authorization
```

- Every transition checks the current state, the user and the conditions inside a database transaction, then writes an audit event and notifications.
- `AuditEvent` rejects updates and deletes through a database trigger. Demo reset truncates the tables and records that it did.
- Time runs on a demo clock starting 22 December 2026, 14:10 UTC.
- Time-driven work runs when the API is called, which open screens do every few seconds. A real deployment needs a scheduled worker.

## Data

`data/kestrel-mock-data.xlsx` is the source workbook. `python3 scripts/extract-workbook.py` regenerates `data/kestrel.json`. Key and request IDs and values are kept, and missing facts stay "Unknown".

Added for the demo, because the workbook does not hold them (see `src/server/catalogue.ts`):

- A **Backup Admin** account, needed for escalation.
- Each key's resource, data type and reach, read from its "What it can do" text. These drive its risk level.
- Details that complete the four request drafts, such as the recall plan. Edit them in the form.
- Teams with no manager in the workbook have none. Where a manager's approval is needed, Security decides.

## Tests

```bash
npm run test:policy
npm run test:e2e     # needs the app running; resets the demo data
```

## Not production ready

No rate limiting on sign-in, no single sign-on, no email or Slack delivery, no real vault or tool integration, no background worker, and no automatic handling of unused keys or departing employees.
