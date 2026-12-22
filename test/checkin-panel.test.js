import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';

process.env.SESSION_SECRET = 'segredo-de-teste';
process.env.GATEWAY_DELAY_MS = '40';

const { createApp } = await import('../src/app.js');
const { createPool, migrate } = await import('../src/db.js');
const { seed } = await import('../src/seed.js');
const { toDateTimeLocalValue } = await import('../src/html.js');
const { applyGatewayResult, createPurchase } = await import('../src/domain/purchases.js');

const databaseUrl =
  process.env.TEST_DATABASE_URL ||
  process.env.DATABASE_URL ||
  'postgres://catraca:catraca@127.0.0.1:54329/catraca';
const pool = createPool(databaseUrl);
const server = createApp(pool);
let base;

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

beforeEach(async () => {
  process.env.GATEWAY_DELAY_MS = '40';
  await pool.query('DROP TABLE IF EXISTS tickets, events, users CASCADE');
  await migrate(pool);
  await seed(pool);
});

class Client {
  constructor() {
    this.cookie = '';
  }
  async request(path, { method = 'GET', form } = {}) {
    const headers = {};
    if (this.cookie) headers.cookie = this.cookie;
    let body;
    if (form) {
      headers['content-type'] = 'application/x-www-form-urlencoded';
      body = new URLSearchParams(form).toString();
    }
    const res = await fetch(base + path, { method, headers, body, redirect: 'manual' });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0];
    return { status: res.status, location: res.headers.get('location'), text: await res.text() };
  }
  get(path) {
    return this.request(path);
  }
  post(path, form = {}) {
    return this.request(path, { method: 'POST', form });
  }
}

const future = () => toDateTimeLocalValue(new Date(Date.now() + 30 * 24 * 3600 * 1000));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function login(email, password) {
  const client = new Client();
  const res = await client.post('/login', { email, password });
  assert.equal(res.status, 303, `login de ${email}`);
  return client;
}
const organizerA = () => login('organizadora@catraca.dev', 'Organiza@123');
const organizerB = () => login('organizadorb@catraca.dev', 'Organiza@123');
const seedParticipant = () => login('participante@catraca.dev', 'Participa@123');

async function createEvent(client, overrides = {}) {
  const res = await client.post('/organizador/eventos', {
    name: 'Show no bar',
    startsAt: future(),
    venue: 'Bar Central',
    capacity: '2',
    price: '100,00',
    ...overrides,
  });
  assert.equal(res.status, 303, res.text);
  return res.location.split('/').pop();
}

async function publish(client, eventId) {
  const res = await client.post(`/organizador/eventos/${eventId}/publicar`);
  assert.equal(res.status, 303, res.text);
}

async function ticketsOf(eventId) {
  const { rows } = await pool.query(
    'SELECT id, code, status, price_cents, checked_in_at FROM tickets WHERE event_id = $1 ORDER BY created_at, id',
    [eventId],
  );
  return rows;
}

async function waitForTicket(ticketId, status, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { rows } = await pool.query('SELECT status FROM tickets WHERE id = $1', [ticketId]);
    if (rows[0]?.status === status) return;
    await sleep(25);
  }
  throw new Error(`ingresso ${ticketId} não chegou a ${status}`);
}

function assertPanel(html, { confirmed, pending, checkIns, available, revenue, refunded }) {
  assert.match(html, new RegExp(`Confirmados: ${confirmed}\\b`));
  assert.match(html, new RegExp(`Pendentes: ${pending}\\b`));
  assert.match(html, new RegExp(`Check-ins: ${checkIns}\\b`));
  assert.match(html, new RegExp(`Vagas disponíveis: ${available}\\b`));
  assert.ok(html.includes(`Receita: ${revenue}`), `Receita: ${revenue} em:\n${html}`);
  assert.match(html, new RegExp(`Estornados: ${refunded}\\b`));
}

