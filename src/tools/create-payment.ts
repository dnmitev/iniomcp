import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { InioApiError, type InioClient } from '../inio-client.ts';
import { type TokenProvider } from '../auth.ts';
import { noopLogger, type Logger } from '../logger.ts';
import { REDACTION_NOTE } from '../redact.ts';
import { FEE_WAIVER_WARNING, invoiceNumber, isPastDate } from './invoice-ref.ts';
import {
  BALANCE_NOTE,
  clientIdOf,
  errorText,
  fail,
  isUncertainOutcome,
  isUnreadableSuccess,
  IsoDate,
  MAY_BE_RECORDED,
  ok,
  present,
} from './result.ts';
import { withToolLogging, type ToolLogOptions } from '../tool-logging.ts';

type Deps = {
  client: Pick<InioClient, 'post'>;
  revealPii: boolean;
  logger?: Pick<Logger, 'info'>;
  toolLog?: ToolLogOptions;
  tokens: Pick<TokenProvider, 'getToken'>;
  maxPaymentAmount?: number;
  now?: () => number;
};

const DECIMALS = 'must have at most 2 decimals';
const Amount = z.number().positive().multipleOf(0.01, `amount ${DECIMALS}`);
const Part = z.number().min(0).multipleOf(0.01, `amount ${DECIMALS}`);
const Breakdown = z
  .strictObject({ capital: Part.optional(), fee: Part.optional() })
  .refine((b) => (b.capital ?? 0) + (b.fee ?? 0) > 0, { message: 'amount must be more than 0' });

const inputSchema = z
  .strictObject({
    // Sent in the body, so a "/" is fine here.
    number: invoiceNumber.describe('Business invoice number, e.g. INV-1001'),
    transactionType: z
      .enum(['direct_payment', 'good_will', 'bank', 'reminder_fee_waiver'])
      .describe('Kind of payment'),
    amount: z
      .union([Amount, Breakdown])
      .describe(
        'Amount paid, more than 0, at most 2 decimals; or {capital, fee} (each 0 or more) for direct_payment and good_will',
      ),
    paidDate: IsoDate.optional().describe('Date of the payment, YYYY-MM-DD'),
    additionalInformation: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe('Free-text note, 1-100 characters'),
  })
  .refine(
    (a) =>
      typeof a.amount !== 'object' ||
      a.transactionType === 'direct_payment' ||
      a.transactionType === 'good_will',
    { message: 'A capital/fee breakdown is only for direct_payment and good_will.' },
  );

const Answer = z.array(z.string().min(1)).length(1);

const UNREADABLE = `The payment was recorded, but the API answer could not be read. Do not send it again. ${BALANCE_NOTE}`;

const MAYBE_LOWER =
  ' paidDate is in the past: if a reminder fee was added after that date, the fee may have been waived and less than the requested amount booked. Check the invoice.';

// The API waives the fee before its last checks, so a refused payment can still have waived it.
const MAYBE_WAIVED =
  ' paidDate is in the past, so a reminder fee may already have been waived although the payment was refused; check the invoice with get_invoice.';

const cents = (x: number): number => Math.round(x * 100);

/** Returns a rejection message when the payment would exceed the limit, else undefined. */
function checkCeiling(amount: z.infer<typeof inputSchema>['amount'], limit: number) {
  const total = typeof amount === 'number' ? amount : (amount.capital ?? 0) + (amount.fee ?? 0);
  return cents(total) > cents(limit)
    ? `The amount ${cents(total) / 100} is above the payment limit ${limit} (INIO_MAX_PAYMENT_AMOUNT). Nothing was recorded.`
    : undefined;
}

/** What to add to a failed payment's error text, by how the API failed. */
function hintFor(err: unknown, backdated: boolean): string {
  if (isUncertainOutcome(err)) return MAY_BE_RECORDED;
  const refused = err instanceof InioApiError && err.status >= 400;
  return refused && backdated ? MAYBE_WAIVED : '';
}

export function registerCreatePayment(
  server: McpServer,
  {
    client,
    revealPii,
    logger = noopLogger,
    toolLog,
    tokens,
    maxPaymentAmount,
    now = Date.now,
  }: Deps,
): void {
  server.registerTool(
    'create_payment',
    {
      title: 'Create payment',
      description:
        'Registers a payment on an invoice, by invoice number (number). This records a new payment each time it is called, so never send the same payment twice: if the outcome is unclear, an unchanged balance is not proof that it failed; wait, check the invoice with get_invoice and then confirm in the Inio back office. amount is required (more than 0, at most 2 decimals; direct_payment and good_will also accept {capital, fee}). To pay an invoice in full, pass the remainingAmount that get_invoice shows. An amount above the remaining balance may be booked as an overpayment, which no tool can undo. ' +
        FEE_WAIVER_WARNING +
        'In that case less than the requested amount may be booked. Nothing is sent to the end customer. This cannot be undone with these tools. Returns the payment id. ' +
        `${BALANCE_NOTE} ` +
        (maxPaymentAmount === undefined
          ? ''
          : `Payments above ${maxPaymentAmount} are rejected. `) +
        REDACTION_NOTE,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
      inputSchema,
    },
    withToolLogging(
      logger,
      'create_payment',
      async ({ number, amount, ...rest }) => {
        const backdated = isPastDate(rest.paidDate, now);
        const success = (note: string, details = {}) => {
          const text = note + (backdated ? MAYBE_LOWER : '');
          return ok(present({ paid: true, invoice: number, ...details, note: text }, revealPii));
        };
        try {
          if (maxPaymentAmount !== undefined) {
            const rejection = checkCeiling(amount, maxPaymentAmount);
            if (rejection) return fail(rejection);
          }
          const clientId = clientIdOf(await tokens.getToken());
          const body = { clientId, invoiceNo: number, amount, ...rest };
          const answer = Answer.safeParse(await client.post('/payments', [body]));
          // The payment exists once the POST resolves, so an unreadable answer is still success.
          if (!answer.success) return success(UNREADABLE);
          const { transactionType } = rest;
          return success(BALANCE_NOTE, { transactionType, amount, paymentId: answer.data[0] });
        } catch (err) {
          // A 2xx the client could not parse (no result envelope) also means the payment exists.
          if (isUnreadableSuccess(err)) return success(UNREADABLE);
          return fail(errorText(err) + hintFor(err, backdated));
        }
      },
      toolLog,
    ),
  );
}
