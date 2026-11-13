import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { parse } from 'csv-parse';
import { LedgerEntry } from './ledger-entry.entity';
import { koboToNaira, nairaToKobo, Provider } from '../settlement/providers';

@Injectable()
export class LedgerService {
  constructor(private readonly dataSource: DataSource) {}

  import(file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('File is required');
    return this.dataSource.transaction(async (manager) => {
      let received = 0;
      let inserted = 0;
      let chunk: Partial<LedgerEntry>[] = [];
      const parser = parse(file.buffer, { columns: true, trim: true, skip_empty_lines: true, bom: true });

      for await (const record of parser as AsyncIterable<Record<string, string>>) {
        received++;
        const provider = (record.provider ?? '').toUpperCase() as Provider;
        const transactionDate = new Date(record.transaction_date);
        if (!record.reference) throw new BadRequestException(`Row ${received}: reference is required`);
        if (!Object.values(Provider).includes(provider)) {
          throw new BadRequestException(`Row ${received}: unknown provider ${record.provider}`);
        }
        if (Number.isNaN(transactionDate.getTime())) {
          throw new BadRequestException(`Row ${received}: invalid transaction_date`);
        }
        if (!/^\d+(\.\d{1,2})?$/.test(record.amount ?? '')) {
          throw new BadRequestException(`Row ${received}: invalid amount`);
        }

        chunk.push({
          reference: record.reference, provider,
          amount: koboToNaira(nairaToKobo(record.amount)),
          currency: (record.currency || 'NGN').toUpperCase(),
          transactionDate,
        });
        if (chunk.length === 5000) {
          inserted += await this.insert(manager, chunk);
          chunk = [];
        }
      }
      if (chunk.length) inserted += await this.insert(manager, chunk);

      return { received, inserted, skipped: received - inserted };
    });
  }

  private async insert(manager: EntityManager, rows: Partial<LedgerEntry>[]) {
    const inserted: Array<{ id: string }> = await manager.query(
      `INSERT INTO ledger_entries (reference, provider, amount, currency, "transactionDate")
       SELECT * FROM unnest($1::varchar[], $2::provider[], $3::numeric[], $4::varchar[], $5::timestamptz[])
       ON CONFLICT (reference) DO NOTHING
       RETURNING id`,
      [
        rows.map((row) => row.reference),
        rows.map((row) => row.provider),
        rows.map((row) => row.amount),
        rows.map((row) => row.currency),
        rows.map((row) => row.transactionDate),
      ],
    );
    return inserted.length;
  }
}
