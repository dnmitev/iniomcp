import { z } from 'zod';
import { pathSegment } from '../inio-client.ts';

// Same rules get_customer applies before lookup: no control characters, and not a dot
// segment (pathSegment rejects "." and "..").
export const customerNumber = z
  .string()
  .min(1)
  .max(50)
  .regex(/^[^\p{Cc}]+$/u)
  .refine((value) => value !== '.' && value !== '..', 'Invalid path segment');

/** id/number fields to spread into a customer tool's input schema; pair with exactlyOneRef. */
export const CustomerRef = {
  id: z.uuid().optional().describe('Customer UUID'),
  // The by-number routes do not match a "/", even when it is percent-encoded.
  number: customerNumber
    .refine((value) => !value.includes('/'), {
      message:
        'Customer numbers containing "/" cannot be used here; pass the customer id from list_customers instead (list without the customerNo filter)',
    })
    .optional()
    .describe('Business customer number, e.g. C-1001'),
};

/** /customers/<id> or /customers/by-number/<number>, each segment encoded. */
export function customerPath({ id, number }: { id?: string; number?: string }): string {
  return id !== undefined
    ? `/customers/${pathSegment(id)}`
    : `/customers/by-number/${pathSegment(number ?? '')}`;
}

const AnyObject = z.record(z.string(), z.unknown());

export type CustomerRead = {
  customer: Record<string, unknown>;
  serviceLine?: unknown;
  effectivePause: unknown;
};

/**
 * The single-customer GET answer in either shape: the old
 * { externalCustomer, serviceLine, effectivePause }, or the flat one (AS-6562) with the
 * customer's own fields, serviceLineId/serviceLineName and effectivePause. Null for anything else.
 */
export function readCustomer(payload: unknown): CustomerRead | null {
  const parsed = AnyObject.safeParse(payload);
  if (!parsed.success) return null;
  if ('externalCustomer' in parsed.data) {
    const customer = AnyObject.safeParse(parsed.data.externalCustomer);
    if (!customer.success) return null;
    const { serviceLine, effectivePause } = parsed.data;
    return { customer: customer.data, serviceLine, effectivePause };
  }
  // ponytail: drop the old branch once AS-6562 is on every environment
  const { effectivePause, ...customer } = parsed.data;
  return typeof customer.customerNo === 'string' ? { customer, effectivePause } : null;
}
