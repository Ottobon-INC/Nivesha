// Entry point: node --import ./server/loader.ts server/index.ts  (npm run agent-server)
// Not started automatically; existing dev servers are untouched.
import { createServer } from 'node:http';
import { describeConfig, loadConfig } from './config.ts';
import { AgentStore } from './db.ts';
import { createHandler } from './http.ts';

const cfg = loadConfig();
const store = new AgentStore(cfg.dbPath);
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
