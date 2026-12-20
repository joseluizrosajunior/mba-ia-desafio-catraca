import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
export const STATE_DIR = join(ROOT_DIR, '.catraca');

// Chave da API de parceiros (ambiente local/desenvolvimento, documentada no README).
export const PARTNER_API_KEY = process.env.PARTNER_API_KEY || 'catraca-parceiro-dev';

export const config = {
  get port() {
    return Number(process.env.PORT || 3110);
  },
  get host() {
    return process.env.HOST || '127.0.0.1';
  },
  get databaseUrl() {
    return (
      process.env.DATABASE_URL ||
      `postgres://catraca:catraca@127.0.0.1:${process.env.CATRACA_DB_PORT || 54329}/catraca`
    );
  },
  get partnerApiKey() {
    return process.env.PARTNER_API_KEY || PARTNER_API_KEY;
  },
  // Somente para testes: fixa o atraso do gateway simulado (ms).
  // Sem esta variável, valem os intervalos do brief (2–5s / 30–40s).
  get gatewayDelayMs() {
    const raw = process.env.GATEWAY_DELAY_MS;
    if (raw === undefined || raw === '') return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : null;
  },
};

let cachedSecret = null;

// Segredo de assinatura da sessão: vem de SESSION_SECRET ou de arquivo
// gerado fora do git em .catraca/session-secret (criado na primeira subida).
export function sessionSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (cachedSecret) return cachedSecret;
  const file = join(STATE_DIR, 'session-secret');
  if (existsSync(file)) {
    cachedSecret = readFileSync(file, 'utf8').trim();
  } else {
    mkdirSync(STATE_DIR, { recursive: true });
    cachedSecret = randomBytes(32).toString('hex');
    writeFileSync(file, cachedSecret + '\n', { mode: 0o600 });
  }
  return cachedSecret;
}
