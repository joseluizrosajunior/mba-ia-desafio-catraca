import { randomBytes, randomUUID } from 'node:crypto';
import { isValidEmail, normalizeEmail } from '../auth.js';
import { config } from '../config.js';
import { getPool } from '../db.js';
import { DomainError } from '../errors.js';
import { countOccupiedSeats } from './events.js';

// Gateway simulado (modo padrão do brief), pelo final do cartão:
// 0001 aprovado 2–5s; 0002 recusado 2–5s; 0003 aprovado 30–40s;
// 0004 recusado 30–40s; qualquer outro final recusado 2–5s.
export function gatewayOutcome(cardNumber) {
  const last4 = String(cardNumber).slice(-4);
  return last4 === '0001' || last4 === '0003' ? 'confirmed' : 'declined';
}

export function gatewayDelayMs(cardNumber) {
  const override = config.gatewayDelayMs;
  if (override !== null) return override;
  const last4 = String(cardNumber).slice(-4);
  const slow = last4 === '0003' || last4 === '0004';
  const [min, max] = slow ? [30_000, 40_000] : [2_000, 5_000];
  return Math.round(min + Math.random() * (max - min));
}

// Transição assíncrona condicional: só muda se o ingresso ainda estiver
// pendente E o evento não estiver cancelado (resposta tardia do gateway
// não altera ingresso de evento cancelado — R11).
export async function applyGatewayResult(pool, ticketId, outcome) {
  const { rowCount } = await pool.query(
    `UPDATE tickets SET status = $1, updated_at = now()
     WHERE id = $2 AND status = 'pending'
       AND EXISTS (SELECT 1 FROM events WHERE id = tickets.event_id AND status <> 'cancelled')`,
    [outcome, ticketId],
  );
  return rowCount > 0;
}

export function scheduleGateway(pool, ticketId, cardNumber) {
  const timer = setTimeout(() => {
    applyGatewayResult(pool, ticketId, gatewayOutcome(cardNumber)).catch((error) => {
      console.error(`gateway: falha ao aplicar resultado do ingresso ${ticketId}:`, error.message);
    });
  }, gatewayDelayMs(cardNumber));
  timer.unref?.();
  return timer;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateTicketCode() {
  const bytes = randomBytes(8);
  return Array.from(bytes, (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('');
}

// Compra de 1 ingresso, reutilizável pela vitrine e pela API de parceiros.
// R06: nasce pendente, já ocupa vaga e responde sem esperar o gateway.
// R07: transação com SELECT ... FOR UPDATE no evento serializa compras
// simultâneas do mesmo evento; a contagem de ocupadas (pendentes +
// confirmados) dentro da transação garante ocupadas <= lotação.
// O preço vigente fica gravado no ingresso (price_cents) para a receita (R12).
export async function createPurchase(
  eventId,
  { buyerEmail, participantId = null, cardNumber } = {},
  pool = getPool(),
) {
  const email = normalizeEmail(buyerEmail);
  const card = String(cardNumber ?? '').trim();
  if (!isValidEmail(email) || !/^\d{16}$/.test(card)) {
    throw new DomainError(
      'invalid_request',
      422,
      'Informe um e-mail válido e um cartão com 16 dígitos.',
    );
  }

  const client = await pool.connect();
  let ticket;
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT * FROM events WHERE id = $1 FOR UPDATE', [
      eventId,
    ]);
    const event = rows[0];
    if (!event || event.status !== 'published') {
      throw new DomainError('event_not_available', 404, 'Evento não disponível para compra.');
    }
    const occupied = await countOccupiedSeats(client, eventId);
    if (occupied >= event.capacity) {
      throw new DomainError('sold_out', 409, 'Ingressos esgotados');
    }
    // Código único (R09): em colisão improvável, tenta outro código.
    for (let attempt = 0; attempt < 5 && !ticket; attempt += 1) {
      await client.query('SAVEPOINT ticket_insert');
      try {
        const inserted = await client.query(
          `INSERT INTO tickets (id, event_id, participant_id, buyer_email, code, status, price_cents)
           VALUES ($1, $2, $3, $4, $5, 'pending', $6)
           RETURNING id, event_id, code, status, price_cents, checked_in_at, created_at`,
          [randomUUID(), eventId, participantId, email, generateTicketCode(), event.price_cents],
        );
        ticket = inserted.rows[0];
      } catch (error) {
        if (error.code !== '23505' || attempt === 4) throw error;
        await client.query('ROLLBACK TO SAVEPOINT ticket_insert').catch(() => {});
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }

  scheduleGateway(pool, ticket.id, card);
  return {
    ticketId: ticket.id,
    eventId: ticket.event_id,
    code: ticket.code,
    status: ticket.status,
    priceCents: ticket.price_cents,
    checkedIn: ticket.checked_in_at !== null,
  };
}

export async function listTicketsForParticipant(pool, participantId) {
  const { rows } = await pool.query(
    `SELECT t.id, t.code, t.status, t.price_cents, t.checked_in_at, t.created_at,
            e.id AS event_id, e.name AS event_name, e.starts_at, e.venue
     FROM tickets t JOIN events e ON e.id = t.event_id
     WHERE t.participant_id = $1
     ORDER BY t.created_at DESC`,
    [participantId],
  );
  return rows.map((row) => ({
    ticketId: row.id,
    code: row.code,
    status: row.status,
    priceCents: row.price_cents,
    checkedIn: row.checked_in_at !== null,
    eventId: row.event_id,
    eventName: row.event_name,
    startsAt: row.starts_at,
    venue: row.venue,
  }));
}
