import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { randomInt, randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { WorkerModule } from '../src/worker.module';
import { QueueService } from '../src/common/queue/queue.service';
import { FinalizerService } from '../src/worker/finalizer.service';
import { ApiKeyGuard } from '../src/common/guards/api-key.guard';
import { MatcherWorker } from '../src/worker/matcher.worker';
import { adapters, Provider } from '../src/settlement/providers';

describe('money differences cannot be hidden or lost (e2e)', () => {
  let app: INestApplication;
  let worker: TestingModule;
  let db: DataSource;
  const run = randomUUID().slice(0, 8);
  const base = Date.UTC(2000, 0, 1) + randomInt(30000) * 86400000;
  let days = 0;
  const nextDay = () => new Date(base + 10 * 86400000 * days++).toISOString().slice(0, 10);
  const key = () => process.env.API_KEY ?? '';

  const importLedger = (rows: string[]) => request(app.getHttpServer())
    .post('/ledger/import').set('x-api-key', key())
    .attach('file', Buffer.from(['reference,provider,amount,currency,transaction_date', ...rows].join('\n')), 'ledger.csv');

  const upload = (provider: Provider, rows: string[]) => {
    const header = provider === Provider.PAYSTACK ? 'reference,amount,fee,currency,paid_at' : 'transactionRef,amount,charges,transactionDate';
    return request(app.getHttpServer())
      .post('/settlement-files').set('x-api-key', key()).field('provider', provider)
      .attach('file', Buffer.from([header, ...rows].join('\n')), 'file.csv');
  };

  const finished = async (runId: string, wanted = ['COMPLETED', 'FAILED']) => {
    for (let i = 0; i < 160; i++) {
      const { body } = await request(app.getHttpServer()).get(`/runs/${runId}`).set('x-api-key', key());
      if (wanted.includes(body.status)) return body;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(`Run ${runId} never finished`);
  };

  beforeAll(async () => {
    process.env.BATCH_SIZE = '2';
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
    db = app.get(DataSource);
    process.env.RUN_WORKER = 'true';
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await worker?.close();
    await app?.close();
  });

  it('reports rows the database cannot store as invalid, instead of failing the whole file', async () => {
    const day = nextDay();
    await importLedger([`OK-${run},PAYSTACK,100.00,NGN,${day}T10:00:00Z`]).expect(201);
    const { body } = await upload(Provider.PAYSTACK, [
      `OK-${run},10000,0,NGN,${day}T10:00:00Z`,
      `${'L'.repeat(101)},10000,0,NGN,${day}T10:00:00Z`,
      `CUR-${run},10000,0,NAIRA,${day}T10:00:00Z`,
      `BIG-${run},99999999999999999999,0,NGN,${day}T10:00:00Z`,
      `NUL-${run}\0,10000,0,NGN,${day}T10:00:00Z`,
    ]).expect(201);
    expect(await finished(body.runId)).toMatchObject({ status: 'COMPLETED', totalRows: 5, matchedCount: 1, invalidCount: 4 });
  });

  it('does not call rows duplicates because an earlier upload of them failed', async () => {
    const day = nextDay();
    const rows = [1, 2, 3, 4].map((i) => `HALF-${run}-${i},10000,0,NGN,${day}T10:00:00Z`);
    await importLedger(rows.map((_, i) => `HALF-${run}-${i + 1},PAYSTACK,100.00,NGN,${day}T10:00:00Z`)).expect(201);
    const broken = await upload(Provider.PAYSTACK, [...rows, 'too,few']).expect(201);
    expect((await finished(broken.body.runId)).status).toBe('FAILED');

    const corrected = await upload(Provider.PAYSTACK, rows).expect(201);
    expect(await finished(corrected.body.runId)).toMatchObject({ status: 'COMPLETED', matchedCount: 4, duplicateCount: 0 });
  });

  it('runs a file again when it is uploaded after its run failed', async () => {
    const day = nextDay();
    const rows = [1, 2, 3].map((i) => `AGAIN-${run}-${i},10000,0,NGN,${day}T10:00:00Z`);
    await importLedger(rows.map((_, i) => `AGAIN-${run}-${i + 1},PAYSTACK,100.00,NGN,${day}T10:00:00Z`)).expect(201);
    const first = await upload(Provider.PAYSTACK, rows).expect(201);
    await finished(first.body.runId);
    await db.query(`UPDATE reconciliation_runs SET status = 'FAILED', "failureReason" = 'database down' WHERE id = $1`, [first.body.runId]);

    const again = await upload(Provider.PAYSTACK, rows).expect(201);
    const result = await finished(again.body.runId, ['COMPLETED']);
    expect(result).toMatchObject({ matchedCount: 3, duplicateCount: 0, failureReason: null });
  });

  it('recovers a file whose job never reached the queue', async () => {
    const rows = [`QUEUE-${run},10000,0,NGN,${nextDay()}T10:00:00Z`];
    jest.spyOn(app.get(QueueService), 'publish').mockRejectedValueOnce(new Error('queue down'));
    await upload(Provider.PAYSTACK, rows).expect(500);
    const again = await upload(Provider.PAYSTACK, rows).expect(201);
    expect((await finished(again.body.runId)).status).toBe('COMPLETED');
  });

  it('lets a file uploaded under the wrong provider be uploaded again under the right one', async () => {
    const rows = [`WRONG-${run},10000,0,NGN,${nextDay()}T10:00:00Z`];
    const file = Buffer.from(['reference,amount,fee,currency,paid_at', ...rows].join('\n'));
    const send = (provider: Provider) => request(app.getHttpServer())
      .post('/settlement-files').set('x-api-key', key()).field('provider', provider).attach('file', file, 'file.csv').expect(201);
    const wrong = await send(Provider.VFD);
    const right = await send(Provider.PAYSTACK);
    expect(right.body).toMatchObject({ duplicate: false });
    expect(right.body.runId).not.toBe(wrong.body.runId);
    expect(await finished(right.body.runId)).toMatchObject({ missingInLedgerCount: 1, invalidCount: 0 });
  });

  it('leaves a run that can be picked up again if the process dies while finalizing', async () => {
    const { body } = await upload(Provider.VFD, [`FIN-${run},100.00,0,${nextDay()}`]).expect(201);
    await finished(body.runId);
    await db.query(`UPDATE reconciliation_runs SET status = 'MATCHING' WHERE id = $1`, [body.runId]);

    const blocker = db.createQueryRunner();
    await blocker.startTransaction();
    await blocker.query('LOCK TABLE ledger_entries IN ACCESS EXCLUSIVE MODE');
    const finalizing = worker.get(FinalizerService).tryFinalize(body.runId);
    await new Promise((resolve) => setTimeout(resolve, 500));
    const [seen] = await db.query('SELECT status FROM reconciliation_runs WHERE id = $1', [body.runId]);
    await blocker.commitTransaction();
    await blocker.release();
    await finalizing;
    expect(seen.status).toBe('MATCHING');
    expect((await finished(body.runId)).status).toBe('COMPLETED');
  });

  it('marks a dead run as failed even if the database is down the first time', async () => {
    const { body } = await upload(Provider.PAYSTACK, [`DEAD-${run},10000,0,NGN,${nextDay()}T10:00:00Z`, 'too,few']).expect(201);
    jest.spyOn(worker.get(FinalizerService), 'fail').mockRejectedValueOnce(new Error('database down'));
    expect((await finished(body.runId)).status).toBe('FAILED');
  });

  it('looks for missing payments by the Lagos day the providers use', async () => {
    const day = nextDay();
    const before = new Date(new Date(`${day}T00:00:00Z`).getTime() - 30 * 60000).toISOString();
    const earlier = new Date(new Date(`${day}T00:00:00Z`).getTime() - 5 * 3600000).toISOString();
    await importLedger([
      `LAG-${run}-1,VFD,100.00,NGN,${day}T10:00:00Z`,
      `LAG-${run}-2,VFD,100.00,NGN,${before}`,
      `LAG-${run}-3,VFD,100.00,NGN,${earlier}`,
      `LAG-${run}-4,VFD,100.00,NGN,${day}T23:30:00Z`,
    ]).expect(201);
    const { body } = await upload(Provider.VFD, [`LAG-${run}-1,100.00,0,${day}`]).expect(201);
    await finished(body.runId);
    const breaks = await request(app.getHttpServer()).get(`/runs/${body.runId}/breaks`).set('x-api-key', key()).expect(200);
    expect(breaks.body.items.map((item: { ledgerReference: string }) => item.ledgerReference)).toEqual([`LAG-${run}-2`]);
  });

  it('starts one run when the same file is uploaded ten times at once', async () => {
    const rows = [`TEN-${run},10000,0,NGN,${nextDay()}T10:00:00Z`];
    const results = await Promise.all(Array.from({ length: 10 }, () => upload(Provider.PAYSTACK, rows)));
    expect(new Set(results.map((result) => result.body.runId)).size).toBe(1);
    expect(await finished(results[0].body.runId)).toMatchObject({ status: 'COMPLETED', missingInLedgerCount: 1, duplicateCount: 0 });
  });

  it('counts every row exactly once when batches are redelivered and run at the same time', async () => {
    const matcher = worker.get(MatcherWorker);
    for (let round = 0; round < 15; round++) {
      const day = nextDay();
      const references = Array.from({ length: 40 }, () => `R-${run}-${round}-${randomInt(25)}`);
      const known = [...new Set(references)].filter(() => randomInt(3) > 0);
      await importLedger(known.map((reference) => `${reference},PAYSTACK,${randomInt(2) ? '100.00' : '99.00'},NGN,${day}T10:00:00Z`)).expect(201);
      const [file] = await db.query(
        `INSERT INTO settlement_files (provider, "fileHash", "objectKey", "originalName", "sizeBytes") VALUES ('PAYSTACK', $1, 'x', 'x', 1) RETURNING id`,
        [randomUUID()],
      );
      const [created] = await db.query(
        `INSERT INTO reconciliation_runs ("fileId", provider, status, "totalRows", "totalBatches") VALUES ($1, 'PAYSTACK', 'MATCHING', 40, 8) RETURNING id`,
        [file.id],
      );
      const batches = Array.from({ length: 8 }, (_, i) => ({
        runId: created.id, batchId: `${created.id}:${i}`, provider: Provider.PAYSTACK,
        rows: references.slice(i * 5, i * 5 + 5).map((reference) => adapters[Provider.PAYSTACK]({
          reference, amount: '10000', fee: '0', currency: 'NGN', paid_at: `${day}T10:00:00Z`,
        })),
      }));
      await Promise.all([...batches, ...batches].map((batch) => matcher.match(batch)));
      const result = await finished(created.id);
      expect(result.matchedCount + result.amountMismatchCount + result.missingInLedgerCount + result.duplicateCount).toBe(40);
      expect(result.duplicateCount).toBe(40 - new Set(references).size);
      expect(result.missingAtProviderCount).toBe(0);
    }
  });

  it('ignores batches that arrive after their run failed', async () => {
    const day = nextDay();
    const { body } = await upload(Provider.PAYSTACK, [`LATE-${run}-1,10000,0,NGN,${day}T10:00:00Z`, 'too,few']).expect(201);
    await finished(body.runId);
    const row = adapters[Provider.PAYSTACK]({ reference: `LATE-${run}-2`, amount: '10000', fee: '0', currency: 'NGN', paid_at: `${day}T10:00:00Z` });
    await worker.get(MatcherWorker).match({ runId: body.runId, batchId: `${body.runId}:9`, provider: Provider.PAYSTACK, rows: [row] });
    expect(await db.query('SELECT id FROM settlement_lines WHERE "runId" = $1', [body.runId])).toHaveLength(0);
  });

  it('exits when the broker closes the connection, instead of consuming nothing', async () => {
    const exit = jest.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const queue = new QueueService({ get: (name: string, fallback: string) => process.env[name] ?? fallback } as never);
    await queue.onModuleInit();
    (queue as unknown as { connection: { emit(event: string): void } }).connection.emit('close');
    expect(exit).toHaveBeenCalledWith(1);
    await queue.onModuleDestroy();
    expect(exit).toHaveBeenCalledTimes(1);
  });

  it('refuses everyone when the server has no api key set', () => {
    const guard = new ApiKeyGuard({ getAllAndOverride: () => false } as never, { getOrThrow: () => '' } as never);
    const context = {
      getHandler: () => undefined, getClass: () => undefined,
      switchToHttp: () => ({ getRequest: () => ({ header: () => undefined }) }),
    };
    expect(() => guard.canActivate(context as never)).toThrow('Invalid API key');
  });

  it('answers 400, not 500, to ledger rows it cannot store', async () => {
    const day = nextDay();
    await importLedger([`${'L'.repeat(101)},PAYSTACK,1.00,NGN,${day}`]).expect(400);
    await importLedger([`A-${run},PAYSTACK,9999999999999.00,NGN,${day}`]).expect(400);
    await importLedger([`A-${run},PAYSTACK,1.00,NAIRA,${day}`]).expect(400);
    await importLedger([`A-${run}\0,PAYSTACK,1.00,NGN,${day}`]).expect(400);
    await importLedger(['too,few']).expect(400);
  });

  it('refuses every route without the key, except health', async () => {
    const id = randomUUID();
    for (const [method, path] of [
      ['get', '/runs'], ['get', `/runs/${id}`], ['get', `/runs/${id}/breaks`], ['post', `/breaks/${id}/resolve`],
      ['post', '/ledger/import'], ['post', '/settlement-files'],
    ] as const) {
      await request(app.getHttpServer())[method](path).expect(401);
      await request(app.getHttpServer())[method](path).set('x-api-key', `${key()}x`).expect(401);
    }
  });
});
