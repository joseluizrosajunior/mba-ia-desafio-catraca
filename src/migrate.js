import { closePool, migrate } from './db.js';

try {
  await migrate();
  console.log('Migrations aplicadas.');
} finally {
  await closePool();
}
