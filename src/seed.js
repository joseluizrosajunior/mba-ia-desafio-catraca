import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { hashPassword } from './auth.js';
import { closePool, getPool, migrate } from './db.js';

// Contas da seed (documentadas no README). Organizador não se cadastra
// pelo produto; estas contas são a única origem de organizadores.
export const SEED_USERS = [
  {
    name: 'Organizadora A',
    email: 'organizadora@catraca.dev',
    password: 'Organiza@123',
    role: 'organizer',
  },
  {
    name: 'Organizador B',
    email: 'organizadorb@catraca.dev',
    password: 'Organiza@123',
    role: 'organizer',
  },
  {
    name: 'Participante',
    email: 'participante@catraca.dev',
    password: 'Participa@123',
    role: 'participant',
  },
];

// Idempotente: rodar de novo não duplica nem quebra; restaura nome,
// papel e senha das contas da seed.
export async function seed(pool = getPool()) {
  await migrate(pool);
  for (const user of SEED_USERS) {
    await pool.query(
      `INSERT INTO users (id, name, email, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO UPDATE
         SET name = EXCLUDED.name,
             password_hash = EXCLUDED.password_hash,
             role = EXCLUDED.role`,
      [randomUUID(), user.name, user.email, await hashPassword(user.password), user.role],
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await seed();
    console.log('Seed aplicada (organizador A, organizador B e participante).');
  } finally {
    await closePool();
  }
}
