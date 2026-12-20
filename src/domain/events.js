import { randomUUID } from 'node:crypto';
import { DomainError } from '../errors.js';

// R05: vagas ocupadas = ingressos pendentes + confirmados.
export const OCCUPIED_STATUSES = ['pending', 'confirmed'];

export async function countOccupiedSeats(client, eventId) {
  const { rows } = await client.query(
    `SELECT COUNT(*)::int AS occupied FROM tickets
     WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
    [eventId],
  );
  return rows[0].occupied;
}

// R05: disponíveis = lotação − ocupadas; em evento cancelado, 0.
export function availableSeats(event, occupied) {
  if (event.status === 'cancelled') return 0;
  return Math.max(0, event.capacity - occupied);
}

// Aceita "100", "100.00", "100,00" e "R$ 100,00" (reais) → centavos.
export function parsePriceToCents(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) : null;
  }
  const text = String(raw ?? '').trim().replace(/^R\$\s*/i, '');
  if (!/^\d+([.,]\d{1,2})?$/.test(text)) return null;
  const cents = Math.round(Number(text.replace(',', '.')) * 100);
  return cents > 0 ? cents : null;
}

// datetime-local sem fuso é interpretado em America/Sao_Paulo (-03:00).
export function parseStartsAt(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const withOffset = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(text)
    ? `${text}${text.length === 16 ? ':00' : ''}-03:00`
    : text;
  const date = new Date(withOffset);
  return Number.isNaN(date.getTime()) ? null : date;
}

// R01 + R03: validação de criação/edição. `occupied` só é exigido na edição.
export function validateEventInput(input, { occupied = 0, now = new Date() } = {}) {
  const name = String(input.name ?? '').trim();
  const venue = String(input.venue ?? '').trim();
  const startsAt = parseStartsAt(input.startsAt);
  const capacity = Number(input.capacity);
  const priceCents =
    input.priceCents !== undefined ? Number(input.priceCents) : parsePriceToCents(input.price);

  if (!name) throw new DomainError('invalid_event', 422, 'Informe o nome do evento.');
  if (!venue) throw new DomainError('invalid_event', 422, 'Informe o local do evento.');
  if (!startsAt) throw new DomainError('invalid_event', 422, 'Informe uma data/hora de início válida.');
  if (startsAt <= now) {
    throw new DomainError('invalid_event', 422, 'A data de início deve estar no futuro.');
  }
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new DomainError('invalid_event', 422, 'A lotação deve ser um inteiro maior ou igual a 1.');
  }
  if (capacity < occupied) {
    throw new DomainError(
      'capacity_below_occupied',
      422,
      `A lotação não pode ser menor que as vagas ocupadas (${occupied}).`,
    );
  }
  if (!Number.isInteger(priceCents) || priceCents <= 0) {
    throw new DomainError('invalid_event', 422, 'O preço deve ser maior que zero.');
  }
  return { name, venue, startsAt, capacity, priceCents };
}

function mapEvent(row) {
  if (!row) return null;
  return {
    id: row.id,
    organizerId: row.organizer_id,
    name: row.name,
    startsAt: row.starts_at,
    venue: row.venue,
    capacity: row.capacity,
    priceCents: row.price_cents,
    status: row.status,
    occupied: row.occupied !== undefined ? Number(row.occupied) : undefined,
  };
}

const EVENT_WITH_OCCUPIED = `
  SELECT e.*,
    (SELECT COUNT(*) FROM tickets t
      WHERE t.event_id = e.id AND t.status IN ('pending', 'confirmed')) AS occupied
  FROM events e`;

// R02: evento nasce rascunho.
export async function createEvent(pool, organizerId, input) {
  const data = validateEventInput(input);
  const id = randomUUID();
  const { rows } = await pool.query(
    `INSERT INTO events (id, organizer_id, name, starts_at, venue, capacity, price_cents, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft') RETURNING *`,
    [id, organizerId, data.name, data.startsAt, data.venue, data.capacity, data.priceCents],
  );
  return mapEvent({ ...rows[0], occupied: 0 });
}

// R13: só retorna o evento se ele for do organizador informado.
export async function getOwnEvent(pool, organizerId, eventId) {
  const { rows } = await pool.query(
    `${EVENT_WITH_OCCUPIED} WHERE e.id = $1 AND e.organizer_id = $2`,
    [eventId, organizerId],
  );
  return mapEvent(rows[0]);
}

export async function listOwnEvents(pool, organizerId) {
  const { rows } = await pool.query(
    `${EVENT_WITH_OCCUPIED} WHERE e.organizer_id = $1 ORDER BY e.starts_at ASC, e.created_at ASC`,
    [organizerId],
  );
  return rows.map(mapEvent);
}

// R02: vitrine/API só enxergam publicados e não cancelados.
export async function listPublishedEvents(pool) {
  const { rows } = await pool.query(
    `${EVENT_WITH_OCCUPIED} WHERE e.status = 'published' ORDER BY e.starts_at ASC, e.created_at ASC`,
  );
  return rows.map((row) => {
    const event = mapEvent(row);
    return { ...event, availableSeats: availableSeats(event, event.occupied) };
  });
}

// Edição com trava na linha do evento: lotação nunca abaixo das ocupadas (R03).
// Preço novo vale só para compras posteriores (o preço pago fica no ingresso).
export async function updateEvent(pool, organizerId, eventId, input) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'SELECT * FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE',
      [eventId, organizerId],
    );
    const current = rows[0];
    if (!current) throw new DomainError('event_not_found', 404, 'Evento não encontrado.');
    if (current.status === 'cancelled') {
      throw new DomainError('event_cancelled', 422, 'Evento cancelado não pode ser editado.');
    }
    const occupied = await countOccupiedSeats(client, eventId);
    const data = validateEventInput(input, { occupied });
    const updated = await client.query(
      `UPDATE events
       SET name = $1, starts_at = $2, venue = $3, capacity = $4, price_cents = $5,
           updated_at = now()
       WHERE id = $6 RETURNING *`,
      [data.name, data.startsAt, data.venue, data.capacity, data.priceCents, eventId],
    );
    await client.query('COMMIT');
    return mapEvent({ ...updated.rows[0], occupied });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function publishEvent(pool, organizerId, eventId) {
  const { rows } = await pool.query(
    `UPDATE events SET status = 'published', updated_at = now()
     WHERE id = $1 AND organizer_id = $2 AND status = 'draft' RETURNING *`,
    [eventId, organizerId],
  );
  if (rows[0]) return mapEvent(rows[0]);
  const existing = await getOwnEvent(pool, organizerId, eventId);
  if (!existing) throw new DomainError('event_not_found', 404, 'Evento não encontrado.');
  if (existing.status === 'cancelled') {
    throw new DomainError('event_cancelled', 422, 'Evento cancelado não pode ser republicado.');
  }
  return existing; // já publicado: publicar de novo é idempotente
}
