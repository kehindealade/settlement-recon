import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'crypto';
import { AppModule } from '../src/app.module';
import { WorkerModule } from '../src/worker.module';
import { Provider } from '../src/settlement/providers';
import { generate } from '../scripts/generate-data';

describe('Settlement Reconciliation API (e2e)', () => {
  let app: INestApplication;
  let worker: TestingModule;
  const suffix = randomUUID().slice(0, 8);
  const day = new Date(Date.UTC(2000, 0, 1) + Math.floor(Math.random() * 36500) * 86400000)
    .toISOString()
    .slice(0, 10);
  const data = generate(2000, 7, day);

  let apiKey: string;
  const runIds: Record<string, string> = {};

  const waitForRun = async (runId: string) => {
    for (let i = 0; i < 120; i++) {
      const { body } = await request(app.getHttpServer())
        .get(`/runs/${runId}`)
        .set('x-api-key', apiKey)
        .expect(200);
      if (body.status === 'COMPLETED' || body.status === 'FAILED') return body;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error(`Run ${runId} did not finish`);
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }));
    await app.init();
    apiKey = process.env.API_KEY ?? '';

    process.env.RUN_WORKER = 'true';
    worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
  });

  afterAll(async () => {
    await worker?.close();
    await app?.close();
  });

  it('imports the ledger and reconciles all three providers', async () => {
    const imported = await request(app.getHttpServer())
      .post('/ledger/import')
      .set('x-api-key', apiKey)
      .attach('file', Buffer.from(data.ledgerCsv), 'ledger.csv')
      .expect(201);
    expect(imported.body.inserted).toBe(2000 * 3);

    for (const provider of Object.values(Provider)) {
      const upload = await request(app.getHttpServer())
        .post('/settlement-files')
        .set('x-api-key', apiKey)
        .field('provider', provider.toLowerCase())
        .attach('file', Buffer.from(data.files[provider]), `${provider}.csv`)
        .expect(201);
      expect(upload.body.duplicate).toBe(false);
      runIds[provider] = upload.body.runId;

      const run = await waitForRun(upload.body.runId);
      const want = data.expected[provider];
      expect(run).toMatchObject({
        status: 'COMPLETED',
        totalRows: want.rows,
        matchedCount: want.matched,
        amountMismatchCount: want.amountMismatch,
        missingInLedgerCount: want.missingInLedger,
        missingAtProviderCount: want.missingAtProvider,
        duplicateCount: want.duplicate,
        invalidCount: 0,
      });

      const breaks = await request(app.getHttpServer())
        .get(`/runs/${upload.body.runId}/breaks`)
        .query({ type: 'AMOUNT_MISMATCH', limit: 500 })
        .set('x-api-key', apiKey)
        .expect(200);
      expect(breaks.body.total).toBe(want.amountMismatch);
      expect(Number(breaks.body.items[0].actualAmount)).not.toBe(Number(breaks.body.items[0].expectedAmount));
    }

    const open = await request(app.getHttpServer())
      .get(`/runs/${runIds.PAYSTACK}/breaks`)
      .query({ state: 'open', limit: 1 })
      .set('x-api-key', apiKey)
      .expect(200);
    const breakId = open.body.items[0].id;

    const resolved = await request(app.getHttpServer())
      .post(`/breaks/${breakId}/resolve`)
      .set('x-api-key', apiKey)
      .send({ note: 'Refunded by the provider' })
      .expect(201);
    expect(resolved.body.resolvedAt).toBeDefined();
    expect(resolved.body.resolutionNote).toBe('Refunded by the provider');

    await request(app.getHttpServer())
      .post(`/breaks/${breakId}/resolve`)
      .set('x-api-key', apiKey)
      .send({ note: 'again' })
      .expect(400);
  });

  it('rejects requests without the api key but keeps health public', async () => {
    await request(app.getHttpServer()).get('/runs').expect(401);
    await request(app.getHttpServer()).get('/runs').set('x-api-key', 'wrong').expect(401);
    await request(app.getHttpServer()).get('/health').expect(200);
  });

  it('returns the first run when the same file is uploaded again', async () => {
    const again = await request(app.getHttpServer())
      .post('/settlement-files')
      .set('x-api-key', apiKey)
      .field('provider', 'PAYSTACK')
      .attach('file', Buffer.from(data.files.PAYSTACK), 'paystack.csv')
      .expect(201);
    expect(again.body).toMatchObject({ runId: runIds.PAYSTACK, duplicate: true });
  });

  it('rejects a ledger file with a bad row without importing any of it', async () => {
    const csv = 'reference,provider,amount,currency,transaction_date\n' +
      `GOOD-${suffix},PAYSTACK,100.00,NGN,${day}T10:00:00Z\n` +
      `BAD-${suffix},PAYSTACK,not-a-number,NGN,${day}T10:00:00Z\n`;
    await request(app.getHttpServer())
      .post('/ledger/import')
      .set('x-api-key', apiKey)
      .attach('file', Buffer.from(csv), 'ledger.csv')
      .expect(400);

    const retry = await request(app.getHttpServer())
      .post('/ledger/import')
      .set('x-api-key', apiKey)
      .attach('file', Buffer.from(csv.split('\n').slice(0, 2).join('\n')), 'ledger.csv')
      .expect(201);
    expect(retry.body.inserted).toBe(1);
  });

  it('records invalid rows as breaks instead of failing the run', async () => {
    const csv = 'reference,amount,fee,currency,paid_at\n' +
      `PAY-BAD-${suffix},not-a-number,0,NGN,${day}T10:00:00Z\n`;
    const upload = await request(app.getHttpServer())
      .post('/settlement-files')
      .set('x-api-key', apiKey)
      .field('provider', 'PAYSTACK')
      .attach('file', Buffer.from(csv), 'bad.csv')
      .expect(201);

    const run = await waitForRun(upload.body.runId);
    expect(run).toMatchObject({ status: 'COMPLETED', totalRows: 1, invalidCount: 1 });
  });

  it('rejects an unknown provider', async () => {
    await request(app.getHttpServer())
      .post('/settlement-files')
      .set('x-api-key', apiKey)
      .field('provider', 'MONIEPOINT')
      .attach('file', Buffer.from('a,b\n1,2\n'), 'x.csv')
      .expect(400);
  });
});
