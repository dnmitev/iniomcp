import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { InioClient } from '../inio-client.ts';
import { noopLogger, type Logger } from '../logger.ts';
import { REDACTION_NOTE } from '../redact.ts';
import {
  CreditFields,
  FEE_WAIVER_WARNING,
  InvoiceRef,
  invoicePath,
  pastPaidDateRule,
} from './invoice-ref.ts';
import {
  BALANCE_NOTE,
  errorText,
  EXACTLY_ONE_REF,
  exactlyOneRef,
  fail,
  isUncertainOutcome,
  isUnreadableSuccess,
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
  now?: () => number;
};

const inputSchema = (now: () => number) =>
  z
    .strictObject({
      ...InvoiceRef,
      ...CreditFields,
      creditInvoiceNo: CreditFields.creditInvoiceNo.describe(
        'Invoice number of the credit invoice to match, 1-50 characters',
      ),
      amount: z
        .number()
        .max(0, 'amount must be 0 or negative')
        .multipleOf(0.01, 'amount must have at most 2 decimals')
        .describe('Amount to match, 0 or negative, at most 2 decimals'),
    })
    .refine(exactlyOneRef, EXACTLY_ONE_REF)
    .refine(...pastPaidDateRule(now));

const UNREADABLE = `The match was accepted, but the API answer could not be read. Do not send it again. ${BALANCE_NOTE}`;

export function registerMatchCreditInvoice(
  server: McpServer,
  { client, revealPii, logger = noopLogger, toolLog, now = Date.now }: Deps,
): void {
  server.registerTool(
    'match_credit_invoice',
    {
      title: 'Match credit invoice',
      description:
        "Match an existing credit invoice against a debit invoice, by UUID (id) or invoice number (number) of the debit invoice; pass exactly one. amount is 0 or negative, and its absolute value must not exceed either invoice's remaining amount. Both invoices must belong to the same customer. Nothing is sent to the end customer. This cannot be undone with these tools. If the outcome is unclear, an unchanged balance is not proof that it failed, so do not send it again. Returns the credit invoice id. " +
        `${BALANCE_NOTE} ` +
        FEE_WAIVER_WARNING +
        REDACTION_NOTE,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true,
      },
      inputSchema: inputSchema(now),
    },
    withToolLogging(
      logger,
      'match_credit_invoice',
      async ({ id, number, ...body }) => {
        try {
          const creditInvoiceId = await client.post(
            `${invoicePath({ id, number })}/match-credit-invoice`,
            body,
          );
          if (typeof creditInvoiceId !== 'string') return ok(UNREADABLE);
          const result = {
            matched: true,
            invoice: id ?? number,
            creditInvoiceNo: body.creditInvoiceNo,
            amount: body.amount,
            creditInvoiceId,
            note: BALANCE_NOTE,
          };
          return ok(present(result, revealPii));
        } catch (err) {
          if (isUnreadableSuccess(err)) return ok(UNREADABLE);
          return fail(errorText(err) + (isUncertainOutcome(err) ? MAY_BE_RECORDED : ''));
        }
      },
      toolLog,
    ),
  );
}
