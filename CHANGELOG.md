# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.8.0] - 2026-12-29

### Removed

- **Breaking:** `create_payment` no longer accepts `fullPayment`; `amount` is now required. The Inio API refused every payment without an amount. To pay an invoice in full, pass the `remainingAmount` that `get_invoice` shows.
- **Breaking:** `create_payment` no longer accepts `confirmFeeAutoRemoval`. It had no effect: Inio can waive the reminder fee whatever its value.
- **Breaking:** `create_payment` and `match_credit_invoice` no longer return `remainingAmount` and `paymentStatus`. Inio updates them in the background, so the values were usually the old ones. The result has a note to read them later with `get_invoice`.

### Fixed

- After a timeout or server error, `create_payment` and `match_credit_invoice` say that the payment or match may have been recorded, that an unchanged balance is not proof, and not to send it again. `create_payment` used to suggest comparing the balance, which could lead to a duplicate payment.
- The docs no longer say that every write is recorded as `inio-mcp` (payments, stage resets and credit invoices are not) or that the log never names a person (it does with OAuth sign-in).
- `get_invoice_retry_attempts` works with the corrected `successfulAttemptsCount` key in the API answer. It returned `UPSTREAM_ERROR` there before. The old spelling is still read.
- `get_customer` says what it returns: the service line id and name, and the pause from the customer's own pauses (service-line pauses are not included).
- `update_customer` no longer accepts `null` for `languageCode`; the API cannot clear it.
- Customer and invoice numbers containing `/` are rejected with a message that points to the id, because the API cannot look them up by number. `create_customer` and `create_payment` still accept them.
- Due-date and stop-until changes are recorded as `inio-mcp` in Inio's audit fields.
- Stopping the HTTP server no longer cuts running calls after half a second. They get up to 20 seconds to finish and answer; an idle server still exits at once, and a second signal exits immediately. With Docker, use `docker stop -t 30`.
- `get_invoice_retry_attempts`, `reset_invoice_stage`, `create_credit_invoice` and `update_invoice_due_date` no longer discard the whole API answer when a key that is only shown is missing.

### Changed

- `create_credit_invoice` no longer offers `sms` as `distributionMethod`; credit invoices can be sent by email, paper or EDI.
- `update_invoice_stop_until_dates` no longer offers `collection1` to `collection5`; those dates have no effect in Inio.
- `create_payment`, `create_credit_invoice` and `match_credit_invoice` warn that a `paidDate` before a reminder fee was added can waive that fee, which cannot be undone, so the user must agree first. For a past `paidDate`, `create_payment` also says that less than the requested amount may have been booked, or, when the payment is refused, that the fee may already have been waived.
- `create_payment` warns that an amount above the remaining balance may be booked as an overpayment, which no tool can undo.
- `update_customer_pause` says that a new `startAt` must be tomorrow or later (UTC).
- The log says more about failures: `tool call` lines of failed calls have the error `code`, failed token requests and unreadable API answers log a `warn` line with the `cause`, and write calls log a `tool call started` line before they run.

### Security

- The delivery recipient (`to`) in the invoice history is redacted for consumers and unknown customer types. For SMS and paper it holds a phone number or a postal address, which `get_invoice` returned in clear. `message` and `einvFallback` are redacted too, because they may hold text about a person.
- `firstName`, `lastName` and `dateOfBirth` are redacted for consumers and unknown customer types, also in per-field error messages.
- Email addresses with non-ASCII letters (`a@företag.se`, `jörgen.ström@example.se`) are redacted inside text. They were missed or only partly hidden.
- A very long text without spaces no longer blocks the server while it is searched for email addresses.

## [0.7.1] - 2026-12-10

### Fixed

