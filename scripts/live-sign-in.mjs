// For the release and live workflows: can the live tests sign in? Writes `signed_in` to GITHUB_OUTPUT.
// Failing to get a token is a warning, not an error: credentials must never block a release.
import { appendFileSync } from 'node:fs';
import { createTokenProvider } from '../src/auth.ts';
import { loadConfig } from '../src/config.ts';

const { GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;

let reason;
try {
  await createTokenProvider(loadConfig(process.env)).getToken();
} catch (err) {
  // One line, and nothing the auth server sent except the HTTP status: the log is public.
  reason = err.message.replace(/(HTTP \d+):.*$/s, '$1).').replace(/\s+/g, ' ');
}

if (reason) {
  const text = `live tests SKIPPED: could not sign in. ${reason}`;
  console.log(`::warning::${text}`);
  appendFileSync(GITHUB_STEP_SUMMARY, `${text}\n`);
} else {
  console.log('Signed in; running the live tests.');
}
appendFileSync(GITHUB_OUTPUT, `signed_in=${!reason}\n`);
