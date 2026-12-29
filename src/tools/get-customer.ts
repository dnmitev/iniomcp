import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { InioClient } from '../inio-client.ts';
import { noopLogger, type Logger } from '../logger.ts';
import { REDACTION_NOTE } from '../redact.ts';
import { CustomerRef, customerPath, readCustomer } from './customer-ref.ts';
import { errorText, EXACTLY_ONE_REF, exactlyOneRef, fail, ok, present } from './result.ts';
import { withToolLogging, type ToolLogOptions } from '../tool-logging.ts';

type Deps = {
  client: Pick<InioClient, 'get'>;
  revealPii: boolean;
  logger?: Pick<Logger, 'info'>;
  toolLog?: ToolLogOptions;
};

const Input = z
  .strictObject({
    ...CustomerRef,
    includeWorkflowSettings: z
      .boolean()
      .default(false)
      .describe(
        'Include workflowsSettings: how and when each stage (setup, invoicing1-4, paid, credit) is distributed (email, SMS, paper), escalation fees and timing, and which stages are enabled. Leave false unless the question is about these.',
      ),
  })
  .refine(exactlyOneRef, EXACTLY_ONE_REF);

const AnyObject = z.record(z.string(), z.unknown());

/** Copy of an object without workflowsSettings; non-objects (e.g. a null serviceLine) pass through. */
function withoutWorkflowSettings(value: unknown): unknown {
  const parsed = AnyObject.safeParse(value);
  if (!parsed.success) return value;
  const { workflowsSettings: _, ...rest } = parsed.data;
  return rest;
}

export function registerGetCustomer(
  server: McpServer,
  { client, revealPii, logger = noopLogger, toolLog }: Deps,
): void {
  server.registerTool(
    'get_customer',
    {
      title: 'Get customer',
      description:
        "Fetch one customer with its service line id and name and the pause in effect from the customer's own pauses (service-line pauses are not included), by UUID (id) or customer number (number); pass exactly one. " +
        REDACTION_NOTE,
      annotations: { readOnlyHint: true, openWorldHint: true },
      inputSchema: Input,
    },
    withToolLogging(
      logger,
      'get_customer',
      async ({ id, number, includeWorkflowSettings }) => {
        try {
          const path = customerPath({ id, number });
          const read = readCustomer(await client.get(path));
          if (!read) {
            return fail('UPSTREAM_ERROR: Unexpected customer payload from the Inio API.');
          }
          const { customer, serviceLine, effectivePause } = read;
          // workflowsSettings (on customer and service line) is large and rarely relevant; opt-in only.
          const result = includeWorkflowSettings
            ? { customer, serviceLine, effectivePause }
            : {
                customer: withoutWorkflowSettings(customer),
                serviceLine: withoutWorkflowSettings(serviceLine),
                effectivePause,
              };
          return ok(present(result, revealPii));
        } catch (err) {
          return fail(errorText(err));
        }
      },
      toolLog,
    ),
  );
}
