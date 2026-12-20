import { DomainError } from '../errors.js';
import { availableSeats } from './events.js';

// R12: painel derivado sempre dos ingressos do evento (vitrine + API,
// sem contador denormalizado). Receita soma o preço pago (price_cents do
// ingresso) somente dos confirmados; estornados/pendentes não contam.
// Confirmados inclui quem já fez check-in; Check-ins é o subconjunto.
export async function getEventPanel(pool, event) {
  const { rows } = await pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'confirmed')::int AS confirmed,
       COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
       COUNT(*) FILTER (WHERE status = 'confirmed' AND checked_in_at IS NOT NULL)::int
         AS check_ins,
       COUNT(*) FILTER (WHERE status = 'refunded')::int AS refunded,
       COALESCE(SUM(price_cents) FILTER (WHERE status = 'confirmed'), 0)::int
         AS revenue_cents
     FROM tickets
     WHERE event_id = $1`,
    [event.id],
  );
  const row = rows[0];
  return {
    confirmed: row.confirmed,
    pending: row.pending,
    checkIns: row.check_ins,
    // R05: disponíveis = lotação − (pendentes + confirmados); cancelado = 0.
    availableSeats: availableSeats(event, row.pending + row.confirmed),
    revenueCents: row.revenue_cents,
    refunded: row.refunded,
  };
}

// R10: check-in pelo código, primeira situação verdadeira nesta ordem,
// com a mensagem exata de cada situação. A linha do evento é travada
// (FOR UPDATE) para serializar com cancelamento/compra, e o registro é
// condicional (checked_in_at ainda nulo e ingresso confirmado), então o
// mesmo código libera uma única entrada. R13: evento de outro
// organizador é tratado como inexistente, sem exibir dado algum.
export async function checkInTicket(pool, organizerId, eventId, rawCode) {
  const code = String(rawCode ?? '').trim().toUpperCase();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: eventRows } = await client.query(
      'SELECT * FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE',
      [eventId, organizerId],
    );
    const event = eventRows[0];
    if (!event) throw new DomainError('event_not_found', 404, 'Evento não encontrado.');

    const { rows: ticketRows } = await client.query(
      'SELECT * FROM tickets WHERE event_id = $1 AND code = $2',
      [eventId, code],
    );
    const ticket = ticketRows[0];

    let message;
    if (!ticket) {
      // 1. Inexistente ou de outro evento (a busca é restrita ao evento).
      message = 'Ingresso inválido para este evento';
    } else if (event.status === 'cancelled') {
      // 2. Evento cancelado (antes de olhar o status do ingresso).
      message = 'Evento cancelado';
    } else if (ticket.status !== 'confirmed') {
      // 3. Pendente, recusado, cancelado ou estornado.
      message = 'Ingresso não confirmado';
    } else if (ticket.checked_in_at) {
      // 4. Já passou pelo check-in.
      message = 'Ingresso já utilizado';
    } else {
      // 5. Libera e registra uma única vez (atualização condicional).
      const { rowCount } = await client.query(
        `UPDATE tickets SET checked_in_at = now(), updated_at = now()
         WHERE id = $1 AND status = 'confirmed' AND checked_in_at IS NULL`,
        [ticket.id],
      );
      message = rowCount > 0 ? 'Entrada liberada' : 'Ingresso já utilizado';
    }
    await client.query('COMMIT');
    return { message, ok: message === 'Entrada liberada' };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// R11: cancelar evento publicado, irreversível, numa transação só
// (bem dentro dos 10 segundos): evento vira cancelled, confirmados
// viram refunded e pendentes viram cancelled; recusados não mudam.
// A trava na linha do evento serializa com compra/check-in/edição, e a
// transição condicional do gateway garante que a resposta tardia não
// muda cancelled/refunded. Rascunho não pode ser cancelado.
export async function cancelEvent(pool, organizerId, eventId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'SELECT * FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE',
      [eventId, organizerId],
    );
    const event = rows[0];
    if (!event) throw new DomainError('event_not_found', 404, 'Evento não encontrado.');
    if (event.status === 'draft') {
      throw new DomainError(
        'event_not_published',
        422,
        'Somente evento publicado pode ser cancelado.',
      );
    }
    if (event.status === 'cancelled') {
      throw new DomainError('event_cancelled', 422, 'Evento já está cancelado.');
    }
    await client.query(
      "UPDATE events SET status = 'cancelled', updated_at = now() WHERE id = $1",
      [eventId],
    );
    const refunded = await client.query(
      `UPDATE tickets SET status = 'refunded', updated_at = now()
       WHERE event_id = $1 AND status = 'confirmed'`,
      [eventId],
    );
    const cancelled = await client.query(
      `UPDATE tickets SET status = 'cancelled', updated_at = now()
       WHERE event_id = $1 AND status = 'pending'`,
      [eventId],
    );
    await client.query('COMMIT');
    return {
      id: eventId,
      status: 'cancelled',
      refunded: refunded.rowCount,
      cancelledTickets: cancelled.rowCount,
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
