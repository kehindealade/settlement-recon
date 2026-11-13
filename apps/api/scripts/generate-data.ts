import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { koboToNaira, Provider } from '../src/settlement/providers';

export interface Expected {
  rows: number;
  matched: number;
  amountMismatch: number;
  missingInLedger: number;
  missingAtProvider: number;
  duplicate: number;
}

interface Entry {
  reference: string;
  amountKobo: bigint;
  date: Date;
}

const headers: Record<Provider, string> = {
  [Provider.PAYSTACK]: 'reference,amount,fee,currency,paid_at',
  [Provider.FLUTTERWAVE]: 'tx_ref,amount,charged_fee,currency,created_at',
  [Provider.VFD]: 'transactionRef,amount,charges,transactionDate',
};

function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function formatRow(provider: Provider, entry: Entry) {
  const fee = entry.amountKobo * 15n / 1000n;
  if (provider === Provider.PAYSTACK) {
    return `${entry.reference},${entry.amountKobo},${fee},NGN,${entry.date.toISOString()}`;
  }
  if (provider === Provider.FLUTTERWAVE) {
    const lagos = new Date(entry.date.getTime() + 60 * 60 * 1000).toISOString();
    const createdAt = `${lagos.slice(8, 10)}/${lagos.slice(5, 7)}/${lagos.slice(0, 4)} ${lagos.slice(11, 16)}`;
    return `${entry.reference},"${koboToNaira(entry.amountKobo, true)}","${koboToNaira(fee, true)}",NGN,${createdAt}`;
  }
  return `${entry.reference},${koboToNaira(entry.amountKobo)},${koboToNaira(fee)},${entry.date.toISOString().slice(0, 10)}`;
}

export function generate(rowsPerProvider: number, seed = 42, day = '2026-11-12') {
  const next = random(seed);
  const dayStart = new Date(`${day}T01:00:00Z`).getTime();
  const span = 21 * 60 * 60 * 1000;
  const compactDay = day.replace(/-/g, '');
  const ledger = ['reference,provider,amount,currency,transaction_date'];
  const files = {} as Record<Provider, string>;
  const expected = {} as Record<Provider, Expected>;

  for (const provider of Object.values(Provider)) {
    const counts = { rows: 0, matched: 0, amountMismatch: 0, missingInLedger: 0, missingAtProvider: 0, duplicate: 0 };
    const rows: Entry[] = [];
    const prefix = provider.slice(0, 3);

    for (let i = 0; i < rowsPerProvider; i++) {
      const entry = {
        reference: `${prefix}-${compactDay}-${i.toString().padStart(7, '0')}`,
        amountKobo: BigInt(100_000 + Math.floor(next() * 49_900_000)),
        date: new Date(dayStart + Math.floor(next() * span)),
      };
      ledger.push(`${entry.reference},${provider},${koboToNaira(entry.amountKobo)},NGN,${entry.date.toISOString()}`);
      const roll = next();
      if (roll < 0.01) {
        counts.missingAtProvider++;
      } else if (roll < 0.03) {
        counts.amountMismatch++;
        rows.push({ ...entry, amountKobo: entry.amountKobo + BigInt(1 + Math.floor(next() * 50_000)) });
      } else {
        counts.matched++;
        rows.push(entry);
      }
    }

    for (let i = 0; i < Math.floor(rowsPerProvider * 0.01); i++) {
      rows.push({
        reference: `${prefix}-${compactDay}-UNKNOWN-${i.toString().padStart(7, '0')}`,
        amountKobo: BigInt(100_000 + Math.floor(next() * 1_000_000)),
        date: new Date(dayStart + Math.floor(next() * span)),
      });
      counts.missingInLedger++;
    }

    const originals = rows.length;
    for (let i = 0; i < Math.floor(rowsPerProvider * 0.005); i++) {
      rows.push(rows[Math.floor(next() * originals)]);
      counts.duplicate++;
    }

    counts.rows = rows.length;
    files[provider] = [headers[provider], ...rows.map((entry) => formatRow(provider, entry))].join('\n') + '\n';
    expected[provider] = counts;
  }

  return { ledgerCsv: ledger.join('\n') + '\n', files, expected };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const option = (name: string, fallback: string) => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : fallback;
  };
  const rows = Number(option('rows', '10000'));
  const out = option('out', 'data');
  const data = generate(rows, Number(option('seed', '42')), option('day', '2026-11-12'));

  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'ledger.csv'), data.ledgerCsv);
  for (const provider of Object.values(Provider)) {
    writeFileSync(join(out, `${provider.toLowerCase()}.csv`), data.files[provider]);
  }
  writeFileSync(join(out, 'expected.json'), JSON.stringify(data.expected, null, 2));
  console.log(`Generated ${rows} ledger entries per provider in ${out}/`);
  console.table(data.expected);
}
