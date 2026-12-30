export enum Provider {
  PAYSTACK = 'PAYSTACK',
  FLUTTERWAVE = 'FLUTTERWAVE',
  VFD = 'VFD',
}

export interface SettlementRow {
  providerReference: string;
  amount: string;
  fee: string;
  currency: string;
  transactionDate: string;
  raw: Record<string, string>;
}

export function nairaToKobo(value: string) {
  const cleaned = value.replace(/[,\s₦]/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) throw new Error(`Invalid amount: ${value}`);
  const [whole, fraction = ''] = cleaned.replace('-', '').split('.');
  const kobo = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  return cleaned.startsWith('-') ? -kobo : kobo;
}

export function koboToNaira(kobo: bigint, withCommas = false) {
  const absolute = kobo < 0n ? -kobo : kobo;
  const whole = (absolute / 100n).toString();
  const fraction = (absolute % 100n).toString().padStart(2, '0');
  const formatted = withCommas ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : whole;
  return `${kobo < 0n ? '-' : ''}${formatted}.${fraction}`;
}

function fromKobo(value: string) {
  const cleaned = value.replace(/[,\s]/g, '');
  if (!/^-?\d+$/.test(cleaned)) throw new Error(`Invalid kobo amount: ${value}`);
  return koboToNaira(BigInt(cleaned));
}

function required(row: Record<string, string>, key: string) {
  const value = row[key]?.trim();
  if (!value) throw new Error(`Missing ${key}`);
  return value;
}

function toIso(date: Date, input: string) {
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid date: ${input}`);
  return date.toISOString();
}

function paystack(row: Record<string, string>): SettlementRow {
  const paidAt = required(row, 'paid_at');
  return {
    providerReference: required(row, 'reference'),
    amount: fromKobo(required(row, 'amount')),
    fee: fromKobo(row.fee?.trim() || '0'),
    currency: (row.currency?.trim() || 'NGN').toUpperCase(),
    transactionDate: toIso(new Date(paidAt), paidAt),
    raw: row,
  };
}

function flutterwave(row: Record<string, string>): SettlementRow {
  const createdAt = required(row, 'created_at');
  const parts = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/.exec(createdAt);
  if (!parts) throw new Error(`Invalid date: ${createdAt}`);
  const [, day, month, year, hour, minute] = parts;
  return {
    providerReference: required(row, 'tx_ref'),
    amount: koboToNaira(nairaToKobo(required(row, 'amount'))),
    fee: koboToNaira(nairaToKobo(row.charged_fee?.trim() || '0')),
    currency: (row.currency?.trim() || 'NGN').toUpperCase(),
    // lagos time, utc+1 all year
    transactionDate: toIso(new Date(`${year}-${month}-${day}T${hour}:${minute}:00+01:00`), createdAt),
    raw: row,
  };
}

function vfd(row: Record<string, string>): SettlementRow {
  const transactionDate = required(row, 'transactionDate');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(transactionDate)) {
    throw new Error(`Invalid date: ${transactionDate}`);
  }
  return {
    providerReference: required(row, 'transactionRef'),
    amount: koboToNaira(nairaToKobo(required(row, 'amount'))),
    fee: koboToNaira(nairaToKobo(row.charges?.trim() || '0')),
    currency: 'NGN',
    transactionDate: toIso(new Date(`${transactionDate}T00:00:00Z`), transactionDate),
    raw: row,
  };
}

// what the database columns can hold
export function checkLimits(row: { reference: string; amount: string; currency: string }) {
  if (row.reference.length > 100) throw new Error('Reference is longer than 100 characters');
  if (!/^[A-Z]{3}$/.test(row.currency)) throw new Error(`Invalid currency: ${row.currency}`);
  if (row.amount.replace('-', '').length > 15) throw new Error(`Amount is too large: ${row.amount}`);
}

function checked(adapter: (row: Record<string, string>) => SettlementRow) {
  return (raw: Record<string, string>) => {
    if (Object.entries(raw).flat().some((value) => value.includes('\0'))) throw new Error('Row has a nul character');
    const row = adapter(raw);
    checkLimits({ reference: row.providerReference, amount: row.amount, currency: row.currency });
    checkLimits({ reference: row.providerReference, amount: row.fee, currency: row.currency });
    return row;
  };
}

export const adapters: Record<Provider, (row: Record<string, string>) => SettlementRow> = {
  [Provider.PAYSTACK]: checked(paystack),
  [Provider.FLUTTERWAVE]: checked(flutterwave),
  [Provider.VFD]: checked(vfd),
};
