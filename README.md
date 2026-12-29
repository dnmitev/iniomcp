# inio-mcp

Model Context Protocol (MCP) server for the [Inio](https://inio.com) REST API. Connect AI assistants such as Claude, Cursor or VS Code to your own Inio data: customers, invoices, pauses, retry attempts and payments.

> **Status:** 0.8.0. Read-only by default, with opt-in write tools; stdio or a [shared HTTP server](https://github.com/dnmitev/iniomcp/blob/main/docs/hosting.md). Published as `@dnmitev/inio-mcp` until it moves to the `@inio` scope.

## Install

You need Node.js 24 or later and Inio API client credentials (OAuth2 client credentials for your Inio API realm).

```bash
export INIO_CLIENT_ID=...       # your Inio API client id
export INIO_CLIENT_SECRET=...   # your Inio API client secret
export INIO_AUTH_URL=...        # token endpoint (or realm issuer URL) of your Inio API realm
export INIO_URL=...             # Inio API gateway base URL, including /v1
npx -y @dnmitev/inio-mcp@0.8.0
```

| Variable                  | Required  | Default     | Purpose                                                                                                                                                                                                                                   |
| ------------------------- | --------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INIO_CLIENT_ID`          | yes       |             | API client id (OAuth2 client credentials)                                                                                                                                                                                                 |
| `INIO_CLIENT_SECRET`      | yes       |             | API client secret                                                                                                                                                                                                                         |
| `INIO_AUTH_URL`           | yes       |             | Token endpoint (or realm issuer URL)                                                                                                                                                                                                      |
| `INIO_URL`                | yes       |             | API base URL incl. `/v1`, must be `https`                                                                                                                                                                                                 |
| `INIO_REVEAL_PII`         | no        | `false`     | `true` turns off redaction of the fields listed in [Data protection](#data-protection) (both customer types)                                                                                                                              |
| `INIO_LOG_LEVEL`          | no        | `info`      | `fatal` … `trace`, or `silent`                                                                                                                                                                                                            |
| `INIO_REQUEST_TIMEOUT_MS` | no        | `30000`     | Timeout per Inio API or token request, 1000–600000 ms. A timeout returns `TIMEOUT` (reported in whole seconds, rounded up). One tool call can take up to about 5 × this value + 5 s if a token refresh and a rate-limit retry both happen |
| `MCP_TRANSPORT`           | no        | `stdio`     | `stdio`, or `http` for a shared server (see [hosting](https://github.com/dnmitev/iniomcp/blob/main/docs/hosting.md))                                                                                                                      |
| `MCP_AUTH_TOKEN`          | http only |             | Bearer token every HTTP request must send; at least 32 characters, no whitespace. Generate with `openssl rand -hex 32`                                                                                                                    |
| `PORT`                    | no        | `3000`      | HTTP port                                                                                                                                                                                                                                 |
| `HOST`                    | no        | `127.0.0.1` | HTTP bind address (`0.0.0.0` in the Docker image)                                                                                                                                                                                         |
| `MCP_ALLOWED_ORIGINS`     | no        |             | Comma-separated browser origins allowed besides localhost, e.g. `https://app.example.com`; matched by hostname                                                                                                                            |
| `INIO_ALLOW_WRITES`       | no        | `false`     | `true` registers the write tools (see below); off by default                                                                                                                                                                              |
| `INIO_WRITE_TOOLS`        | no        | all         | Comma-separated write tools to register, e.g. `create_customer_pause,cancel_customer_pause`; needs `INIO_ALLOW_WRITES=true`. Unknown names stop the server at start                                                                       |
| `INIO_MAX_PAYMENT_AMOUNT` | no        | none        | Largest amount `create_payment` may record in one call, in the invoice currency, e.g. `500`. A `{capital, fee}` amount counts as its sum                                                                                                  |

### Quick start (Claude Desktop)

Add this to `~/Library/Application Support/Claude/claude_desktop_config.json` (Windows: `%APPDATA%\Claude\claude_desktop_config.json`) and restart Claude Desktop:

```json
{
  "mcpServers": {
    "inio": {
      "command": "npx",
      "args": ["-y", "@dnmitev/inio-mcp@0.8.0"],
      "env": {
        "INIO_CLIENT_ID": "your-client-id",
        "INIO_CLIENT_SECRET": "your-client-secret",
        "INIO_AUTH_URL": "https://<your-keycloak>/realms/<realm>/protocol/openid-connect/token",
        "INIO_URL": "https://<your-inio-api-gateway>/v1"
      }
    }
  }
}
```

The file holds the client secret in plaintext; keep it readable only by you (`chmod 600`). Then ask, for example: "Which open invoices does customer C-1001 have?" More prompts: [examples](https://github.com/dnmitev/iniomcp/blob/main/docs/examples.md).

### Set up your client

Each guide covers running the server locally (npx), in Docker, and connecting to a hosted team server:

| Client         | Guide                                                                                                     |
| -------------- | --------------------------------------------------------------------------------------------------------- |
| Claude Desktop | [docs/setup/claude-desktop.md](https://github.com/dnmitev/iniomcp/blob/main/docs/setup/claude-desktop.md) |
| Claude Code    | [docs/setup/claude-code.md](https://github.com/dnmitev/iniomcp/blob/main/docs/setup/claude-code.md)       |
| VS Code        | [docs/setup/vscode.md](https://github.com/dnmitev/iniomcp/blob/main/docs/setup/vscode.md)                 |
| Cursor         | [docs/setup/cursor.md](https://github.com/dnmitev/iniomcp/blob/main/docs/setup/cursor.md)                 |

Claude on the web, Desktop and mobile can use a hosted server as a connector, with your own sign-in and nothing installed: [docs/setup/claude-web.md](https://github.com/dnmitev/iniomcp/blob/main/docs/setup/claude-web.md).

To run one server for your whole team, see [Hosting a shared server](https://github.com/dnmitev/iniomcp/blob/main/docs/hosting.md).

Inio clients who want to run it in their own cloud or agent platform, with their own Inio API credentials: [Self-hosting for Inio clients](https://github.com/dnmitev/iniomcp/blob/main/docs/self-hosting.md).

### Pinning and verification

The examples pin version 0.8.0. Change the version on purpose when you upgrade; do not drop it. The pin covers the package itself: npx still resolves its dependencies within their declared ranges on each fresh install.

- **npm:** the package is published with npm provenance. The Provenance section on the package's npmjs.com page shows the source repository and workflow that built it; `npm view @dnmitev/inio-mcp@0.8.0 dist.attestations` gives the URL of the attestation bundle that records them. `npm audit signatures`, run in a project that installed the package (for example `npm init -y && npm i --ignore-scripts @dnmitev/inio-mcp@0.8.0 && npm audit signatures`), checks the registry signatures and provenance attestations of everything installed.
- **Docker:** look up the digest with `docker buildx imagetools inspect ghcr.io/dnmitev/inio-mcp:0.8.0` and use `ghcr.io/dnmitev/inio-mcp@sha256:<digest>`. Pinning the digest stops the tag from changing under you; it does not by itself prove who built the image.

## Tools

These tools are read-only. Results are compacted (empty values dropped). Redaction depends on the customer type: business customers (`B`) have only invoice links and SSNs redacted; consumers (`C`) and unknown types also have contact details, address, city, name, date of birth, references, SSNs and bank details redacted. `INIO_REVEAL_PII=true` turns it off. See [Data protection](#data-protection) for the exact lists.

| Tool                         | Purpose                                                                                                                                             |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_customers`             | Customer summaries, filtered by customer number, direct debit or service line, with sort and paging                                                 |
| `get_customer`               | One customer with its service line id and name and the pause from its own pauses (service-line pauses are not included), by UUID or customer number |
| `get_customer_pause`         | One customer pause by customer UUID and pause UUID                                                                                                  |
| `list_customer_pauses`       | Pauses of a customer, optionally filtered by status                                                                                                 |
| `list_invoices`              | Invoice summaries, filtered by invoice number, customer, status or payment status, with sort and paging                                             |
| `get_invoice`                | One invoice by UUID or invoice number                                                                                                               |
| `get_invoice_retry_attempts` | Direct-debit retry attempts of an invoice, with failed and successful counts and direct-debit eligibility                                           |

Options on the detail tools:

- `get_invoice` takes `withInherited` to add inherited values (IBAN, bank, effective pause). With an invoice number this makes two API calls.
- `get_invoice` and `get_customer` take `includeWorkflowSettings` to add `workflowsSettings` (distribution method, escalation fees and timing, enabled stages). It is large, so it is off by default.

If the Inio API rate-limits a request (HTTP 429), the server waits for `Retry-After` (at most 5 s) and retries once; a second 429 is returned as `RATE_LIMITED`.

## Write tools (opt-in)

Write tools are registered only when the server runs with `INIO_ALLOW_WRITES=true`. They are marked as destructive, so MCP clients can ask you to confirm each call (Claude Desktop does unless you allow the tool permanently). Inio's audit fields show `inio-mcp` for pause, due-date and stop-until changes. Payments, stage resets and credit invoices (created or matched) are recorded under another name. Give the server its own Inio API client, so its writes are not mixed up with those of another integration. The Inio API has no roles for API clients: with writes enabled, anything these tools can do is allowed for your credentials. To narrow it, list only the tools you need in `INIO_WRITE_TOOLS` and cap payments with `INIO_MAX_PAYMENT_AMOUNT`.

Do not permanently allow (auto-approve) write tools in your client. The confirmation step is where you catch a wrong amount, customer or date before it reaches Inio.

| Tool                              | What it changes                                                                                                                                                                                                                                                                                    | Undo                                                                     |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `create_customer_pause`           | Pauses reminders and/or debt-collection transfers for a customer from a future date                                                                                                                                                                                                                | Cancel the pause                                                         |
| `update_customer_pause`           | Changes a pause's dates or scope (active pauses: end date only)                                                                                                                                                                                                                                    | Update it again                                                          |
| `cancel_customer_pause`           | Cancels a scheduled or active pause                                                                                                                                                                                                                                                                | **Cannot be undone**; create a new one                                   |
| `update_invoice_due_date`         | Postpones an invoice's due date; sends the `invoiceDueDatePostponed` webhook to your systems                                                                                                                                                                                                       | **Cannot be undone** (postpone only)                                     |
| `update_invoice_stop_until_dates` | Sets or clears the dates until which reminders and the transfer to debt collection are held back (needs the stop-until feature)                                                                                                                                                                    | Set it again or clear it (null); the previous date is not kept           |
| `update_customer`                 | Changes a customer's name, distribution emails, mobile number, language or addresses (null clears a field, except name and language). No SSN, org or VAT number                                                                                                                                    | Update it again; the previous values are not kept                        |
| `reset_invoice_stage`             | Moves an invoice back to `invoiced` (new due date) or `reminded`; may waive outstanding fees. Re-sends to the end customer only with `redistribute: true`                                                                                                                                          | **Cannot be undone**                                                     |
| `create_credit_invoice`           | Credits items of an invoice with a new credit invoice. Sent to the end customer only with `distributionEnabled: true`. A `paidDate` before a reminder fee was added can waive that fee                                                                                                             | **Cannot be undone**                                                     |
| `match_credit_invoice`            | Matches an existing credit invoice against an invoice, lowering its remaining amount. A `paidDate` before a reminder fee was added can waive that fee                                                                                                                                              | **Cannot be undone**                                                     |
| `create_payment`                  | Records one payment against an invoice: `direct_payment`, `good_will`, `bank` or `reminder_fee_waiver`. `amount` is required. Each call records a new payment. A `paidDate` before a reminder fee was added can waive that fee                                                                     | **Cannot be undone**                                                     |
| `create_customer`                 | Creates one customer (consumer `C` with SSN, or business `B` with orgNr and vatNo). Database only; nothing is sent to the customer. Some assistants (Claude among them) decline to send an SSN, so create consumers in the back office if yours does. A customerNo that already exists is rejected | Update it with `update_customer`; **cannot be deleted** with these tools |

If a write times out, cannot reach the API or gets a server error (HTTP 5xx), the change may or may not have been applied, and the result says to check the current state of the customer or invoice first. If the API accepts a write but its answer cannot be read, the tool reports success with a note to check the customer or invoice; do not send it again.

`create_payment` and `match_credit_invoice` do not return the new balance: Inio updates it in the background, usually within about 10 seconds, so read it later with `get_invoice`. When the outcome of one of these two is unclear, an unchanged balance is not proof that nothing was recorded. Do not send it again: wait, check the invoice, then confirm in the Inio back office.

Not available: reversing a payment (the public API does not expose the payment allocation ids that reversal needs) and creating invoices (creating one sends it to the end customer at once). Use the Inio back office for these.

## Logs

The server writes JSON log lines to stderr (stdout carries the MCP protocol). Claude Desktop saves them to `~/Library/Logs/Claude/mcp-server-inio.log`. Each tool call logs its duration, outcome, error code (`code`, for example `NOT_FOUND`), approximate token cost (`approxTokens`) and the MCP client that called it (name and version, for example Claude Desktop; over HTTP only when the client sends it with each request). Write calls also log a `tool call started` line when they begin, and `write: true` and the identifiers they changed (`target`: customer, invoice, credit invoice or pause id or number); amounts, contact details and other arguments are not logged. A failed token request (`token request failed`) and an API answer that could not be read (`upstream error`) are logged at `warn` with a `cause`. The startup line lists the registered write tools and the payment limit. Set `INIO_LOG_LEVEL=debug` to also see every API call and token refresh. Secrets and tokens are never logged.

## Troubleshooting

| Symptom                                                                       | Cause and fix                                                                                                                                                              |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The server exits at start with `INIO_… is required` or `must be an https URL` | A variable is missing or wrong; the message lists every problem. `INIO_URL` must include `/v1`                                                                             |
| A tool returns `Authentication failed (HTTP 401 …)`                           | Wrong `INIO_CLIENT_ID` or `INIO_CLIENT_SECRET`, or `INIO_AUTH_URL` points to the wrong realm                                                                               |
| A tool returns `UNAUTHORIZED`                                                 | The API rejected the token: the realm in `INIO_AUTH_URL` does not belong to the API at `INIO_URL`                                                                          |
| A tool returns `NETWORK_ERROR` (cannot reach the Inio API)                    | `INIO_URL` is wrong or not reachable from where the server runs                                                                                                            |
| Hosted server answers 401                                                     | The `Authorization: Bearer <token>` header is missing or the token is wrong                                                                                                |
| Hosted server answers 403                                                     | A browser-based client's origin is not allowed; the admin adds it to `MCP_ALLOWED_ORIGINS`                                                                                 |
| A tool returns `TIMEOUT`                                                      | The Inio API did not answer within `INIO_REQUEST_TIMEOUT_MS` (30 s by default); try again or raise it. After a write, check first (see [Write tools](#write-tools-opt-in)) |
| A tool returns `RATE_LIMITED`                                                 | The Inio API rate limit was hit twice in a row; wait and try again                                                                                                         |
| Some fields show `[redacted]`                                                 | Personal data of consumers is hidden by default; see [Data protection](#data-protection)                                                                                   |

## Data protection

What the server redacts from tool results (unless `INIO_REVEAL_PII=true`) depends on the customer type (`customerType`). Each object in a result uses its own type; an object without one (an invoice, a pause) follows the object it sits in.

**Business customers (`B`).** Company and contact details are business data, often public, so only the invoice links (anyone holding the link can open the invoice) and a personal identity number (a sole trader's SSN) are redacted:

<!-- redacted-fields:business -->

- `pdfURL`, `digitalInvoiceURL`, `ssn`

<!-- /redacted-fields:business -->

**Consumers (`C`) and unknown types.** A private person's details are personal data:

<!-- redacted-fields:consumer -->

- any field whose name contains `email` (e.g. `distributionEmailAddress`), and email addresses inside any text
- any field whose name contains `phone` (e.g. `mobilePhoneNo`)
- address lines: `addressLine`, `addressLine1`, `addressLine2`, …
- `zipCode`, `city`
- `customerName`, `firstName`, `lastName`, `yourReference`
- `dateOfBirth`
- in the invoice history: `to` (the delivery recipient: email address, phone number or postal address), `message` and `einvFallback`
- `ssn`
- `iban`, `bankAccount`, `accountNumber`
- invoice links: `pdfURL`, `digitalInvoiceURL`

<!-- /redacted-fields:consumer -->

Invoices carry no customer type, so `get_invoice` looks up the invoice's customer once (cached until the server restarts, so a customer whose type changes keeps the old rules until then) and uses consumer rules if that lookup fails. Invoices returned by write tools always use consumer rules.

Error messages always hide email addresses, and the per-field error messages for the consumer fields listed above (for both customer types), even with `INIO_REVEAL_PII=true`. Other error text is returned as the API gives it. Everything else is returned as the API gives it, including organisation and VAT numbers, notes and other free text, invoice descriptions, amounts and invoice stages.

- Tool results go to the LLM provider behind your assistant (for example Anthropic for Claude, or the model provider you chose in Cursor or VS Code). Your organisation needs a data processing agreement with that provider that covers your customers' data.
- Arguments of write tools, such as the SSN, contact details and addresses in `create_customer` and `update_customer`, are in your prompt and in the tool call. They reach the provider whatever `INIO_REVEAL_PII` says.
- The server stores nothing. It keeps the Inio access token in memory only.
- Logs (stderr) contain tool names, durations and outcomes. Failed API calls are logged with their path, which can include a customer or invoice number or id; at `debug` level every API call is. Logs never contain tokens, secrets or tool results.

## Release model

inio-mcp has a single maintainer. Releases are published only by the GitHub Actions release workflow, from version tags: it publishes to npm with provenance and pushes the image to GHCR. See [Pinning and verification](#pinning-and-verification) for how to check a release. The package moves to the `@inio` scope and the company GitHub organisation later; the README will say when.

## Development

To run from source, clone the repository, run `npm ci && npm run build`, and point your client at `node /absolute/path/to/iniomcp/dist/index.js`.

| Command                                            | Purpose                                                                                                                                                                                                                                                                                |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                      | Run the server from source with Node's watch mode                                                                                                                                                                                                                                      |
| `npm run inspect`                                  | Open the server in the MCP Inspector                                                                                                                                                                                                                                                   |
| `npm test`                                         | Unit tests                                                                                                                                                                                                                                                                             |
| `npm run test:integration`                         | Builds, then tests the built server against a Keycloak container and a fake Inio API (needs Docker)                                                                                                                                                                                    |
| `npm run test:package`                             | Packs the npm package, installs it into a temp project and checks the installed server                                                                                                                                                                                                 |
| `npm run test:live`                                | Opt-in tests against a real Inio environment: set `INIO_LIVE=1` and the `INIO_*` variables (or a local `.env`)                                                                                                                                                                         |
| `npm run smoke:writes -- <customerNo> [invoiceNo]` | Live check of the write tools for a customer (and invoice) you name: renames the customer and restores the name, creates, updates and cancels a pause 30–45 days ahead, sets and clears a stop-until date. Changes data; never postpones a due date, resets a stage or creates credits |
| `npm run mutation`                                 | Mutation testing (Stryker)                                                                                                                                                                                                                                                             |
| `MUTATE=src/http.ts npm run mutation -- --force`   | Mutation testing for selected files only (comma-separated)                                                                                                                                                                                                                             |
| `npm run lint` / `npm run typecheck`               | oxlint (type-aware) + Prettier / TypeScript 7                                                                                                                                                                                                                                          |

## License

[Apache License 2.0](LICENSE). The license covers this source code only. It does not grant access to the Inio API; you need your own Inio API credentials.
