import { expect, Page, test } from '@playwright/test';
import { generate } from '../../api/scripts/generate-data';

const day = new Date(Date.UTC(2000, 0, 1) + Math.floor(Math.random() * 36500) * 86400000)
  .toISOString()
  .slice(0, 10);
const data = generate(300, 11, day);

async function connect(page: Page) {
  await page.goto('/login');
  await page.getByLabel('API key').fill(process.env.API_KEY!);
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page).toHaveURL(/\/runs$/);
}

test('imports the ledger, reconciles a file and resolves a break', async ({ page }) => {
  await connect(page);

  await page.getByRole('link', { name: 'Ledger' }).click();
  await page.getByLabel('Ledger file').setInputFiles({
    name: 'ledger.csv', mimeType: 'text/csv', buffer: Buffer.from(data.ledgerCsv),
  });
  await page.getByRole('button', { name: 'Import ledger' }).click();
  await expect(page.getByText('Ledger imported')).toBeVisible();
  await expect(page.getByText('900', { exact: true })).toHaveCount(2);

  await page.getByRole('link', { name: /Upload a settlement file/ }).click();
  await page.getByText('Paystack', { exact: true }).click();
  await page.getByLabel('Settlement file').setInputFiles({
    name: 'paystack.csv', mimeType: 'text/csv', buffer: Buffer.from(data.files.PAYSTACK),
  });
  await page.getByRole('button', { name: 'Upload and reconcile' }).click();

  await expect(page.getByText('Completed')).toBeVisible({ timeout: 60000 });
  const mismatches = page.getByRole('button', { name: /Amount mismatch/ });
  await expect(mismatches).toContainText(String(data.expected.PAYSTACK.amountMismatch));
  await expect(page.getByRole('button', { name: /Duplicate/ })).toContainText(String(data.expected.PAYSTACK.duplicate));

  await mismatches.click();
  await expect(mismatches).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Resolve' }).first().click();
  await page.getByLabel('Resolution note').fill('Provider charged a fee on top');
  await page.getByRole('button', { name: 'Save' }).click();

  await page.getByRole('tab', { name: 'Resolved' }).click();
  await expect(page.getByText('Provider charged a fee on top')).toBeVisible();
});

test('sends signed-out users to connect first', async ({ page }) => {
  await page.goto('/runs');
  await expect(page).toHaveURL(/\/login\?next=%2Fruns/);
});

test('rejects a wrong api key', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('API key').fill('not-the-key');
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByRole('alert')).toHaveText('That API key was not accepted');
});

test('shows the original run when the same file is uploaded again', async ({ page }) => {
  await connect(page);
  await page.goto('/upload');
  await page.getByText('Paystack', { exact: true }).click();
  await page.getByLabel('Settlement file').setInputFiles({
    name: 'paystack.csv', mimeType: 'text/csv', buffer: Buffer.from(data.files.PAYSTACK),
  });
  await page.getByRole('button', { name: 'Upload and reconcile' }).click();
  await expect(page.getByText('This file was already uploaded')).toBeVisible();
});

test('generates sample data and checks the api finds every planted problem', async ({ page }) => {
  await connect(page);
  await page.getByRole('link', { name: 'Sample data' }).click();
  const sampleDay = new Date(Date.UTC(2100, 0, 1) + Math.floor(Math.random() * 36500) * 86400000)
    .toISOString()
    .slice(0, 10);
  await page.getByLabel('Settlement date').fill(sampleDay);
  await page.getByLabel('Transactions per provider').fill('200');
  await page.getByRole('button', { name: 'Generate' }).click();

  await page.getByLabel('Only rows with planted problems').check();
  await expect(page.getByText('Amount mismatch').first()).toBeVisible();

  await page.getByRole('button', { name: 'Send to API' }).click();
  await expect(page.getByRole('status')).toHaveText('All counts match what was planted', { timeout: 90000 });
});
