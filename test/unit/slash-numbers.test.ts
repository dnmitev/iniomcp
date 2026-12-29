import { afterEach, describe, expect, it } from 'vitest';
import { registerCreateCustomer } from '../../src/tools/create-customer.ts';
import { registerCreateCreditInvoice } from '../../src/tools/create-credit-invoice.ts';
import { registerGetCustomer } from '../../src/tools/get-customer.ts';
import { registerGetInvoice } from '../../src/tools/get-invoice.ts';
import { registerGetInvoiceRetryAttempts } from '../../src/tools/get-invoice-retry-attempts.ts';
import { registerMatchCreditInvoice } from '../../src/tools/match-credit-invoice.ts';
import { registerResetInvoiceStage } from '../../src/tools/reset-invoice-stage.ts';
import { registerUpdateCustomer } from '../../src/tools/update-customer.ts';
import { registerUpdateInvoiceDueDate } from '../../src/tools/update-invoice-due-date.ts';
import { registerUpdateInvoiceStopUntilDates } from '../../src/tools/update-invoice-stop-until-dates.ts';
import { makeHarness, textOf } from './helpers/write-tool.ts';

const ITEM = { debitItemId: '3f2b8c1e-4a5d-4e6f-9a7b-1c2d3e4f5a6b', unitPrice: -1, quantity: 1 };

let close = async (): Promise<void> => {};
afterEach(() => close());

// The by-number routes cannot match a "/" even when it is percent-encoded.
describe('numbers containing "/"', () => {
  it.each([
    ['get_customer', registerGetCustomer, {}, 'list_customers'],
    ['update_customer', registerUpdateCustomer, { customerName: 'New AB' }, 'list_customers'],
    ['get_invoice', registerGetInvoice, {}, 'list_invoices'],
    ['get_invoice_retry_attempts', registerGetInvoiceRetryAttempts, {}, 'list_invoices'],
    [
      'update_invoice_due_date',
      registerUpdateInvoiceDueDate,
      { dueDate: '2026-12-15', reason: 'r' },
      'list_invoices',
    ],
    [
      'update_invoice_stop_until_dates',
      registerUpdateInvoiceStopUntilDates,
      { invoicing1: '2026-12-15', reason: 'r' },
      'list_invoices',
    ],
    [
      'reset_invoice_stage',
      registerResetInvoiceStage,
      { targetStage: 'reminded', reason: 'r' },
      'list_invoices',
    ],
    [
      'create_credit_invoice',
      registerCreateCreditInvoice,
      { creditInvoiceNo: 'CN/1', items: [ITEM] },
      'list_invoices',
    ],
    [
      'match_credit_invoice',
      registerMatchCreditInvoice,
      { creditInvoiceNo: 'CN/1', amount: -1 },
      'list_invoices',
    ],
  ])('%s rejects one and points to the id', async (name, register, args, source) => {
    const harness = makeHarness(register, name);
    close = harness.close;
    const { inio, call } = await harness.setup({});
    const result = await call({ number: 'A/205', ...args });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/^Input validation error: .*containing "\/"/);
    expect(textOf(result)).toContain(`id from ${source}`);
    for (const method of [inio.get, inio.post, inio.patch]) expect(method).not.toHaveBeenCalled();
  });

  it('create_customer still accepts one: the number goes in the body', async () => {
    const claims = Buffer.from(JSON.stringify({ inio_client_id: 'c' })).toString('base64url');
    const tokens = { getToken: () => Promise.resolve(`h.${claims}.s`) };
    const harness = makeHarness(
      (server, deps) => registerCreateCustomer(server, { ...deps, tokens }),
      'create_customer',
    );
    close = harness.close;
    const { inio, call } = await harness.setup({ post: () => Promise.resolve(['x']) });
    await call({
      customerNo: 'C/205',
      customerName: 'Example AB',
      customerType: 'B',
      orgNr: '556000-0000',
      vatNo: 'SE556000000001',
      languageCode: 'EN',
      serviceLineName: 'Standard',
      distributionEmailAddress: 'a@b.example',
      customerAddress: {
        countryCode: 'SE',
        city: 'Stockholm',
        zipCode: '11122',
        addressLine1: 'Street 1',
      },
    });
    expect(inio.post).toHaveBeenCalledTimes(1);
  });
});
