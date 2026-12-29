#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { pino } from 'pino';
import { isLoopbackHost, loadConfig, startupFields, type Config } from './config.ts';
import { createLogger } from './logger.ts';
import { startHttpServer } from './http.ts';
import { createServer, version } from './server.ts';

// The server waits up to 20 s for running calls. Kubernetes counts the chart's 5 s preStop sleep in its
// 30 s grace period, so the last resort must come before 25 s.
const HARD_EXIT_MS = 23_000;
// Ctrl-C under npx delivers the signal twice at once: from the terminal and forwarded by npm.
const SAME_SIGNAL_MS = 500;

// stdout is the MCP channel: everything else goes to stderr.
let config: Config | undefined;
try {
  config = loadConfig(process.env);
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
}

if (config) {
  const logger = createLogger(config.logLevel, pino.destination(2));
  const settings = startupFields(config);
  if (config.http) {
    const { http } = config;
    const { host, port } = http;
    const server = await startHttpServer({ ...config, http }, { logger });
    let stoppingSince: number | undefined;
    const exitNow = () => {
      logger.warn('shutdown cut short; running calls were not answered');
      logger.flush(() => process.exit(1));
    };
    const stop = () => {
      if (stoppingSince !== undefined) {
        if (performance.now() - stoppingSince > SAME_SIGNAL_MS) exitNow();
        return;
      }
      stoppingSince = performance.now();
      setTimeout(exitNow, HARD_EXIT_MS).unref();
      server
        .close()
        .then(() => {
          logger.info('server stopped');
          logger.flush(() => process.exit(0));
        })
        .catch((err: unknown) => {
          logger.error({ err }, 'shutdown failed');
          logger.flush(() => process.exit(1));
        });
    };
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
    if (!isLoopbackHost(host)) {
      logger.warn(
        { host },
        'listening on a non-loopback host; the bearer token is the only barrier',
      );
    }
    logger.info({ version, transport: 'http', host, port, ...settings }, 'server started');
  } else {
    await createServer(config, { logger }).connect(new StdioServerTransport());
    logger.info({ version, transport: 'stdio', ...settings }, 'server started');
  }
}
