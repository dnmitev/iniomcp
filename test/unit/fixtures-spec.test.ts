import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Schema = {
  $ref?: string;
  type?: string;
  enum?: unknown[];
  properties?: Record<string, Schema>;
  items?: Schema;
  anyOf?: Schema[];
  oneOf?: Schema[];
  allOf?: Schema[];
};
type Deviation = { reason: string; issue: string; at: string[] };
type Response = { content: Record<string, { schema: Schema }> };
type Spec = {
  paths: Record<string, { get: { responses: Record<string, Response> } }>;
  components: { schemas: Record<string, Schema> };
};

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const spec: Spec = JSON.parse(read('../../openapi/inio.json'));

/** Schema of `result` in the 200 answer of a GET. */
function resultOf(path: string): Schema {
  const schema =
    spec.paths[path]?.get.responses['200']?.content['application/json']?.schema.properties?.result;
  if (!schema) throw new Error(`No GET 200 result schema for ${path}`);
  return schema;
}

function deref(schema: Schema): Schema {
  if (!schema.$ref) return schema;
  const target = spec.components.schemas[schema.$ref.split('/').pop() ?? ''];
  if (!target) throw new Error(`Unknown $ref ${schema.$ref}`);
  return deref(target);
}

function typeOf(value: unknown): string {
  return Array.isArray(value) ? 'array' : typeof value;
}

/** Keys, enum values and types of `value` that `schema` does not allow. Nulls and missing keys are not reported. */
function mismatches(value: unknown, schema: Schema, path: string): string[] {
  const s = deref(schema);
  if (value === null) return [];
  const options = (s.anyOf ?? s.oneOf)?.map((o) => mismatches(value, o, path));
  if (options) return options.reduce((best, o) => (o.length < best.length ? o : best));
  if (s.allOf) {
    const parts = s.allOf.map(deref);
    if (!parts.some((p) => p.properties)) return parts.flatMap((p) => mismatches(value, p, path));
    const properties = Object.fromEntries(parts.flatMap((p) => Object.entries(p.properties ?? {})));
    return mismatches(value, { type: 'object', properties }, path);
  }
  const type = s.type === 'integer' ? 'number' : s.type;
  const wrongType =
    type && type !== typeOf(value) ? [`${path}: ${typeOf(value)}, not ${type}`] : [];
  if (Array.isArray(value)) {
    // Items are still compared when the spec describes the list as one object.
    const items = s.items ?? (s.properties ? s : {});
    return [...wrongType, ...value.flatMap((v) => mismatches(v, items, `${path}[]`))];
  }
  if (wrongType.length > 0) return wrongType;
  if (s.enum && !s.enum.includes(value)) return [`${path}: ${JSON.stringify(value)} not in enum`];
  const { properties } = s;
  if (typeof value !== 'object' || !properties) return [];
  return Object.entries(value).flatMap(([k, v]) => {
    const property = properties[k];
    return property ? mismatches(v, property, `${path}.${k}`) : [`${path}.${k}: not in spec`];
  });
}

/**
 * Where the API is known to differ from openapi/inio.json. Add an entry only after checking what the
 * API really returns; otherwise correct the fixture. An entry that no longer applies fails the test.
 */
const DEVIATIONS: Record<string, Deviation[]> = {
  invoice: [
    {
      reason: 'The API spells the key pdfURL; the spec says pdfUrl',
      issue: 'not in spec',
      at: ['pdfURL'],
    },
    {
      reason: 'Returned by the API, missing from the spec',
      issue: 'not in spec',
      at: [
        ...['type', 'kind', 'bankAccountId', 'bankType', 'paidAt', '_deletedIntentionally'],
        ...['initialBreakdown', 'reconciliationAmount'],
        ...[
          ...['id', 'invoiceId', 'debitItemId', 'initialAmount', 'amountsByCurrencies'],
          ...['totalAmount', 'VATAmount', 'calcData', 'metadata.calc', '_deletedIntentionally'],
          ...['createdAt', 'updatedAt', 'deletedAt'],
        ].map((k) => `invoiceItems[].${k}`),
      ],
    },
    {
      reason: 'Metadata is a free-form object in the API; the spec lists only some keys',
      issue: 'not in spec',
      at: [
        ...['creditInvoiceOriginalDescription', 'roundingAdjustment', 'scheduledPauseCurrentWait'],
        ...['currentEscalation', 'prevEscalation', 'lastEscalationDate'],
      ].map((k) => `metadata.${k}`),
    },
    {
      reason: 'Message data is a free-form object in the API; the spec lists only some keys',
      issue: 'not in spec',
      at: ['to', 'distributionChannel', 'snapshotStatus'].map(
        (k) => `histories[].messageData.${k}`,
      ),
    },
    {
      reason: 'The API returns a list of history entries; the spec describes a single entry',
      issue: 'array, not object',
      at: ['histories'],
    },
    {
      reason: 'The API returns one amount per part here; the spec has an amount per currency',
      issue: 'string, not object',
      at: ['capital', 'fee', 'interest', 'serviceFee', 'serviceInterest'].map(
        (k) => `currentBreakdown.${k}`,
      ),
    },
    {
      reason: 'The API converts this amount to a number for a single invoice',
      issue: 'number, not string',
      at: ['remainingAmount'],
    },
    {
      reason: 'The API returns decimals as strings',
      issue: 'string, not number',
      at: ['invoiceItems[].unitPrice', 'invoiceItems[].quantity'],
    },
  ],
  customer: [
    {
      reason: 'Returned by the API, missing from the spec',
      issue: 'not in spec',
      at: [
        ...['id', 'clientId', 'serviceLineId', 'customerTerritory', 'payerNumber'],
        ...['firstName', 'lastName', 'dateOfBirth', 'orgNo', 'orgNoCountryCode', 'glnNo'],
        ...['metadata.invoicing3StopUntilDate', 'createdAt', 'updatedAt', 'deletedAt'],
      ],
    },
  ],
  'retry-attempts': [
    {
      reason: 'Returned by the API, missing from the spec',
      issue: 'not in spec',
      at: ['successfulAttemptsCount'],
    },
  ],
};

const FIXTURES: Array<[name: string, schema: () => Schema]> = [
  ['invoice', () => resultOf('/invoices/{id}')],
  ['customer', () => resultOf('/customers/{id}')],
  ['pauses', () => resultOf('/customers/{id}/pauses')],
  ['retry-attempts', () => resultOf('/invoices/{id}/retry-attempts')],
  ['service-line', () => ({ $ref: '#/components/schemas/ServiceLine' })],
];

describe('fixtures follow openapi/inio.json', () => {
  it.each(FIXTURES)('%s', (name, schema) => {
    const fixture: unknown = JSON.parse(read(`../integration/fixtures/${name}.json`));
    const found = new Set(mismatches(fixture, schema(), name));
    const known = (DEVIATIONS[name] ?? []).flatMap((d) =>
      d.at.map((at) => `${name}.${at}: ${d.issue}`),
    );
    expect([...found].sort()).toEqual(known.sort());
  });
});
