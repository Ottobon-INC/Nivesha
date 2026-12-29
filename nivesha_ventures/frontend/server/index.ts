// Entry point: node --import ./server/loader.ts server/index.ts  (npm run agent-server)
// Not started automatically; existing dev servers are untouched.
import { createServer } from 'node:http';
import { describeConfig, loadConfig } from './config.ts';
import { AgentStore } from './db.ts';
import { createHandler } from './http.ts';

const cfg = loadConfig();
// The opt-in clarification migration is never applied to the default persistent development database.
if (cfg.applyMigrations && /agents\.dev\.db$/.test(cfg.dbPath)) throw new Error('AGENT_APPLY_MIGRATIONS refused for the default development database; set AGENT_DB_PATH to an isolated database');
const store = new AgentStore(cfg.dbPath, undefined, { applyMigrations: cfg.applyMigrations });
const server = createServer(createHandler({ cfg, store, fetchImpl: fetch }));

server.listen(cfg.port, '127.0.0.1', () => {
  console.log(`[agent-api] listening on http://127.0.0.1:${cfg.port}`, JSON.stringify(describeConfig(cfg)));
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.close(() => {
    store.close();
    process.exit(0);
  }));
}
