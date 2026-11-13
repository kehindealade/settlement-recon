export function formatMoney(amount: string | number, currency = 'NGN') {
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(Number(amount));
}

export function toMinor(amount: string) {
  const negative = amount.startsWith('-');
  const [whole, fraction = ''] = amount.replace('-', '').split('.');
  const minor = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
  return negative ? -minor : minor;
}

export function formatMinor(minor: bigint, currency = 'NGN') {
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const amount = `${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')}`;
  return `${negative ? '-' : '+'}${formatMoney(amount, currency)}`;
}
