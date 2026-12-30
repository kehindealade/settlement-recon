# Settlement Reconciliation

[![ci](https://github.com/kehindealade/settlement-recon/actions/workflows/ci.yml/badge.svg)](https://github.com/kehindealade/settlement-recon/actions/workflows/ci.yml)

Payment providers send a settlement file listing what they collected for you. This checks every line of it against your own ledger and shows where the money doesn't agree: wrong amounts, payments one side has never heard of, and lines reported twice.

It reads Paystack, Flutterwave and VFD files, with a NestJS API and workers (`apps/api`) and a React dashboard (`apps/web`).

![A finished run with its amount mismatches](docs/run.png)

Live: [dashboard](https://settlement-recon-web.onrender.com) and [API docs](https://settlement-recon-api.onrender.com/api). Both need an API key to do anything, so run it locally to try it.

## How It Works

```mermaid
flowchart LR
  web[Dashboard] --> api[API]
  api -->|file| s3[(Storage)]
  api -->|file.parse| mq[[RabbitMQ]]
  mq --> parser[Parser worker]
  s3 --> parser
  parser -->|rows.match, 1000 rows each| mq
  mq --> matcher[Matcher workers]
  matcher --> pg[(Postgres)]
  api --> pg
  matcher -.->|progress| redis[(Redis)]
```

1. The API stores the file, creates a run and queues it.
2. The parser streams the file and queues it in batches. Rows it can't read become breaks.
3. Matchers compare each batch with the ledger and save its lines, breaks and counts in one transaction.
4. After the last batch, ledger entries from the same days that no line matched are reported as missing at the provider.

## Features

* **Multi-Provider:** One adapter per provider format (kobo integers, naira with commas, Lagos time, date-only).
* **Breaks:** Amount mismatches, missing in ledger, missing at provider, duplicates and invalid rows, each resolvable with a note.
* **Money:** Stored as `numeric(14,2)`, compared in integer kobo with `BigInt`. No floats.
* **Workers:** Streaming CSV parser and matcher workers over RabbitMQ, run as many as you like.
* **Data Integrity:** Same file uploaded twice returns the first run, or runs it again if it failed. Redelivered batches are skipped, duplicate lines are caught by a unique index.
* **Failures:** Retry queue with a 5s delay, dead-letter queue after 5 attempts, and the run is marked `FAILED` with the reason. A failed run leaves no lines behind, and a worker exits if RabbitMQ closes its connection so the host restarts it.
* **Dashboard:** Live run progress, break filters by type and state, inline resolution, drag and drop uploads.
* **Sample Data:** Testers generate realistic provider files in the browser with chosen problems planted, preview and download them, send them through the API and see expected against actual counts.

## Requirements & Setup

* Node.js (22+)
* Docker (Postgres, RabbitMQ, Redis and MinIO)

```bash
# 1. Install dependencies for both apps
npm install

# 2. Set up environment variables, then set API_KEY in apps/api/.env
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env

# 3. Start the database, queue, cache and storage
docker compose up -d

# 4. Build the API, then start it (it creates the schema) and one or more workers, each in its own terminal
npm run build -w apps/api
npm run start:api
npm run start:worker

# 5. Start the dashboard
npm run dev:web
```

Dashboard: [http://localhost:5173](http://localhost:5173) (connect with the `API_KEY` from `apps/api/.env`)

API docs: [http://localhost:3000/api](http://localhost:3000/api)

Postgres and Redis are published on 5433 and 6380 so they don't clash with other local projects.

## Why It's Built This Way

* **Postgres decides, not Redis or the queue.** RabbitMQ can deliver a batch twice, so each batch id is saved in the same transaction as its results and a repeat does nothing. Redis only feeds the progress bar.
* **Batches instead of row by row.** One query fetches the ledger entries for 1,000 rows and one insert saves them.
* **Duplicates are caught by a unique index** on provider and reference, so two workers can't both accept the same line.
* **A failed run is wiped.** Lines left behind would make the corrected file look like duplicates.
* **Days are Lagos days**, because that's how the providers cut their files.

## Limits

* One shared API key. There are no user accounts, so a resolved break doesn't record who resolved it.
* Importing a ledger reference that already exists skips it, even if the amount changed. It only shows in the skipped count.
* A malformed CSV (a row with the wrong number of columns) fails the whole file.
* The schema is created by TypeORM's sync. Use migrations before keeping real data in it.
* The connection to a hosted Postgres is encrypted, but the server's certificate isn't verified.
* Files are limited to 20 MB, and only NGN has been tested.

## Deploy (free)

`render.yaml` sets up the dashboard as a Render static site, the API as a free web service and a free Key Value (Redis). Postgres and file storage come from Supabase, RabbitMQ from CloudAMQP's free plan.

1. Supabase: create a project, copy the **Session pooler** connection string, create a private `settlements` storage bucket, enable S3 access and create an access key.
2. CloudAMQP: create a free Little Lemur instance and copy its AMQP URL.
3. Render: New → Blueprint, pick this repo, then fill in `DATABASE_URL`, `RABBITMQ_URL` and the `S3_*` values when asked.
4. Copy the generated `API_KEY` from the API service's Environment tab to connect from the dashboard.

On the free web service the worker runs inside the API (`RUN_WORKER=true`), and `KEEP_ALIVE=true` pings the public `/health` every 10 minutes so it doesn't sleep.

## Sample Data

```bash
npm run generate -w apps/api -- --rows 2000 --day 2026-12-01
```

Writes `apps/api/data/ledger.csv` and one file per provider with planted breaks. Import the ledger on the Ledger page, then upload the provider files.

The Sample data page does the same in the browser:

![The sample data page](docs/samples.png)

## Load Test

```bash
npm run generate -w apps/api -- --rows 10000
npm run load-test -w apps/api
```

Imports and uploads the generated files, then checks every count against `apps/api/data/expected.json`.

Results on a 4-core WSL2 laptop, with Postgres, RabbitMQ, Redis and MinIO in Docker on the same machine. Every run matched `expected.json` with no retries.

| Rows | Workers | Time | Throughput |
| --- | --- | --- | --- |
| 30,110 | 1 | 9.8s | 3,073 rows/s |
| 30,110 | 2 | 13.1s | 2,301 rows/s |
| 30,110 | 4 | 11.3s | 2,666 rows/s |
| 150,721 | 2 | 27.6s | 5,471 rows/s |

Importing the 150,000-entry ledger took 13.8s. Extra workers don't help on this machine because the CPU is already saturated (load average ~13 on 4 cores); spread them over more cores or machines to scale.

The table was measured in November 2026. After the reliability fixes in December, 30,110 rows with the worker running inside the API took 5.0s (6,038 rows/s).

## Tests

`apps/api/test/security.e2e-spec.ts` attacks the ways money differences could get lost: crashes, queue and database outages, redelivered batches, ten uploads of one file at once, and rows the database can't store.

The e2e suites write to whatever `apps/api/.env` points at, so never run them against a real database.

The e2e suites run against the docker services. The dashboard suite also needs the API and a worker running, and Chromium (`npx playwright install --with-deps chromium` in `apps/web`).

```bash
npm test
npm run test:e2e -w apps/api
npm run test:e2e -w apps/web
```
