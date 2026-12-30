# Settlement Reconciliation

Reconciles Paystack, Flutterwave and VFD settlement files against an internal ledger, with a NestJS API and workers (`apps/api`) and a React dashboard (`apps/web`).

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

## Tests

The e2e suites run against the docker services. The dashboard suite also needs the API and a worker running, and Chromium (`npx playwright install --with-deps chromium` in `apps/web`).

```bash
npm test
npm run test:e2e -w apps/api
npm run test:e2e -w apps/web
```
