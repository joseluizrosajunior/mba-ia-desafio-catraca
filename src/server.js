import { createApp } from './app.js';
import { config } from './config.js';
import { closePool, getPool, migrate } from './db.js';

const pool = getPool();
await migrate(pool);

const server = createApp(pool);
server.listen(config.port, config.host, () => {
  console.log(`Catraca em http://${config.host}:${config.port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(async () => {
      await closePool();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