test('R12: painel conta vitrine e API, receita pelo preço de cada compra (R$ 350,00)', async () => {
  const a = await organizerA();
  const eventId = await createEvent(a, { capacity: '2', price: '100,00' });
  await publish(a, eventId);

  // 1 pela vitrine (participante) + 1 pelo canal de parceiros (domínio,
  // sem conta de participante), ambos a R$ 100,00.
  const participant = await seedParticipant();
  const buy = await participant.post(`/eventos/${eventId}/comprar`, {
    cardNumber: '4000000000000001',
  });
  assert.equal(buy.status, 303);
  const partnerTicket = await createPurchase(
    eventId,
    { buyerEmail: 'parceiro@example.com', cardNumber: '4000000000000001' },
    pool,
  );
  const [vitrineTicket] = await ticketsOf(eventId);
  await waitForTicket(vitrineTicket.id, 'confirmed');
  await waitForTicket(partnerTicket.ticketId, 'confirmed');

  // Reduzir lotação abaixo das ocupadas é rejeitado; preço R$ 150 e
  // lotação 3 é aceito (R03) e vale só para a compra seguinte.
  const shrink = await a.post(`/organizador/eventos/${eventId}/editar`, {
    name: 'Show no bar',
    startsAt: future(),
    venue: 'Bar Central',
    capacity: '1',
    price: '150,00',
  });
  assert.equal(shrink.status, 422);
  const grow = await a.post(`/organizador/eventos/${eventId}/editar`, {
    name: 'Show no bar',
    startsAt: future(),
    venue: 'Bar Central',
    capacity: '3',
    price: '150,00',
  });
  assert.equal(grow.status, 303);

  const third = await createPurchase(
    eventId,
    { buyerEmail: 'parceiro2@example.com', cardNumber: '4000000000000001' },
    pool,
  );
  await waitForTicket(third.ticketId, 'confirmed');

  const management = await a.get(`/organizador/eventos/${eventId}`);
  assert.equal(management.status, 200);
  assertPanel(management.text, {
    confirmed: 3,
    pending: 0,
    checkIns: 0,
    available: 0,
    revenue: 'R$ 350,00',
    refunded: 0,
  });
});

async function checkIn(client, eventId, code) {
  return client.post(`/organizador/eventos/${eventId}/check-in`, { code });
}

test('R10: mensagens exatas na ordem, código de outro evento e check-in único', async () => {
  const a = await organizerA();
  const eventId = await createEvent(a, { name: 'Evento Principal', capacity: '5' });
  await publish(a, eventId);

  const participant = await seedParticipant();
  await participant.post(`/eventos/${eventId}/comprar`, { cardNumber: '4000000000000001' });
  const declined = await createPurchase(
    eventId,
    { buyerEmail: 'recusado@example.com', cardNumber: '4000000000000002' },
    pool,
  );
  const [confirmedTicket] = await ticketsOf(eventId);
  await waitForTicket(confirmedTicket.id, 'confirmed');
  await waitForTicket(declined.ticketId, 'declined');

  // Código válido, mas de outro evento (do organizador B).
  const b = await organizerB();
  const otherId = await createEvent(b, { name: 'Evento do B', capacity: '1', price: '20,00' });
  await publish(b, otherId);
  const otherTicket = await createPurchase(
    otherId,
    { buyerEmail: 'outro@example.com', cardNumber: '4000000000000001' },
    pool,
  );
  await waitForTicket(otherTicket.ticketId, 'confirmed');

  // Pendente (gateway lento) também é "não confirmado".
  process.env.GATEWAY_DELAY_MS = '1500';
  const pendingTicket = await createPurchase(
    eventId,
    { buyerEmail: 'pendente@example.com', cardNumber: '4000000000000003' },
    pool,
  );
  process.env.GATEWAY_DELAY_MS = '40';

  // 1. Inexistente e de outro evento.
  for (const code of ['ZZZZZZZZ', otherTicket.code, '']) {
    const res = await checkIn(a, eventId, code);
    assert.equal(res.status, 200);
    assert.ok(res.text.includes('Ingresso inválido para este evento'), code);
    assert.ok(!res.text.includes('Entrada liberada'), code);
  }
  // 3. Recusado e pendente.
  for (const code of [declined.code, pendingTicket.code]) {
    const res = await checkIn(a, eventId, code);
    assert.ok(res.text.includes('Ingresso não confirmado'), code);
  }
  // 5. Confirmado libera; painel conta Check-ins sem sair de Confirmados.
  const released = await checkIn(a, eventId, confirmedTicket.code);
  assert.ok(released.text.includes('Entrada liberada'));
  assertPanel(released.text, {
    confirmed: 1,
    pending: 1,
    checkIns: 1,
    available: 3,
    revenue: 'R$ 100,00',
    refunded: 0,
  });
  const [afterFirst] = await ticketsOf(eventId);
  assert.ok(afterFirst.checked_in_at);
  assert.equal(afterFirst.status, 'confirmed');

  // 4. De novo: já utilizado, e checked_in_at não muda.
  const again = await checkIn(a, eventId, confirmedTicket.code);
  assert.ok(again.text.includes('Ingresso já utilizado'));
  const [afterSecond] = await ticketsOf(eventId);
  assert.equal(
    new Date(afterSecond.checked_in_at).getTime(),
    new Date(afterFirst.checked_in_at).getTime(),
  );

  // Duas leituras simultâneas do mesmo código liberam uma entrada só.
  await waitForTicket(pendingTicket.ticketId, 'confirmed');
  const [first, second] = await Promise.all([
    checkIn(a, eventId, pendingTicket.code),
    checkIn(a, eventId, pendingTicket.code),
  ]);
  const messages = [first.text, second.text];
  assert.equal(messages.filter((t) => t.includes('Entrada liberada')).length, 1);
  assert.equal(messages.filter((t) => t.includes('Ingresso já utilizado')).length, 1);
});