- `get_customer` works with the flat single-customer answer the Inio API now returns (the customer's fields with `serviceLineId`, `serviceLineName` and `effectivePause`, without `externalCustomer` or a `serviceLine` object). It returned `UPSTREAM_ERROR` there before. The old answer is still read, for environments that have not moved yet; with the new one the output has no `serviceLine` object.
- `get_invoice` reads the customer type from the flat answer too, so business invoices are no longer redacted with the consumer rules.

### Changed

- `openapi/inio.json` regenerated from the current Inio public API docs.

## [0.7.0] - 2026-11-03

### Added

- OAuth sign-in for the hosted server, so Claude on the web, the Claude Desktop connectors and the Claude mobile apps can use it with each person's own account. Set `MCP_OAUTH_ISSUER` and `MCP_PUBLIC_URL` (and optionally `MCP_OAUTH_AUDIENCE`): the server publishes Protected Resource Metadata (RFC 9728), answers `401` with a `resource_metadata` pointer, and accepts access tokens from that OpenID Connect provider (signature, issuer, audience and expiry checked). The shared `MCP_AUTH_TOKEN` keeps working next to it and becomes optional.
- Tool-call and write log lines name the signed-in user (`user: { sub, name }`).
- Helm chart values `oauth.issuer`, `oauth.publicUrl` and `oauth.audience`; the Ingress and HTTPRoute also route the sign-in metadata path.
- Guides: [Sign-in with OAuth](docs/hosting.md#sign-in-with-oauth) (provider checklist, troubleshooting), [Claude on the web, Desktop and mobile](docs/setup/claude-web.md) and [Self-hosting for Inio clients](docs/self-hosting.md).

## [0.6.0] - 2026-11-03

### Added

- HTTP mode answers `GET /healthz` with `ok` without a token and without calling the Inio API, so probes can tell a hung process from a running one.
- Helm chart: a PodDisruptionBudget (`maxUnavailable: 1`, on by default), soft topology spread across nodes and zones (on by default) and an optional CPU HorizontalPodAutoscaler (`autoscaling.enabled`).

### Changed

- Helm chart probes call `GET /healthz` instead of checking the TCP port. The chart now needs an image with `/healthz` (this release or later): do not pin an older `image.tag` or `image.digest` with it.

## [0.5.0] - 2026-11-02

### Added

- Redaction by customer type. Business customers (`customerType` `B`) are returned in full except invoice links and SSNs; consumers (`C`) and unknown types keep the earlier redaction plus customer name, city and `yourReference`. `get_invoice` looks up the invoice's customer to pick the rules (cached; consumer rules if the lookup fails).
- `INIO_WRITE_TOOLS`: register only the listed write tools (needs `INIO_ALLOW_WRITES=true`).
- `INIO_MAX_PAYMENT_AMOUNT`: cap a single `create_payment`; a full payment first reads the invoice's remaining amount.
- Write calls are logged with `write: true`, the identifiers they changed and the outcome, plus the MCP client app where the protocol provides it. The startup line lists the registered write tools and the payment limit.
- HTTP mode logs requests with a missing or wrong token at `warn` (at most once a minute, with a count of the ones held back) and MCP transport errors.
- Helm chart, published as `oci://ghcr.io/dnmitev/charts/inio-mcp`: two hardened replicas, secrets from an existing Secret, an optional ingress-nginx Ingress and/or Gateway API HTTPRoute.
- Setup guides per client (Claude Desktop, Claude Code, VS Code, Cursor), a hosting guide with Kubernetes and ArgoCD examples, usage examples and a troubleshooting table.

### Changed

- Redaction rules (see Added). The tool descriptions and README Data protection section list both sets of fields.
- Field-level error messages for `customerName`, `city` and `yourReference` are hidden, like other personal fields.
- Four write tools say what happens afterwards (pause cancel, stop-until clear, customer contact change, stage reset).
- `create_customer_pause` names the customer to check when a pause was accepted but the answer could not be read.
- The README is now an overview; client setup moved to `docs/setup/`.

### Security

- GitHub Actions are pinned by commit SHA.
- The release image is started and checked over HTTP before it is pushed.
- Release tags and `main` are protected against moves and deletion.

## [0.4.0] - 2026-10-30

### Security

- In HTTP mode the bearer token and path are checked before the request body is read: a request without a valid token gets 401 (or 404 on another path) and its body is never buffered. Before, an unauthenticated client could make the server buffer up to 4 MB per request.
- Authenticated HTTP request bodies are capped at 256 KiB (was 4 MB); larger requests get 413. MCP requests are a few KiB, so no client should notice, but check if you send unusually large tool arguments.
- A malformed request target in HTTP mode now gets 404 instead of an error.

### Changed

- Write tools never report an accepted write as failed. If the Inio API accepts a write but its answer cannot be read, the tool returns success with a note to check before retrying.
- A write that gets a server error (HTTP 5xx) now says the change may or may not have been applied and to check before retrying, as timeouts and network errors already did. `create_payment` and `create_customer` add where to check.
- Tool descriptions state exactly which fields are redacted and which are not (names, city, organisation and VAT numbers, references and free text are not), instead of "personal data is redacted".
- In HTTP mode the server logs a warning at startup when it listens on a non-loopback address (the Docker image does, on `0.0.0.0`).
- On shutdown in HTTP mode, in-flight requests get up to 500 ms to finish before connections are closed.

### Documentation

- New README sections: Data protection (what reaches your assistant's LLM provider, what is redacted, what is logged), Release model, and Pinning and verification.
- Every install example pins the version (`@dnmitev/inio-mcp@0.4.0`, `ghcr.io/dnmitev/inio-mcp:0.4.0`) and warns about plaintext secrets in client config files.

## [0.3.1] - 2026-10-30

### Fixed

- `create_customer` and `update_customer` reject distribution email addresses longer than 150 characters before calling the Inio API, as the API's own limit requires.

### Changed

- The Docker image description now says it serves stdio and HTTP.

## [0.3.0] - 2026-10-30

### Added

- Shared HTTP server: `MCP_TRANSPORT=http` serves Streamable HTTP on `/mcp` (`PORT`, default 3000; `HOST`, default 127.0.0.1). Every request needs `Authorization: Bearer <MCP_AUTH_TOKEN>`; the server refuses to start without a token of at least 32 characters. Browser requests from origins other than localhost or `MCP_ALLOWED_ORIGINS` get 403. All requests share one Inio access token.
- Docker image HTTP mode: `-e MCP_TRANSPORT=http -e MCP_AUTH_TOKEN -p 127.0.0.1:3000:3000`. The image binds `0.0.0.0` and exposes port 3000; stdio stays the default.
- In HTTP mode, SIGTERM and SIGINT close the server and exit cleanly, so `docker stop` returns at once.

### Changed

- `npm run dev` loads `.env`.

## [0.2.0] - 2026-10-29

### Added

- Opt-in write tools, registered only with `INIO_ALLOW_WRITES=true` and annotated as destructive: `create_customer_pause`, `update_customer_pause`, `cancel_customer_pause`, `update_invoice_due_date` (postpone only) and `update_invoice_stop_until_dates`. Writes are attributed to `inio-mcp` in Inio's audit fields.
- More opt-in write tools: `update_customer` (contact details and addresses only), `reset_invoice_stage` (no re-sending unless `redistribute: true`), `create_credit_invoice` (not sent to the end customer unless `distributionEnabled: true`) and `match_credit_invoice`.
- `create_payment` write tool for `direct_payment`, `good_will`, `bank` and `reminder_fee_waiver` payments. A full payment must be explicit (`fullPayment: true`). The client id comes from the access token. An accepted payment is never reported as failed, and uncertain outcomes say to check the invoice before retrying.
- `create_customer` write tool: one consumer (with SSN) or business (with orgNr and vatNo) per call, with the client id from the access token. A customerNo that already exists is rejected. With `INIO_ALLOW_WRITES=true` the server now has 18 tools.
- API validation errors list the affected fields; values of personal-data fields are redacted.

### Known limitations

- Not available: reversing a payment (the public API exposes no payment allocation ids) and creating invoices (they are sent to the end customer at once). Some assistants, Claude among them, decline to send an SSN, so consumer customers may need the Inio back office.

## [0.1.2] - 2026-10-29

### Added

- Request timeout for every Inio API and token request: 30 s by default, set with `INIO_REQUEST_TIMEOUT_MS` (1000–600000). A timeout returns `TIMEOUT: The Inio API did not respond within <n> s.` instead of leaving the tool call waiting.

### Changed

- Docker image runs on Node 26 LTS (`node:26.12-alpine`). The npm package still supports Node 24 and later; CI tests both.
- Release workflow on current versions of the GitHub and Docker actions; no npm cache in release jobs.

## [0.1.1] - 2026-10-29

First release built and published by the release workflow.

### Added

- npm provenance: the package is published from GitHub Actions through npm trusted publishing.
- Docker image `ghcr.io/dnmitev/inio-mcp` for linux/amd64 and linux/arm64, with provenance and SBOM attestations.

No changes to the tools since 0.1.0.

## [0.1.0] - 2026-10-29

First public release. Read-only, stdio only. Published manually, without npm provenance.

### Added

- Seven read tools over the Inio REST API:
  - `list_customers`, `get_customer`
  - `list_customer_pauses`, `get_customer_pause`
  - `list_invoices`, `get_invoice` (`withInherited`, `includeWorkflowSettings`), `get_invoice_retry_attempts`
- OAuth2 client-credentials authentication with token caching and a single retry on 401.
- Personal data redacted by default (IBAN, SSN, emails, phone numbers, addresses), including the invoice links `digitalInvoiceURL` and `pdfURL`, which open the invoice without login, and email addresses in API error messages; `INIO_REVEAL_PII=true` disables it for tool data (emails in error messages stay redacted).
- Compact results: list tools return summary fields with `limit`/`offset` paging and `nextOffset`; detail tools drop empty values; `workflowsSettings` is opt-in.
- HTTP 429 handling: one retry honoring `Retry-After` (at most 5 s), then a `RATE_LIMITED` error.
- JSON logs on stderr with one `tool call` line per call, including `approxTokens`.

### Known limitations

- Invoice `status` filters are sent as repeated query keys, because the Inio API answers a single or comma-separated status with HTTP 500.
- Retry attempts support `limit` only; the Inio API ignores paging for this endpoint.
- `MCP_TRANSPORT=http` is not supported yet (added in 0.3.0).
