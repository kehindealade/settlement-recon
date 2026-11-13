import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { APP_GUARD } from '@nestjs/core';
import { LedgerModule } from './ledger/ledger.module';
import { SettlementModule } from './settlement/settlement.module';
import { RunModule } from './run/run.module';
import { QueueModule } from './common/queue/queue.module';
import { RedisModule } from './common/redis/redis.module';
import { StorageModule } from './common/storage/storage.module';
import { ApiKeyGuard } from './common/guards/api-key.guard';
import { HealthController } from './health/health.controller';
import { LedgerEntry } from './ledger/ledger-entry.entity';
import { SettlementFile } from './settlement/settlement-file.entity';
import { SettlementLine } from './settlement/settlement-line.entity';
import { ReconciliationRun } from './run/reconciliation-run.entity';
import { ReconciliationBreak } from './run/reconciliation-break.entity';
import { ProcessedBatch } from './worker/processed-batch.entity';
import { ParserWorker } from './worker/parser.worker';
import { MatcherWorker } from './worker/matcher.worker';
import { FinalizerService } from './worker/finalizer.service';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        ...(config.get<string>('DATABASE_URL')
          ? { url: config.get<string>('DATABASE_URL'), ssl: { rejectUnauthorized: false } }
          : {
            host: config.get<string>('DB_HOST', 'localhost'),
            port: Number(config.get<string>('DB_PORT', '5432')),
            username: config.get<string>('DB_USERNAME', 'recon'),
            password: config.get<string>('DB_PASSWORD', 'recon'),
            database: config.get<string>('DB_DATABASE', 'recon'),
          }),
        entities: [
          LedgerEntry, SettlementFile, SettlementLine,
          ReconciliationRun, ReconciliationBreak, ProcessedBatch,
        ],
        synchronize: config.get<string>('NODE_ENV') !== 'production' &&
          config.get<string>('DB_SYNC') === 'true',
      }),
    }),
    TypeOrmModule.forFeature([ReconciliationRun, ReconciliationBreak, SettlementFile]),
    QueueModule,
    RedisModule,
    StorageModule,
    LedgerModule,
    SettlementModule,
    RunModule,
  ],
  controllers: [HealthController],
  providers: [
    { provide: APP_GUARD, useClass: ApiKeyGuard },
    FinalizerService,
    ParserWorker,
    MatcherWorker,
  ],
})
export class AppModule {}
