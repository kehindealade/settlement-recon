import { BreakType, Provider } from '../runs/types';

export interface Settings {
  date: string;
  count: number;
  providers: Provider[];
  seed: number;
  rates: {
    amountMismatch: number;
    missingInLedger: number;
    missingAtProvider: number;
    duplicate: number;
    invalid: number;
  };
}

export interface Expected {
  rows: number;
  matched: number;
  amountMismatch: number;
  missingInLedger: number;
  missingAtProvider: number;
  duplicate: number;
  invalid: number;
}

export interface SampleFile {
  name: string;
  headers: string[];
  rows: Array<{ cells: string[]; problem: BreakType | null }>;
  csv: string;
}

export interface SampleSet {
  ledger: SampleFile;
  files: Array<{ provider: Provider; file: SampleFile; expected: Expected }>;
}

interface Transaction {
  reference: string;
  amountKobo: bigint;
  date: Date;
  name: string;
  email: string;
  orderId: string;
}

const firstNames = [
  'Adaeze', 'Tunde', 'Chinedu', 'Funmilayo', 'Ibrahim', 'Ngozi', 'Emeka', 'Aisha', 'Segun', 'Blessing',
  'Oluwaseun', 'Halima', 'Kelechi', 'Yetunde', 'Musa', 'Chiamaka', 'Babajide', 'Zainab', 'Ifeanyi', 'Temitope',
];
const lastNames = [
  'Okafor', 'Bakare', 'Eze', 'Adeyemi', 'Bello', 'Nwosu', 'Ogunleye', 'Abubakar', 'Okonkwo', 'Balogun',
  'Obi', 'Lawal', 'Uchenna', 'Afolabi', 'Danjuma', 'Okeke', 'Adebayo', 'Yusuf', 'Chukwu', 'Olaniyan',
];
const domains = ['gmail.com', 'gmail.com', 'gmail.com', 'yahoo.com', 'outlook.com', 'icloud.com'];

