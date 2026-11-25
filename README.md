# Tempo: an email scheduler that doesn't lose or double-send mail

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Express](https://img.shields.io/badge/Express-000000?logo=express&logoColor=white)
![BullMQ](https://img.shields.io/badge/BullMQ-Redis-DC382D?logo=redis&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Elasticsearch](https://img.shields.io/badge/Elasticsearch-005571?logo=elasticsearch&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?logo=tailwindcss&logoColor=white)

> **[Watch the 5-minute demo video](https://drive.google.com/file/d/1XLBgooJtRH8mVByhwBrw8TjD9F0OEOBz/view?usp=sharing)**: scheduling, the dashboard, a server restart with nothing lost, and rate limiting under load.

I built this for the ReachInbox full-stack assignment. You write one message, paste or upload a list of addresses, pick a start time, and Tempo sends one email per recipient, spaced out, under an hourly cap, from a pool of senders. If the server dies in the middle, the emails that were waiting are still sent at the right time, and none of them is sent twice.

![Compose page](docs/screenshots/compose.png)

## Demo video

[Watch it on Google Drive](https://drive.google.com/file/d/1XLBgooJtRH8mVByhwBrw8TjD9F0OEOBz/view?usp=sharing). In under five minutes it shows:

1. **Real Google login** and the dashboard header (name, email, avatar, logout).
2. **Creating a scheduled campaign** from an uploaded CSV, then the **Scheduled** and **Sent** tabs, search and the email detail view.
3. **The restart scenario:** six emails scheduled ahead, the api and worker killed, started again, and every email still sent once at the right time.
4. **Rate limiting and delay under load:** a sender capped at 10 an hour with 40 recipients, the minimum 2 second gap between sends, the overflow pushed into the next hour (not dropped), and the live Slack alert.
5. **1000 emails scheduled at once**, visible in the dashboard and in Bull Board.

The stack is what the brief asked for: **TypeScript, Express, BullMQ on Redis, Postgres, Ethereal SMTP** on the backend and **React + Tailwind** on the front. I added Elasticsearch search, a live Bull Board, Slack alerts and Google login on top, because the brief lists them too.

**Contents:** [Demo video](#demo-video) · [Live demo](#live-demo) · [Run it](#run-it) · [Env variables](#environment-variables) · [Ethereal](#setting-up-ethereal-email) · [Google and Slack](#google-and-slack-real-oauth) · [How it works](#how-it-works) · [Features](#what-i-built-mapped-to-the-brief) · [Trade-offs](#assumptions-shortcuts-and-trade-offs)

---

## Live demo

**https://debug-rumbling-tribune.ngrok-free.dev**

This instance runs on my own machine and is exposed through an ngrok tunnel, because I could not get a free host that can run an always-on worker, Redis with persistence and Elasticsearch together. It is up while my laptop is on. If it is down, the [demo video](#demo-video) shows the same flows.

- ngrok shows a one-time "You are about to visit" page the first time. Click **Visit Site**.
- Sign in with Google. The Google app may still be in testing mode: if you see "Access blocked", tell me your Google address and I will add you as a test user.
- Scheduling sends real SMTP to Ethereal, so nothing is delivered to a real inbox. Slack alerts go to my Slack workspace.

## Run it

You need a recent **Node** (I developed on v26; I haven't tried older versions), **pnpm**, and **Docker** for Postgres, Redis and Elasticsearch.

```bash
pnpm install
cp .env.example .env          # then fill in the four blanks, see the next section
pnpm infra:up                 # postgres, redis (AOF on), elasticsearch
pnpm db:migrate               # create the tables
pnpm seed:senders 4           # create 4 Ethereal sender accounts (needs internet)
pnpm dev                      # api :4000, worker, web :5173
```

Open **http://localhost:5173** and sign in with Google.

| What | Where |
|---|---|
| Dashboard | http://localhost:5173 |
| API | http://localhost:4000 (`/healthz`, `/readyz`) |
| Live queue dashboard (Bull Board) | http://localhost:4000/admin/queues (sign in to the app first, it is behind the same session) |

`pnpm dev` runs three processes: the **api**, the **worker** and the **web** app. To run them on their own, which is also how you do the restart demo:

```bash
pnpm --filter @reachinbox/api start
pnpm --filter @reachinbox/worker start     # start as many of these as you like
pnpm --filter @reachinbox/web dev
```

### Hosting it yourself through ngrok

This is how the live demo above runs. It serves the **built** web app (not the Vite dev server) and proxies `/api` to the api, so everything is one origin.

1. In `.env` set `NODE_ENV=production`, and set `WEB_ORIGIN`, `API_PUBLIC_URL` to your https ngrok URL and `WEB_ALLOWED_HOSTS` to its host name (for example `your-name.ngrok-free.dev`).
2. Register `<your url>/api/auth/google/callback` in Google Cloud (and `<your url>/api/integrations/slack/callback` in Slack).
3. Start everything: `pnpm hosted` (builds the web app, then runs the api, the worker and the web server on port 5173).
4. In another terminal: `ngrok http 5173 --url https://your-name.ngrok-free.dev`.


Other commands: `pnpm typecheck`, `pnpm lint`, `pnpm infra:down`, `pnpm es:backfill [--recreate]` (rebuild the search index from Postgres).

## Environment variables

Everything is read through one zod schema at boot. A bad or missing value stops the process with a readable message instead of failing later.

The four you must fill in:

| Variable | How to get it |
|---|---|
| `SESSION_SECRET` | `openssl rand -hex 32` |
| `ENCRYPTION_KEY` | `openssl rand -base64 32` (32 bytes, encrypts SMTP passwords and Slack webhooks) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google Cloud Console, see below |

The ones that control sending (all have defaults):

| Variable | Default | Meaning |
|---|---|---|
| `WORKER_CONCURRENCY` | `5` | Jobs one worker process runs in parallel |
| `MIN_SEND_INTERVAL_MS` | `2000` | **Minimum delay between two sends from the same sender (2 seconds)** |
| `MAX_EMAILS_PER_HOUR_PER_SENDER` | `200` | Hourly cap per sender, per UTC hour |
| `SEND_MAX_ATTEMPTS` | `3` | Tries for a temporary SMTP error |
| `SEND_RETRY_BACKOFF_MS` | `5000` | Base of the exponential backoff between tries |
| `SENDING_STUCK_TIMEOUT_MS` | `300000` | When a row stuck in `sending` is declared uncertain |
| `MAX_RECIPIENTS_PER_CAMPAIGN` | `5000` | Upload and API limit |

`.env.example` lists the rest (Elasticsearch index settings, Slack timeout, session lifetimes).

## Setting up Ethereal Email

[Ethereal](https://ethereal.email) is a fake SMTP service: it accepts mail and shows it in a web inbox, but never delivers it. You don't need to sign up. `pnpm seed:senders 4` calls `nodemailer.createTestAccount()` four times and stores the accounts in the `senders` table, with the SMTP passwords encrypted using `ENCRYPTION_KEY`. Those four accounts are the "multiple senders" you pick from in the Compose form. Run the command again with a bigger number to add more.

To see a sent email, find the `previewUrl` in the worker's log line (`sent`). It opens the message on ethereal.email. The seed script also prints each account's login once, if you want to use the Ethereal inbox directly.

## Google and Slack (real OAuth)

Login is **real Google OAuth** (OpenID Connect with PKCE, state and nonce). There is no email and password form.

**Google.** In Google Cloud Console create an OAuth client of type *Web application* and add the redirect URI `http://localhost:4000/api/auth/google/callback`. Google accepts plain `http` on localhost, so you don't need a tunnel for login. Put the client id and secret in `.env`. While the consent screen is in testing mode, add your Google account as a test user.

**Slack.** Slack requires an HTTPS redirect URL, so this part needs a tunnel (I used ngrok).

1. Create a Slack app (from scratch) at api.slack.com/apps.
2. **Features > Incoming Webhooks:** switch it on.
3. **Features > App Home:** edit the *App Display Name* so the app has a bot user. Slack refuses to install an app that asks for bot scopes and has no bot user.
4. Copy the client id and secret into `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET`.
5. Start a tunnel to the **web** port, so the session cookie stays on one host: `ngrok http 5173 --url https://YOUR-NAME.ngrok-free.dev`.
6. In `.env` set `API_PUBLIC_URL` and `WEB_ORIGIN` to that https URL, and start the web app with `WEB_ALLOWED_HOSTS=YOUR-NAME.ngrok-free.dev` (Vite blocks unknown hosts otherwise).
7. Register `https://YOUR-NAME.ngrok-free.dev/api/integrations/slack/callback` in Slack and `https://YOUR-NAME.ngrok-free.dev/api/auth/google/callback` in Google.
8. Open the tunnel URL, sign in, click **Connect Slack**, and pick a channel.

If Slack isn't connected, nothing breaks: the alert is skipped. If you connect later, alerts start working with no restart, because the worker looks the connection up at the moment a limit is hit.

---

## How it works

### The big picture

```mermaid
flowchart LR
  B["Browser<br/>React SPA"] -->|"/api, session cookie"| A["Express API"]
  A -->|"campaign + emails<br/>one transaction"| PG[("Postgres<br/>source of truth")]
  A -->|"delayed jobs<br/>jobId = email id"| R[("Redis<br/>BullMQ, AOF on")]
  R --> W["Worker processes<br/>BullMQ, N of them"]
  W -->|"claim, outcome"| PG
  W -->|"SMTP"| E["Ethereal<br/>several senders"]
  W -->|"cap hit alert"| S["Slack webhook"]
  W -->|"es-index jobs"| ES[("Elasticsearch")]
  A -->|"search"| ES
  A --- BB["Bull Board<br/>/admin/queues"]
```

Postgres holds the truth: every email, its status and its scheduled time. Redis only holds *when* each job should wake up. If Redis ever loses something, the worker rebuilds it from Postgres (see [persistence](#what-happens-when-the-server-restarts)). The api and the worker are separate processes, so you can start more workers without touching anything else.

### Scheduling: no cron anywhere

```mermaid
sequenceDiagram
  actor U as User
  participant A as API
  participant P as Postgres
  participant R as Redis (BullMQ)
  participant W as Worker
  U->>A: POST /api/campaigns (subject, body, recipients, start, delay, hourly limit)
  A->>P: one transaction: insert campaign + one row per recipient
  Note over A,P: scheduled_at = start + i x delay
  A->>R: addBulk, jobId = email id, delay = scheduled_at - now
  A-->>U: 201 (counts and first/last send time)
  R-->>W: job wakes up at its time
  W->>P: claim the row, send, record the outcome
```

Each recipient becomes one row and one **BullMQ delayed job**. The job id is the email's id, so adding the same email twice is ignored by BullMQ. If the API crashes after the database commit but before the jobs are added, the rows simply stay `scheduled` and the worker picks them up on its next reconciliation. There is no `setInterval`, no `node-cron`, no `agenda` and no crontab in the backend. The only timer in the whole repo is a one-second display clock in the web app for labels like "in 9m".

### What a worker does with one job

```mermaid
flowchart TD
  S([Job wakes up]) --> L[Load the email, campaign and sender]
  L --> ST{Status}
  ST -->|"sent, failed or gone"| N1([Nothing to do])
  ST -->|"sending, too old"| U1([Mark failed: uncertain_delivery])
  ST -->|"scheduled or rate_limited"| RV["Reserve a slot in Redis<br/>one atomic Lua script"]
  RV --> LATER{"Slot later than now?"}
  LATER -->|yes| PK["Update scheduled_at, status = rate_limited if the hour is full<br/>Slack alert if the cap was hit<br/>delay the job to the slot"]
  PK --> S
  LATER -->|no| CL["Claim: UPDATE ... WHERE status in scheduled, rate_limited<br/>RETURNING"]
  CL -->|"no row came back"| N2([Someone else has it, stop])
  CL -->|"got the row"| SM[Send through the sender's SMTP]
  SM -->|accepted| OK([sent + message id])
  SM -->|"permanent error, 5xx"| F1([failed + reason])
  SM -->|"temporary error, 4xx"| RT([back to scheduled, BullMQ retries with backoff])
  SM -->|"connection died, unknown"| F2([failed: uncertain_delivery, never resent])
```

The part that makes duplicates impossible is the **claim**. It is a single `UPDATE ... WHERE status IN ('scheduled','rate_limited') RETURNING`, so if two workers race on the same email, only one gets a row back. SMTP is never called without a successful claim.

The statuses an email moves through:

```mermaid
stateDiagram-v2
  [*] --> scheduled
  scheduled --> rate_limited: sender hour is full
  rate_limited --> scheduled: next hour window
  scheduled --> sending: claimed by a worker
  rate_limited --> sending: claimed by a worker
  sending --> sent: SMTP accepted
  sending --> failed: permanent error or uncertain delivery
  sending --> scheduled: temporary error, retry
  sent --> [*]
  failed --> [*]
```

### Rate limiting and concurrency

There are three separate controls, and they are easy to mix up:

| Control | What it does | Where |
|---|---|---|
| **Worker concurrency** | How many jobs one process runs at once. `WORKER_CONCURRENCY=5` by default. Start more processes to scale. | BullMQ worker option |
| **Minimum delay between sends** | Two emails from the same sender are at least `MIN_SEND_INTERVAL_MS` apart (**2 s by default**). | Redis key `slot:sender:{id}` |
| **Hourly limit** | At most N emails per sender per UTC hour. The cap used is `min(MAX_EMAILS_PER_HOUR_PER_SENDER, the campaign's hourly limit)`. | Redis key `rl:sender:{id}:{hour}` |

All of it happens in **one Lua script** that Redis runs atomically, so two workers on two machines can't both take the same slot or push the count over the cap:

```
slot = max(next free time for this sender, now)
loop:
    hour = hour that contains slot
    count = INCR  rl:sender:{id}:{hour}
    if count <= cap: stop
    DECR it, and move slot to the start of the next hour   # hour is full
next free time = slot + MIN_SEND_INTERVAL
```

Each email gets exactly one reserved send time. If that time is in a later hour than now, the job is **not dropped and not failed**. It is parked (status `rate_limited`, `scheduled_at` updated so the UI shows the real time) and delayed to that moment. Because the slot only moves forward, emails keep their order.

A small example, cap of 3 per hour and 8 emails starting at 10:40:

```mermaid
gantt
  dateFormat HH:mm
  axisFormat %H:%M
  section Sender hour windows
  Hour 10 - 3 emails go out :a1, 10:40, 20m
  Hour 11 - 3 emails go out :a2, 11:00, 60m
  Hour 12 - last 2 emails :a3, 12:00, 60m
```

**1000+ emails at the same moment.** All their jobs become ready together. Concurrency limits how many run in parallel. The slot key lines each sender up at one email per 2 seconds. Whatever doesn't fit in this hour rolls into the following hours, in order. Jobs are inserted in chunks of 500, so memory stays bounded. I ran this with 1000 emails and two worker processes: each was sent exactly once, none exceeded the cap, and the sends respected the minimum gap.

**Slack alert.** The first time a sender's cap is hit in an hour, the worker posts one message to the Slack channel the user connected. It is deduplicated per user, sender and hour with a Redis `SET NX`, it has a 3 second timeout, and it can never change the fate of an email.

### What happens when the server restarts

| Thing | Why it survives |
|---|---|
| Delayed jobs | Redis runs with `appendonly yes` (`everysec`) and `noeviction`, so jobs are written to disk and never evicted. |
| Emails and their status | They live in Postgres. |
| A job that was running when the worker died | BullMQ hands it to another worker after its lock expires. The processor sees `sending`, never resends it, and after `SENDING_STUCK_TIMEOUT_MS` marks it `failed` with `uncertain_delivery`. |
| Jobs Redis lost anyway (a flush, or the last second before a crash) | **Reconciliation**: the worker reads every `scheduled` and `rate_limited` row from Postgres and re-adds its job under the same job id. It runs once when a worker boots and again each time the worker's Redis connection comes back. It is event driven, not a timer. |
| A Postgres or Redis hiccup right before a send | The job is delayed and retried. It does not use up the SMTP retry attempts, so an email that was never tried is not marked failed. |

Shutdown is graceful: on SIGTERM the worker finishes the jobs in flight before exiting.

I checked the restart behaviour on the real stack: I scheduled emails a minute ahead, killed the worker with a hard kill, let the due time pass, started the worker again, and every email was sent once. The result is in the table at the end of this section.

### Search

Every state change except the short-lived `sending` queues a job on a separate `es-index` queue, and a second worker in the same process writes it to Elasticsearch. That means an Elasticsearch outage can never block sending, and indexing retries for free. Documents carry a version taken from the row's `updated_at`, so an old job can never overwrite a newer state. Search is always filtered by the signed-in user. If Elasticsearch is down the search box says so (HTTP 503) and nothing else is affected.

### Security notes

Every query on user data is scoped by `user_id`. Sessions are server-side in Redis (httpOnly, SameSite=Lax cookie, the id is stored as an HMAC). SMTP passwords and Slack webhook URLs are encrypted with AES-256-GCM. Email bodies are sanitised on the way in and shown in a sandboxed iframe. Webhook URLs must be on `hooks.slack.com`. Secrets and webhook URLs never go into logs.

---

## What I built, mapped to the brief

### Backend

| Requirement | How it is done |
|---|---|
| TypeScript + Express API to schedule | `POST /api/campaigns`, validated with zod, supports an `Idempotency-Key` header |
| Relational DB | Postgres 16 with Drizzle ORM and plain SQL migrations |
| BullMQ delayed jobs, no cron | One delayed job per email, `jobId = email id` |
| Multiple Ethereal senders | `pnpm seed:senders N`, credentials stored encrypted, chosen per campaign |
| Searchable via Elasticsearch | `es-index` queue, `GET /api/emails/search`, `pnpm es:backfill` |
| Live BullMQ dashboard | Bull Board at `/admin/queues`, read-only, behind login |
| Survives restarts | Redis AOF, Postgres as source of truth, reconciliation, graceful shutdown |
| No duplicate sends | Unique job id, atomic DB claim, at-most-once on uncertain outcomes |
| Configurable concurrency | `WORKER_CONCURRENCY`, safe because of the claim and the Lua reservation |
| Minimum delay between sends | `MIN_SEND_INTERVAL_MS`, 2 s by default, per sender |
| Hourly rate limit | `MAX_EMAILS_PER_HOUR_PER_SENDER` plus the campaign's own hourly limit, Redis counters, safe across instances |
| Over the limit: reschedule, don't drop | Pushed into the next hour window, order kept |
| Slack on rate limit | Real Slack OAuth, per user, live message when a cap is hit, no crash if not connected |
| 1000+ emails at once | Chunked inserts, bounded concurrency, overflow rolls to later hours |

### Frontend

| Requirement | How it is done |
|---|---|
| Real Google login, then dashboard | OIDC with PKCE, state and nonce. Header shows name, email and avatar, plus **Log out** |
| Scheduled and Sent tabs | Sidebar with live counts, a **Compose** button |
| Compose | From (sender), To with **Upload list** (CSV or text, shows how many addresses were found), Subject, rich-text Body, Delay between emails, Hourly limit, Start time (Now, In 1 hour, Tomorrow, or pick a time) |
| Send runway | A live preview of the first and last send and how many go out each hour, so the effect of the limits is visible before you press the button |
| Scheduled table | Email, subject, scheduled time, status. Loading skeletons, empty state, error state |
| Sent table | Email, subject, sent time, status `sent` or `failed`. Same states |
| Search and detail | Search bar backed by Elasticsearch, email detail view with the message body |
| Code quality | Typed API responses and props (shared zod schemas), reusable components in `components/ui`, toasts for errors |

| Scheduled and Sent | Search | Email detail |
|---|---|---|
| ![Sent](docs/screenshots/sent.png) | ![Search](docs/screenshots/search.png) | ![Detail](docs/screenshots/detail.png) |

### Restart and rate-limit demo (real stack, real Ethereal)

| Scenario | What I did | Result |
|---|---|---|
| Normal send | 4 recipients (2 typed, 2 from an uploaded CSV, 1 duplicate removed) from sender 1 | 4 of 4 `sent`, each with a message id and an Ethereal preview link |
| Hourly limit | Campaign with limit 2 and 4 recipients from sender 2 | 2 `sent`, 2 `rate_limited` with the next hour as their time, one Slack message |
| Restart | 3 emails due in about 75 s, worker force-killed before they were due, restarted after the due time had passed | Still `scheduled` while the worker was down, then all 3 `sent` with one attempt each. Across all my test campaigns, 9 emails had 9 distinct message ids |

---

## Assumptions, shortcuts and trade-offs

I'd rather list these than have you find them.

**Delivery guarantee: at most once.** If a worker dies after the SMTP server accepted a message but before the database was updated, the row is marked `failed` with `uncertain_delivery` and is never resent. The brief forbids duplicates, so I chose a possibly "unknown" email over a possible second copy. The same applies if the connection drops at an unknown point of a send. Nodemailer's connection pool is switched off for this reason: a pool can silently re-send a message when a connection closes.

**Fixed UTC hour windows**, not a sliding window. Across an hour boundary a sender can send up to twice the cap in a short span.

**One shared pool of senders.** Every user sends through the same Ethereal accounts, and the "next free slot" of a sender is shared. A campaign with a very low hourly limit and many recipients therefore pushes that sender's slot forward and delays other users' mail too. Fine for one tenant, something to redesign for many.

**Single Redis only.** The Lua script builds a key name inside the script, which Redis Cluster forbids.

**Reconciliation runs at worker boot and on Redis reconnect.** If Redis is flushed without any restart or reconnect, pending emails are only recovered at the next worker boot.

**Elasticsearch is eventually consistent.** Expect a lag of a few seconds. If it is down longer than about 17 minutes a document can be stale until the next state change or `pnpm es:backfill`.

**Ethereal never delivers real mail.** Messages are only viewable through their preview links.

**Prototype-level hardening.**
- Open signup: any Google account can sign in, with no per-user quota or request rate limit.
- Any signed-in user can open Bull Board and see queue activity of every user. Job payloads hold only ids, but failure reasons can contain an address.
- `docker-compose.yml` publishes Postgres, Redis and Elasticsearch on all interfaces, with a default password, no password and no security respectively. It is meant for a laptop. Bind them to `127.0.0.1` or put them on a private network before using it anywhere else.
- The HTML body only; there is no plain-text part and there are no attachments.

**Tests.** During development I ran 173 Vitest tests and 14 Playwright browser tests against real Postgres, Redis and Elasticsearch, including a kill-the-worker test and a 1000-email load test. I left them out of this repository on purpose, so it only contains what runs the product.

**Hosting.** There is no cloud deployment. The live demo runs from my machine through an ngrok tunnel (see [Live demo](#live-demo)), so it is only up while my laptop is on.

## Project layout

```
apps/
  api/      Express: auth, REST API, Bull Board, Slack OAuth
  worker/   BullMQ workers (email-send, es-index), boot and reconnect reconciliation
  web/      React + Vite + Tailwind dashboard
packages/
  core/     db schema + migrations, redis, queues, mailer, rate-limit Lua, search, crypto, config, logger
  shared/   zod schemas and types used by both the api and the web app
docker-compose.yml   postgres, redis (AOF), elasticsearch
```
