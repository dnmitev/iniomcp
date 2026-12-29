# Hosting a shared server

One server can serve a whole team over Streamable HTTP. It holds the Inio client credentials; team members only get an MCP token and connect with the "Hosted" setup in their [client guide](https://github.com/dnmitev/iniomcp#set-up-your-client). Running it for your own company as an Inio client? Start with [Self-hosting for Inio clients](self-hosting.md).

## Local or hosted?

|                        | Local (npx or Docker per user)          | Hosted (one server for the team) |
| ---------------------- | --------------------------------------- | -------------------------------- |
| Inio credentials       | Every user has the client id and secret | Only the server has them         |
| What users get         | Full credentials                        | One shared MCP token             |
| Settings (writes, PII) | Each user chooses                       | The admin chooses, for everyone  |
| Runs where             | Each user's machine                     | A server or cluster behind TLS   |
| Good for               | One person, trying it out               | A team on one Inio tenant        |

## Run the server

Every request to `/mcp` must send `Authorization: Bearer <MCP_AUTH_TOKEN>`, otherwise it gets 401. Browser requests from origins other than localhost (or `MCP_ALLOWED_ORIGINS`) get 403. From 0.6.0, `GET /healthz` needs no token and returns `ok` for load balancer and Kubernetes probes; it never calls the Inio API. Every other path gets 404.

Start it with npx:

```bash
export MCP_AUTH_TOKEN=$(openssl rand -hex 32)   # share this with your team
MCP_TRANSPORT=http npx -y @dnmitev/inio-mcp@0.7.1   # plus the four INIO_* variables
```

Or with Docker (the image listens on `0.0.0.0:3000` in HTTP mode):

```bash
docker run -d --name inio-mcp -p 127.0.0.1:3000:3000 \
  -e MCP_TRANSPORT=http -e MCP_AUTH_TOKEN \
  -e INIO_CLIENT_ID -e INIO_CLIENT_SECRET -e INIO_AUTH_URL -e INIO_URL \
  ghcr.io/dnmitev/inio-mcp:0.7.1
```

### Stopping and restarting

On `SIGTERM` or `SIGINT` the server stops taking connections and gives running calls up to 20 seconds to finish, so a payment in progress still gets its answer. An idle server exits at once. A second signal, sent more than half a second after the first, exits immediately without waiting.

- Docker waits only 10 seconds by default. Stop the container with `docker stop -t 30 inio-mcp` (`stop_grace_period: 30s` in Compose).
- In Kubernetes the chart's `terminationGracePeriodSeconds` of 30 covers the 5-second `preStopSleepSeconds` and the wait. If you raise the sleep, raise the grace period by the same amount.
- A call that takes longer is cut, and a call whose client has already disconnected is not waited for. Every write logs a `tool call started` line; one without a matching `tool call` line may still have been carried out, so check it in Inio before repeating it.

## Connect users

Give each user the URL (for example `https://mcp.example.com/mcp`) and the token over a secure channel. The "Hosted" section of each client guide shows the setup: [Claude Desktop](setup/claude-desktop.md#hosted), [Claude Code](setup/claude-code.md#hosted), [VS Code](setup/vscode.md#hosted), [Cursor](setup/cursor.md#hosted).

## Sign-in with OAuth

Claude on the web, the Claude Desktop connectors and the Claude mobile apps can only reach a server through OAuth sign-in: personal plans have no field for a fixed token. With OAuth turned on, each person signs in with their own account at your OpenID Connect provider (for example Keycloak), and the server checks the access token Claude sends. The shared token keeps working next to it for Claude Code, VS Code, Cursor and Claude Desktop with mcp-remote.

The server is only the protected resource. It does not issue tokens; your provider does.

### Server settings

| Variable                         | Purpose                                                                                                                                  |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `MCP_OAUTH_ISSUER`               | Turns OAuth on. The provider's issuer URL, for example `https://idp.example.com/realms/mcp` (https; http only for localhost)             |
| `MCP_PUBLIC_URL`                 | Required with the issuer. The URL users enter in Claude, ending in `/mcp`, for example `https://mcp.example.com/mcp`                     |
| `MCP_OAUTH_AUDIENCE`             | Optional. The `aud` value your provider puts in access tokens. Default: `MCP_PUBLIC_URL`                                                 |
| `MCP_OAUTH_ALLOW_UNTYPED_TOKENS` | Optional, default `false`. Set `true` for providers whose access tokens carry no type marker (for example Microsoft Entra ID); see below |
| `MCP_AUTH_TOKEN`                 | Optional once OAuth is on; set it to keep the shared token for header-based clients                                                      |

With OAuth on, the server:

- serves its sign-in metadata ([RFC 9728](https://www.rfc-editor.org/rfc/rfc9728)) without a token at `/.well-known/oauth-protected-resource/mcp` (and `/.well-known/oauth-protected-resource`), naming your issuer;
- answers requests without a valid token with `401` and `WWW-Authenticate: Bearer resource_metadata="…"`, which is how Claude finds where to send the user;
- reads your provider's `/.well-known/openid-configuration` once and checks each access token's signature against its keys, plus issuer, audience and expiry. Only asymmetric algorithms such as RS256 and ES256 are accepted;
- accepts only tokens marked as access tokens: header `typ` of `at+jwt` ([RFC 9068](https://www.rfc-editor.org/rfc/rfc9068)) or a `typ` claim of `Bearer` (Keycloak). This keeps ID tokens from the same provider out. Some providers, such as Microsoft Entra ID, put no marker on access tokens. For them, set `MCP_OAUTH_ALLOW_UNTYPED_TOKENS=true`, and use an audience that ID tokens never carry, such as an Application ID URI (`api://…`), never the client ID. Tokens explicitly marked as something else (ID, refresh) are still refused;
- checks the shared token first, so header clients keep working even if the provider is down. If the provider is unreachable, sign-in users get `401` and the log shows one `token verification unavailable` line a minute.

Every tool call from a signed-in user is logged with `user: { sub, name }`, the token's subject and username. The username is often an email address. Nothing else from the token is logged.

### Provider checklist

Set up a client for Claude in your provider. Using Keycloak as the example (other providers have the same settings under other names):

1. **Realm:** use a realm for the people who should use the server, for example a dedicated `mcp` realm. Create their users there.
2. **Client:**
   - make it public (no client secret);
   - turn on **Standard flow** (authorization code) and nothing else;
   - set **PKCE** to `S256`;
   - add exactly this redirect URI: `https://claude.ai/api/mcp/auth_callback`.

   Claude on the web, Desktop and mobile all use that redirect.

3. **Audience:**
   - add an audience mapper to the client that puts your `MCP_OAUTH_AUDIENCE` (by default your `MCP_PUBLIC_URL`) into the access token's `aud`, for example an "Audience" mapper with **Included Custom Audience**;
   - tokens without it get `401`.
4. **Scopes:**
   - Claude always asks for `offline_access`, because it is listed in the provider's discovery document. Make sure the client may use that scope, or sign-in fails with `invalid_scope`.
   - In Keycloak, users also need the `offline_access` role, and the client must allow it: either **Full scope allowed**, or a scope mapping for the role. Otherwise the code exchange fails with "Offline tokens not allowed".
5. **Refresh tokens:** turn on refresh-token rotation, Keycloak's **Revoke Refresh Token** with reuse `0`. Claude refreshes before the access token expires.
6. **Access:** allow only the people who should use the server.
   - The server accepts every account that can get a token with its audience, and all signed-in users get the same tools, including the write tools if they are on. It does not check roles, groups or scopes.
   - In Keycloak, use a dedicated realm with only these users. In a shared company directory, restrict the application to assigned users or groups. In Microsoft Entra ID that is **Enterprise applications** > your application > **Properties** > **Assignment required?** set to **Yes**, then **Users and groups**.
7. **Network:** Claude's servers call your provider (discovery, token) and this server from `160.79.104.0/21`. Do not block that range, and use a publicly trusted TLS certificate on both.

Then give users the server URL and the client ID, and point them to [the connector guide](setup/claude-web.md).

### Helm

```yaml
oauth:
  issuer: https://idp.example.com/realms/mcp
  # publicUrl defaults to https://<ingress.host>/mcp
  # audience defaults to publicUrl
```

With `oauth.issuer` set, the chart passes the variables above and also routes `/.well-known/oauth-protected-resource` through the Ingress and the HTTPRoute. The Secret's `MCP_AUTH_TOKEN` key becomes optional.

### Troubleshooting

| Symptom                                                         | Cause                                                                                                                              |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Claude says it cannot reach the server; no sign-in page appears | `/.well-known/oauth-protected-resource/mcp` is not routed to the server, or `MCP_PUBLIC_URL` differs from the URL the user entered |
| Sign-in returns `invalid_scope`                                 | The client cannot use the `offline_access` scope                                                                                   |
| "Offline tokens not allowed for the user or client"             | The user lacks the `offline_access` role, or the client does not allow it (full scope or a scope mapping)                          |
| Signed in, then `401` with `error="invalid_token"`              | The token's `aud` does not contain `MCP_OAUTH_AUDIENCE`, or the issuer differs from `MCP_OAUTH_ISSUER` (check the exact URL)       |
| `token verification unavailable` in the log                     | The server cannot fetch the provider's discovery or keys (DNS, TLS, firewall), or the provider answers with an error               |
| `403` for every request from Claude                             | The request carried an `Origin` that is not allowed; add it to `MCP_ALLOWED_ORIGINS` (`allowedOrigins` in the chart)               |

## Limit what the team can change

Everyone with the token gets the same tools. If the team only needs some writes, register only those and cap payments:

```bash
INIO_ALLOW_WRITES=true
INIO_WRITE_TOOLS=create_customer_pause,update_customer_pause,cancel_customer_pause
# INIO_MAX_PAYMENT_AMOUNT only matters if create_payment is in the list
INIO_MAX_PAYMENT_AMOUNT=500
```

## Kubernetes (Helm)

The chart in [`charts/inio-mcp`](../charts/inio-mcp/README.md) runs the server in HTTP mode with two replicas and a PodDisruptionBudget (optional CPU autoscaling), a read-only root filesystem, no Linux capabilities and a numeric non-root user. It is published as an OCI chart:

```bash
helm install inio-mcp oci://ghcr.io/dnmitev/charts/inio-mcp --version 0.7.1 -f values.yaml
```

### Secret

The chart reads `INIO_CLIENT_SECRET` and `MCP_AUTH_TOKEN` from an existing Secret. Create it by hand:

```bash
kubectl create secret generic inio-mcp \
  --from-literal=INIO_CLIENT_SECRET='<client secret>' \
  --from-literal=MCP_AUTH_TOKEN="$(openssl rand -hex 32)"
```

Or with External Secrets Operator, producing the same Secret name:

```yaml
apiVersion: external-secrets.io/v1
kind: ExternalSecret
metadata:
  name: inio-mcp
spec:
  secretStoreRef: { name: aws-secrets-manager, kind: ClusterSecretStore }
  target: { name: inio-mcp }
  data:
    - secretKey: INIO_CLIENT_SECRET
      remoteRef: { key: inio-mcp, property: client_secret }
    - secretKey: MCP_AUTH_TOKEN
      remoteRef: { key: inio-mcp, property: mcp_auth_token }
```

The chart does not own the Secret, so changing it does not restart the pods. Restart them (`kubectl rollout restart deploy/inio-mcp`) or use a tool such as Reloader.

### Values

With ingress-nginx:

```yaml
existingSecret: inio-mcp
inio:
  url: https://<your-inio-api-gateway>/v1
  authUrl: https://<your-keycloak>/realms/<realm>/protocol/openid-connect/token
  clientId: your-client-id
ingress:
  enabled: true
  className: nginx
  host: mcp.example.com
  tls:
    secretName: mcp-example-com-tls
  annotations:
    nginx.ingress.kubernetes.io/proxy-body-size: 256k
    nginx.ingress.kubernetes.io/proxy-read-timeout: '120'
    nginx.ingress.kubernetes.io/proxy-send-timeout: '120'
    nginx.ingress.kubernetes.io/proxy-buffering: 'off'
```

With Gateway API instead (or as well, during a migration; both point at the same Service):

```yaml
httpRoute:
  enabled: true
  parentRefs:
    - name: shared-gateway
      namespace: gateway-system
      sectionName: https
  hostnames: [mcp.example.com]
  timeouts:
    request: 120s
```

TLS ends at the Gateway listener. Route `timeouts` need Gateway API v1.1 or later CRDs; leave them out on older gateways. Gateway API has no standard field for body size or buffering; the server already caps bodies at 256 KiB and streams responses. `MCP_ALLOWED_ORIGINS` defaults to `https://` plus the configured hosts. Write tools, the allowlist and the payment limit are under `inio` (see the [chart README](../charts/inio-mcp/README.md)).

### ArgoCD

```yaml
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: inio-mcp
  namespace: argocd
spec:
  project: default
  source:
    repoURL: ghcr.io/dnmitev/charts
    chart: inio-mcp
    targetRevision: 0.7.1
    helm:
      valuesObject:
        existingSecret: inio-mcp
        # … the values above
  destination:
    server: https://kubernetes.default.svc
    namespace: inio-mcp
  syncPolicy:
    syncOptions: [CreateNamespace=true]
```

An OCI Helm source needs a repository entry in ArgoCD with `enableOCI: true` for `ghcr.io/dnmitev/charts` (the package is public, so no credentials). To upgrade, change `targetRevision`. On Argo CD 3.1 or later you can instead use native OCI: `repoURL: oci://ghcr.io/dnmitev/charts/inio-mcp` and no `chart` field.

## Security

- Put the server behind a reverse proxy that terminates TLS, and do not expose port 3000 directly. The server has no TLS of its own.
- One server serves one Inio tenant, with that tenant's credentials. Everyone holding the token has the same access, and `INIO_ALLOW_WRITES` and `INIO_REVEAL_PII` apply to all of them.
- With the shared token the server cannot tell people apart: write calls are logged with the tool, the identifiers changed and the outcome, but not with a person. Calls made with OAuth sign-in also log the user id and username. Over HTTP most clients today also do not identify their app on each request, so the log usually has no client name either (it does in local stdio setups). Inio's audit fields show `inio-mcp` for pause, due-date and stop-until changes. Payments, stage resets and credit invoices (created or matched) are recorded under another name. None of them name the person. Keep the team small or give each group its own server and token.
- Requests with a missing or wrong token are logged at `warn` with the connecting address, at most once a minute; the next such line says how many were held back in between. Behind a reverse proxy that address is the proxy's, so use the proxy's access log to find the real client.
- There is one token. To rotate it, change `MCP_AUTH_TOKEN` and restart the server.
- The token is checked before the request body is read; requests without a valid token get 401 and their body is never read. Authenticated requests larger than 256 KiB get 413.
- When `HOST` is not a loopback address (the Docker image uses `0.0.0.0`), the server logs a warning at startup: the token is then the only barrier, so keep the port behind the proxy.
