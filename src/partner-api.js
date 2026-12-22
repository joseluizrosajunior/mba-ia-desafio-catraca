import { timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { listPublishedEvents } from './domain/events.js';
import { DomainError } from './errors.js';

// F4 — API de parceiros (contrato fixo): três rotas sob /api/partner/*,
// todas exigindo o header X-Api-Key com a chave documentada no README.
// Compra reutiliza createPurchase (F3): mesmo estoque de vagas da vitrine,
// lotação garantida na transação (R07), preço vigente gravado no ingresso
// e gateway assíncrono (R06/R08). Respostas sempre em JSON.

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function sendError(res, status, code) {
  sendJson(res, status, { error: code });
}

function hasValidApiKey(req) {
  const received = req.headers['x-api-key'];
  if (typeof received !== 'string' || received.length === 0) return false;
  const expected = Buffer.from(config.partnerApiKey, 'utf8');
  const given = Buffer.from(received, 'utf8');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// startsAt em ISO com offset -03:00 (America/Sao_Paulo), ex.:
// "2026-12-05T21:00:00-03:00".
export function formatStartsAt(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(date));
  const get = (type) => parts.find((part) => part.type === type).value;
  return (
    `${get('year')}-${get('month')}-${get('day')}` +
    `T${get('hour')}:${get('minute')}:${get('second')}-03:00`
  );
}

// Trata as rotas /api/partner/*; retorna true se a rota era da API.
// Ordem de verificação da compra (após a chave), garantida por
// createPurchase: corpo inválido (422) → evento indisponível (404) →
// sem vaga (409).
export async function handlePartnerApi(pool, req, res, path, method) {
  if (path !== '/api/partner' && !path.startsWith('/api/partner/')) return false;

  try {
    if (!hasValidApiKey(req)) {
      sendError(res, 401, 'unauthorized');
      return true;
    }

    // GET /api/partner/events — só publicados e não cancelados (R02/R05).
    if (method === 'GET' && path === '/api/partner/events') {
      const events = await listPublishedEvents(pool);
      sendJson(
        res,
        200,
        events.map((event) => ({
          id: String(event.id),
          name: event.name,
          startsAt: formatStartsAt(event.startsAt),
          priceCents: Number(event.priceCents),
          availableSeats: Number(event.availableSeats),
        })),
      );
      return true;
    }

    sendError(res, 404, 'not_found');
    return true;
  } catch (error) {
    if (error instanceof DomainError) {
      sendError(res, error.status, error.code);
      return true;
    }
    console.error(error);
    if (!res.headersSent) sendError(res, 500, 'internal_error');
    else res.end();
    return true;
  }
}
