import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SettlementFile } from './settlement-file.entity';
import { SettlementController } from './settlement.controller';
import { SettlementService } from './settlement.service';
import { ReconciliationRun } from '../run/reconciliation-run.entity';

@Module({
  imports: [TypeOrmModule.forFeature([SettlementFile, ReconciliationRun])],
  controllers: [SettlementController],
  providers: [SettlementService],
})
export class SettlementModule {}