test('R11: cancelamento estorna/cancela na hora, bloqueia tudo e ignora gateway tardio', async () => {
  const a = await organizerA();
  const eventId = await createEvent(a, {
    name: 'Evento Cancelável',
    capacity: '5',
    price: '50,00',
  });
  await publish(a, eventId);

  const declined = await createPurchase(
    eventId,
    { buyerEmail: 'recusado@example.com', cardNumber: '4000000000000002' },
    pool,
  );
  await waitForTicket(declined.ticketId, 'declined');

  // Pendente lento (final 0003, atraso curto só no teste) + confirmado.
  process.env.GATEWAY_DELAY_MS = '1200';
  const slowStartedAt = Date.now();
  const slow = await createPurchase(
    eventId,
    { buyerEmail: 'lento@example.com', cardNumber: '4000000000000003' },
    pool,
  );
  process.env.GATEWAY_DELAY_MS = '40';
  const fast = await createPurchase(
    eventId,
    { buyerEmail: 'rapido@example.com', cardNumber: '4000000000000001' },
    pool,
  );
  await waitForTicket(fast.ticketId, 'confirmed');

  const before = await a.get(`/organizador/eventos/${eventId}`);
  assertPanel(before.text, {
    confirmed: 1,
    pending: 1,
    checkIns: 0,
    available: 3,
    revenue: 'R$ 50,00',
    refunded: 0,
  });
  assert.match(before.text, /Cancelar evento/);

  const cancel = await a.post(`/organizador/eventos/${eventId}/cancelar`);
  assert.equal(cancel.status, 303);

  // Status transitam na mesma transação (muito antes dos 10s de R11).
  const byId = Object.fromEntries((await ticketsOf(eventId)).map((t) => [t.id, t.status]));
  assert.equal(byId[fast.ticketId], 'refunded');
  assert.equal(byId[slow.ticketId], 'cancelled');
  assert.equal(byId[declined.ticketId], 'declined');
  const { rows: eventRows } = await pool.query('SELECT status FROM events WHERE id = $1', [
    eventId,
  ]);
  assert.equal(eventRows[0].status, 'cancelled');

  // Gestão do cancelado: painel zerado + "Evento cancelado", sem
  // editar/publicar/cancelar de novo.
  const management = await a.get(`/organizador/eventos/${eventId}`);
  assert.equal(management.status, 200);
  assertPanel(management.text, {
    confirmed: 0,
    pending: 0,
    checkIns: 0,
    available: 0,
    revenue: 'R$ 0,00',
    refunded: 1,
  });
  assert.ok(management.text.includes('Evento cancelado'));
  assert.doesNotMatch(management.text, /Salvar alterações/);
  assert.doesNotMatch(management.text, /Publicar evento/);
  assert.doesNotMatch(management.text, /\/cancelar"/);

  // Sai da vitrine e não vende mais (domínio recusa como a API recusará).
  const home = await new Client().get('/');
  assert.doesNotMatch(home.text, /Evento Cancelável/);
  await assert.rejects(
    createPurchase(
      eventId,
      { buyerEmail: 'tarde@example.com', cardNumber: '4000000000000001' },
      pool,
    ),
    (error) => error.code === 'event_not_available',
  );

  // Não edita nem republica, com erro claro; cancelar de novo também não.
  const edit = await a.post(`/organizador/eventos/${eventId}/editar`, {
    name: 'Tentativa',
    startsAt: future(),
    venue: 'Bar Central',
    capacity: '5',
    price: '50,00',
  });
  assert.equal(edit.status, 422);
  assert.match(edit.text, /Evento cancelado não pode ser editado/);
  const republish = await a.post(`/organizador/eventos/${eventId}/publicar`);
  assert.equal(republish.status, 422);
  assert.match(republish.text, /Evento cancelado não pode ser republicado/);
  const cancelAgain = await a.post(`/organizador/eventos/${eventId}/cancelar`);
  assert.equal(cancelAgain.status, 422);

  // R10 em evento cancelado: código válido (estornado ou cancelado) dá
  // "Evento cancelado" (situação 2 antes da 3); inválido continua
  // "Ingresso inválido para este evento" (situação 1 antes da 2).
  for (const code of [fast.code, slow.code]) {
    const res = await checkIn(a, eventId, code);
    assert.ok(res.text.includes('Evento cancelado'), code);
    assert.ok(!res.text.includes('Ingresso não confirmado'), code);
    assert.ok(!res.text.includes('Entrada liberada'), code);
  }
  const invalid = await checkIn(a, eventId, 'ZZZZZZZZ');
  assert.ok(invalid.text.includes('Ingresso inválido para este evento'));

  // Resposta tardia do gateway (0003 aprovaria) não muda cancelled nem
  // refunded, nem aplicada direto nem pelo timer já agendado.
  assert.equal(await applyGatewayResult(pool, slow.ticketId, 'confirmed'), false);
  assert.equal(await applyGatewayResult(pool, fast.ticketId, 'confirmed'), false);
  const remaining = 1600 - (Date.now() - slowStartedAt);
  if (remaining > 0) await sleep(remaining);
  const afterById = Object.fromEntries((await ticketsOf(eventId)).map((t) => [t.id, t.status]));
  assert.equal(afterById[slow.ticketId], 'cancelled');
  assert.equal(afterById[fast.ticketId], 'refunded');
});

test('R11: rascunho não oferece nem aceita cancelamento', async () => {
  const a = await organizerA();
  const draftId = await createEvent(a, { name: 'Rascunho Intacto' });

  const management = await a.get(`/organizador/eventos/${draftId}`);
  assert.doesNotMatch(management.text, /\/cancelar"/);

  const cancel = await a.post(`/organizador/eventos/${draftId}/cancelar`);
  assert.equal(cancel.status, 422);
  assert.match(cancel.text, /Somente evento publicado pode ser cancelado/);

  const { rows } = await pool.query('SELECT status FROM events WHERE id = $1', [draftId]);
  assert.equal(rows[0].status, 'draft');
  await publish(a, draftId); // continua operável depois da tentativa
});

test('R13: outro organizador não vê painel nem faz check-in/cancelamento', async () => {
  const a = await organizerA();
  const eventId = await createEvent(a, { name: 'Evento Só da A', capacity: '3' });
  await publish(a, eventId);
  const ticket = await createPurchase(
    eventId,
    { buyerEmail: 'dona@example.com', cardNumber: '4000000000000001' },
    pool,
  );
  await waitForTicket(ticket.ticketId, 'confirmed');

  const b = await organizerB();
  const direct = await b.get(`/organizador/eventos/${eventId}`);
  assert.equal(direct.status, 404);
  assert.doesNotMatch(direct.text, /Evento Só da A/);
  assert.doesNotMatch(direct.text, /Confirmados:/);
  assert.doesNotMatch(direct.text, /Receita:/);
  assert.ok(!direct.text.includes(ticket.code));

  const checkInAttempt = await checkIn(b, eventId, ticket.code);
  assert.equal(checkInAttempt.status, 404);
  assert.ok(!checkInAttempt.text.includes('Entrada liberada'));
  assert.doesNotMatch(checkInAttempt.text, /Evento Só da A/);

  const cancelAttempt = await b.post(`/organizador/eventos/${eventId}/cancelar`);
  assert.equal(cancelAttempt.status, 404);

  // Nada mudou: sem check-in, evento publicado, painel da dona intacto.
  const [row] = await ticketsOf(eventId);
  assert.equal(row.status, 'confirmed');
  assert.equal(row.checked_in_at, null);
  const { rows } = await pool.query('SELECT status FROM events WHERE id = $1', [eventId]);
  assert.equal(rows[0].status, 'published');
  const management = await a.get(`/organizador/eventos/${eventId}`);
  assertPanel(management.text, {
    confirmed: 1,
    pending: 0,
    checkIns: 0,
    available: 2,
    revenue: 'R$ 100,00',
    refunded: 0,
  });

  // Participante e visitante também não operam check-in/cancelamento.
  const participant = await seedParticipant();
  assert.equal((await checkIn(participant, eventId, ticket.code)).status, 403);
  assert.equal((await participant.post(`/organizador/eventos/${eventId}/cancelar`)).status, 403);
  const visitor = new Client();
  const visitorCheckIn = await checkIn(visitor, eventId, ticket.code);
  assert.equal(visitorCheckIn.status, 303);
  assert.equal(visitorCheckIn.location, '/login');
});
