import { adapters, koboToNaira, nairaToKobo, Provider } from './providers';

describe('providers', () => {
  it('converts naira to kobo without floating point errors', () => {
    expect(nairaToKobo('5,600.00')).toBe(560000n);
    expect(nairaToKobo('0.29')).toBe(29n);
    expect(nairaToKobo('1234.5')).toBe(123450n);
    expect(nairaToKobo('-10.75')).toBe(-1075n);
    expect(() => nairaToKobo('12.345')).toThrow('Invalid amount');
    expect(() => nairaToKobo('abc')).toThrow('Invalid amount');
  });

  it('formats kobo as naira', () => {
    expect(koboToNaira(560000n)).toBe('5600.00');
    expect(koboToNaira(123456789n, true)).toBe('1,234,567.89');
    expect(koboToNaira(-1075n)).toBe('-10.75');
  });

  it('reads each provider format into the same row', () => {
    const paystack = adapters[Provider.PAYSTACK]({
      reference: 'PSK-1', amount: '560000', fee: '8400', currency: 'ngn', paid_at: '2026-11-12T10:15:00.000Z',
    });
    const flutterwave = adapters[Provider.FLUTTERWAVE]({
      tx_ref: 'FLW-1', amount: '5,600.00', charged_fee: '84.00', currency: 'NGN', created_at: '12/11/2026 11:15',
    });
    const vfd = adapters[Provider.VFD]({
      transactionRef: 'VFD-1', amount: '5600.00', charges: '84.00', transactionDate: '2026-11-12',
    });

    expect(paystack).toMatchObject({
      amount: '5600.00', fee: '84.00', currency: 'NGN', transactionDate: '2026-11-12T10:15:00.000Z',
    });
    expect(flutterwave).toMatchObject({
      amount: '5600.00', fee: '84.00', transactionDate: '2026-11-12T10:15:00.000Z',
    });
    expect(vfd).toMatchObject({ amount: '5600.00', transactionDate: '2026-11-12T00:00:00.000Z' });
  });

  it('rejects rows with missing fields, bad amounts or bad dates', () => {
    expect(() => adapters[Provider.PAYSTACK]({ reference: '', amount: '1', paid_at: '2026-11-12' }))
      .toThrow('Missing reference');
    expect(() => adapters[Provider.PAYSTACK]({ reference: 'x', amount: '12.5', paid_at: '2026-11-12' }))
      .toThrow('Invalid kobo amount');
    expect(() => adapters[Provider.FLUTTERWAVE]({ tx_ref: 'x', amount: '1.00', created_at: '2026-11-12' }))
      .toThrow('Invalid date');
  });
});