const headers: Record<Provider, string[]> = {
  PAYSTACK: ['reference', 'amount', 'fee', 'currency', 'paid_at', 'channel', 'customer_email', 'status'],
  FLUTTERWAVE: [
    'tx_ref', 'flw_ref', 'amount', 'charged_fee', 'currency', 'created_at', 'payment_type', 'customer_email', 'status',
  ],
  VFD: ['transactionRef', 'amount', 'charges', 'transactionDate', 'narration', 'senderName'],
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

function naira(kobo: bigint, withCommas = false) {
  const whole = (kobo / 100n).toString();
  const fraction = (kobo % 100n).toString().padStart(2, '0');
  return `${withCommas ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : whole}.${fraction}`;
}

function fee(provider: Provider, amountKobo: bigint) {
  if (provider === 'PAYSTACK') {
    const charge = (amountKobo * 15n) / 1000n + (amountKobo >= 250000n ? 10000n : 0n);
    return charge > 200000n ? 200000n : charge;
  }
  if (provider === 'FLUTTERWAVE') {
    const charge = (amountKobo * 14n) / 1000n;
    return charge > 200000n ? 200000n : charge;
  }
  if (amountKobo <= 500000n) return 1075n;
  return amountKobo <= 5000000n ? 2688n : 5375n;
}

function toCsv(columns: string[], rows: string[][]) {
  const escape = (value: string) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  return [columns, ...rows].map((row) => row.map(escape).join(',')).join('\n') + '\n';
}

export function generate(settings: Settings): SampleSet {
  const next = random(settings.seed);
  const pick = <T>(items: T[]) => items[Math.floor(next() * items.length)];
  const digits = (length: number) => Array.from({ length }, () => Math.floor(next() * 10)).join('');
  const hex = (length: number) => Array.from({ length }, () => Math.floor(next() * 16).toString(16)).join('');
  const shuffle = <T>(items: T[]) => {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };
  const share = (rate: number) => Math.round((settings.count * rate) / 100);

  const reference = (provider: Provider, date: Date) => {
    if (provider === 'PAYSTACK') return `T${digits(15)}`;
    if (provider === 'FLUTTERWAVE') return `txref-${Math.floor(date.getTime() / 1000)}-${hex(6)}`;
    return `0000${digits(2)}${settings.date.slice(2).replace(/-/g, '')}${digits(18)}`;
  };

  const transaction = (provider: Provider): Transaction => {
    const lagosMinutes = 6 * 60 + Math.floor(((next() + next()) / 2) * 17 * 60);
    const date = new Date(`${settings.date}T00:00:00Z`);
    date.setUTCMinutes(lagosMinutes - 60, Math.floor(next() * 60));

    const price = Math.exp(Math.log(500) + next() * (Math.log(750000) - Math.log(500)));
    const step = price < 5000 ? 50 : price < 100000 ? 500 : 5000;
    const rounded = Math.max(step, Math.round(price / step) * step) - (next() < 0.15 ? 1 : 0);

    const first = pick(firstNames);
    const last = pick(lastNames);
    const suffix = next() < 0.4 ? String(Math.floor(next() * 99) + 1) : '';
    return {
      reference: reference(provider, date),
      amountKobo: BigInt(rounded) * 100n,
      date,
      name: `${first} ${last}`,
      email: `${first}.${last}${suffix}@${pick(domains)}`.toLowerCase(),
      orderId: `ORD-${hex(8).toUpperCase()}`,
    };
  };

  const cells = (provider: Provider, tx: Transaction, amountKobo: bigint) => {
    const charge = fee(provider, amountKobo);
    if (provider === 'PAYSTACK') {
      return [
        tx.reference, amountKobo.toString(), charge.toString(), 'NGN', tx.date.toISOString(),
        pick(['card', 'card', 'card', 'bank_transfer', 'ussd', 'bank']), tx.email, 'success',
      ];
    }
    if (provider === 'FLUTTERWAVE') {
      const lagos = new Date(tx.date.getTime() + 60 * 60 * 1000).toISOString();
      return [
        tx.reference, `FLW${hex(4).toUpperCase()}${digits(13)}`, naira(amountKobo, true), naira(charge, true), 'NGN',
        `${lagos.slice(8, 10)}/${lagos.slice(5, 7)}/${lagos.slice(0, 4)} ${lagos.slice(11, 16)}`,
        pick(['card', 'card', 'account', 'ussd', 'banktransfer']), tx.email, 'successful',
      ];
    }
    return [
      tx.reference, naira(amountKobo), naira(charge), tx.date.toISOString().slice(0, 10),
      `TRF FROM ${tx.name.toUpperCase()} / ${tx.orderId}`, tx.name.toUpperCase(),
    ];
  };

  const corrupt = (provider: Provider, row: string[]) => {
    const variant = Math.floor(next() * 3);
    if (provider === 'PAYSTACK') {
      if (variant === 0) row[1] = naira(BigInt(row[1]));
      if (variant === 1) row[0] = '';
      if (variant === 2) row[4] = '';
    } else if (provider === 'FLUTTERWAVE') {
      if (variant === 0) row[5] = row[5].replace(/^(\d{2})\/(\d{2})\/(\d{4})/, '$3-$2-$1');
      if (variant === 1) row[2] = '';
      if (variant === 2) row[0] = '';
    } else {
      if (variant === 0) row[3] = row[3].split('-').reverse().join('/');
      if (variant === 1) row[1] = 'N/A';
      if (variant === 2) row[0] = '';
    }
    return row;
  };

  const ledger: Array<{ date: Date; cells: string[]; problem: BreakType | null }> = [];
  const files: SampleSet['files'] = [];

  for (const provider of settings.providers) {
    const transactions = Array.from({ length: settings.count }, () => transaction(provider));
    const [missingAtProvider, mismatched] = (() => {
      const order = shuffle(transactions);
      const missing = share(settings.rates.missingAtProvider);
      return [
        new Set(order.slice(0, missing)),
        new Set(order.slice(missing, missing + share(settings.rates.amountMismatch))),
      ];
    })();

    const rows: Array<{ date: Date; cells: string[]; problem: BreakType | null }> = [];
    for (const tx of transactions) {
      ledger.push({
        date: tx.date,
        cells: [tx.reference, provider, naira(tx.amountKobo), 'NGN', tx.date.toISOString(), tx.email, `Order ${tx.orderId}`],
        problem: missingAtProvider.has(tx) ? 'MISSING_AT_PROVIDER' : mismatched.has(tx) ? 'AMOUNT_MISMATCH' : null,
      });
      if (missingAtProvider.has(tx)) continue;
      if (!mismatched.has(tx)) {
        rows.push({ date: tx.date, cells: cells(provider, tx, tx.amountKobo), problem: null });
        continue;
      }
      const cause = next();
      const change = cause < 0.5
        ? -fee(provider, tx.amountKobo)
        : cause < 0.8
          ? BigInt(Math.floor(next() * 99) + 1) * (next() < 0.5 ? -1n : 1n)
          : (tx.amountKobo / 10n) * (next() < 0.5 ? -1n : 1n);
      rows.push({ date: tx.date, cells: cells(provider, tx, tx.amountKobo + change), problem: 'AMOUNT_MISMATCH' });
    }

    for (let i = 0; i < share(settings.rates.missingInLedger); i++) {
      const tx = transaction(provider);
      rows.push({ date: tx.date, cells: cells(provider, tx, tx.amountKobo), problem: 'MISSING_IN_LEDGER' });
    }

    const valid = [...rows];
    for (let i = 0; i < share(settings.rates.duplicate) && valid.length; i++) {
      const original = pick(valid);
      rows.push({ date: original.date, cells: [...original.cells], problem: 'DUPLICATE' });
    }

    for (let i = 0; i < share(settings.rates.invalid); i++) {
      const tx = transaction(provider);
      rows.push({ date: tx.date, cells: corrupt(provider, cells(provider, tx, tx.amountKobo)), problem: 'INVALID_ROW' });
    }

    rows.sort((a, b) => a.date.getTime() - b.date.getTime());
    const count = (problem: BreakType) => rows.filter((row) => row.problem === problem).length;
    files.push({
      provider,
      file: {
        name: `${provider.toLowerCase()}-settlement-${settings.date}.csv`,
        headers: headers[provider],
        rows: rows.map(({ cells: values, problem }) => ({ cells: values, problem })),
        csv: toCsv(headers[provider], rows.map((row) => row.cells)),
      },
      expected: {
        rows: rows.length,
        matched: settings.count - missingAtProvider.size - mismatched.size,
        amountMismatch: mismatched.size,
        missingInLedger: count('MISSING_IN_LEDGER'),
        missingAtProvider: missingAtProvider.size,
        duplicate: count('DUPLICATE'),
        invalid: count('INVALID_ROW'),
      },
    });
  }

  ledger.sort((a, b) => a.date.getTime() - b.date.getTime());
  const ledgerHeaders = ['reference', 'provider', 'amount', 'currency', 'transaction_date', 'customer_email', 'narration'];
  return {
    ledger: {
      name: `ledger-${settings.date}.csv`,
      headers: ledgerHeaders,
      rows: ledger.map(({ cells: values, problem }) => ({ cells: values, problem })),
      csv: toCsv(ledgerHeaders, ledger.map((row) => row.cells)),
    },
    files,
  };
}
