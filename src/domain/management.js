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
