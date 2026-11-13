import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReconciliationRun } from './reconciliation-run.entity';
import { ReconciliationBreak } from './reconciliation-break.entity';
import { RunController } from './run.controller';
import { RunService } from './run.service';

@Module({
  imports: [TypeOrmModule.forFeature([ReconciliationRun, ReconciliationBreak])],
  controllers: [RunController],
  providers: [RunService],
})
export class RunModule {}
