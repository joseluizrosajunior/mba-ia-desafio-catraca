import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';

process.env.SESSION_SECRET = 'segredo-de-teste';
process.env.GATEWAY_DELAY_MS = '40';

const { createApp } = await import('../src/app.js');
const { createPool, migrate } = await import('../src/db.js');
const { seed } = await import('../src/seed.js');
const { toDateTimeLocalValue } = await import('../src/html.js');
const { applyGatewayResult, createPurchase, gatewayDelayMs, gatewayOutcome } = await import(
  '../src/domain/purchases.js'
);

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
const past = () => toDateTimeLocalValue(new Date(Date.now() - 24 * 3600 * 1000));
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

async function ticketStatuses(eventId) {
  const { rows } = await pool.query(
    'SELECT status, price_cents, code FROM tickets WHERE event_id = $1 ORDER BY created_at',
    [eventId],
  );
  return rows;
}

async function waitForStatus(eventId, expected, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const rows = await ticketStatuses(eventId);
    if (rows.some((row) => row.status === expected)) return rows;
    await sleep(25);
  }
  throw new Error(`status ${expected} não apareceu para o evento ${eventId}`);
}

test('seed idempotente e login dos três papéis', async () => {
  await seed(pool);
  await seed(pool);
  const { rows } = await pool.query('SELECT email, role FROM users ORDER BY email');
  assert.equal(rows.length, 3);
  assert.deepEqual(
    rows.map((r) => r.role).sort(),
    ['organizer', 'organizer', 'participant'],
  );
  await organizerA();
  await organizerB();
  await seedParticipant();
  const wrong = await new Client().post('/login', {
    email: 'participante@catraca.dev',
    password: 'errada',
  });
  assert.equal(wrong.status, 401);
});

test('cadastro de participante, e-mail duplicado e logout', async () => {
  const client = new Client();
  const created = await client.post('/cadastro', {
    name: 'Nova Pessoa',
    email: 'nova@example.com',
    password: 'Senha@123',
  });
  assert.equal(created.status, 303);
  const mine = await client.get('/meus-ingressos');
  assert.equal(mine.status, 200);
  assert.match(mine.text, /Meus ingressos/);

  const duplicate = await new Client().post('/cadastro', {
    name: 'Outra',
    email: 'nova@example.com',
    password: 'Senha@123',
  });
  assert.equal(duplicate.status, 422);

  await client.post('/logout');
  const afterLogout = await client.get('/meus-ingressos');
  assert.equal(afterLogout.status, 303);
  assert.equal(afterLogout.location, '/login');
});

test('R01: data passada rejeitada ao criar e ao editar; validações de lotação/preço', async () => {
  const a = await organizerA();
  const pastCreate = await a.post('/organizador/eventos', {
    name: 'Ontem',
    startsAt: past(),
    venue: 'Bar',
    capacity: '10',
    price: '50,00',
  });
  assert.equal(pastCreate.status, 422);
  assert.match(pastCreate.text, /futuro/);

  for (const overrides of [{ capacity: '0' }, { capacity: '1.5' }, { price: '0' }, { price: '-5' }, { name: '' }]) {
    const res = await a.post('/organizador/eventos', {
      name: 'X',
      startsAt: future(),
      venue: 'Bar',
      capacity: '10',
      price: '50,00',
      ...overrides,
    });
    assert.equal(res.status, 422, JSON.stringify(overrides));
  }

  const eventId = await createEvent(a);
  const pastEdit = await a.post(`/organizador/eventos/${eventId}/editar`, {
    name: 'Show no bar',
    startsAt: past(),
    venue: 'Bar Central',
    capacity: '2',
    price: '100,00',
  });
  assert.equal(pastEdit.status, 422);
});

test('R02: rascunho fora da vitrine; publicado aparece com vagas', async () => {
  const a = await organizerA();
  const eventId = await createEvent(a, { name: 'Evento Secreto' });

  const visitor = new Client();
  let home = await visitor.get('/');
  assert.doesNotMatch(home.text, /Evento Secreto/);

  await publish(a, eventId);
  home = await visitor.get('/');
  assert.match(home.text, /Evento Secreto/);
  assert.match(home.text, /Vagas disponíveis: 2/);
  assert.match(home.text, /R\$\s?100,00/);
});

test('compra nasce pendente, confirma via gateway e aparece em Meus ingressos (R06/R08/R09)', async () => {
  const a = await organizerA();
  const eventId = await createEvent(a);
  await publish(a, eventId);

  const participant = await seedParticipant();
  process.env.GATEWAY_DELAY_MS = '500';
  const buy = await participant.post(`/eventos/${eventId}/comprar`, {
    cardNumber: '4000000000000001',
  });
  assert.equal(buy.status, 303);
  assert.equal(buy.location, '/meus-ingressos');

  const mine = await participant.get('/meus-ingressos');
  assert.match(mine.text, /Show no bar/);
  assert.match(mine.text, /pendente/);
  const [ticket] = await ticketStatuses(eventId);
  assert.equal(ticket.status, 'pending');
  assert.equal(ticket.price_cents, 10000);
  assert.ok(ticket.code.length >= 8);
  assert.match(mine.text, new RegExp(ticket.code));

  process.env.GATEWAY_DELAY_MS = '40';
  await waitForStatus(eventId, 'confirmed');
  const confirmed = await participant.get('/meus-ingressos');
  assert.match(confirmed.text, /confirmado/);
});

test('cartão inválido é rejeitado antes de criar ingresso', async () => {
  const a = await organizerA();
  const eventId = await createEvent(a);
  await publish(a, eventId);
  const participant = await seedParticipant();
  for (const cardNumber of ['123', '400000000000001', '40000000000000011', 'abcdefghijklmnop', '']) {
    const res = await participant.post(`/eventos/${eventId}/comprar`, { cardNumber });
    assert.equal(res.status, 422, cardNumber);
  }
  assert.equal((await ticketStatuses(eventId)).length, 0);
});

test('recusa do gateway libera a vaga (R05/R08) e pendente ocupa vaga', async () => {
  const a = await organizerA();
  const eventId = await createEvent(a, { capacity: '1' });
  await publish(a, eventId);
  const participant = await seedParticipant();

  process.env.GATEWAY_DELAY_MS = '500';
  const buy = await participant.post(`/eventos/${eventId}/comprar`, {
    cardNumber: '4000000000000002',
  });
  assert.equal(buy.status, 303);

  // Pendente ocupa a única vaga: vitrine esgotada e nova compra recusada.
  const home = await participant.get('/');
  assert.match(home.text, /Ingressos esgotados/);
  const second = await participant.post(`/eventos/${eventId}/comprar`, {
    cardNumber: '4000000000000001',
  });
  assert.equal(second.status, 409);
  assert.match(second.text, /Ingressos esgotados/);

  process.env.GATEWAY_DELAY_MS = '40';
  // O timer já foi agendado com 500ms; aguarda a recusa chegar.
  await waitForStatus(eventId, 'declined', 4000);
  const homeAfter = await participant.get('/');
  assert.match(homeAfter.text, /Vagas disponíveis: 1/);
  assert.doesNotMatch(homeAfter.text, /Ingressos esgotados/);

  const retry = await participant.post(`/eventos/${eventId}/comprar`, {
    cardNumber: '4000000000000001',
  });
  assert.equal(retry.status, 303);
  await waitForStatus(eventId, 'confirmed');
});

test('R03: lotação abaixo das ocupadas rejeitada, aumentar aceito, preço novo só p/ compras posteriores', async () => {
  const a = await organizerA();
  const eventId = await createEvent(a, { capacity: '2', price: '100,00' });
  await publish(a, eventId);
  const participant = await seedParticipant();
  await participant.post(`/eventos/${eventId}/comprar`, { cardNumber: '4000000000000001' });
  await participant.post(`/eventos/${eventId}/comprar`, { cardNumber: '4000000000000001' });
  await waitForStatus(eventId, 'confirmed');

  const shrink = await a.post(`/organizador/eventos/${eventId}/editar`, {
    name: 'Show no bar',
    startsAt: future(),
    venue: 'Bar Central',
    capacity: '1',
    price: '150,00',
  });
  assert.equal(shrink.status, 422);
  assert.match(shrink.text, /vagas ocupadas/);

  const grow = await a.post(`/organizador/eventos/${eventId}/editar`, {
    name: 'Show no bar',
    startsAt: future(),
    venue: 'Bar Central',
    capacity: '3',
    price: '150,00',
  });
  assert.equal(grow.status, 303);

  await participant.post(`/eventos/${eventId}/comprar`, { cardNumber: '4000000000000001' });
  await sleep(200);
  const rows = await ticketStatuses(eventId);
  assert.deepEqual(
    rows.map((r) => r.price_cents),
    [10000, 10000, 15000],
  );
  assert.ok(rows.every((r) => r.status === 'confirmed'));
});

test('R13: organizador B não vê nem opera evento de A, nem pela URL direta', async () => {
  const a = await organizerA();
  const eventId = await createEvent(a, { name: 'Evento da A' });
  await publish(a, eventId);

  const b = await organizerB();
  const list = await b.get('/organizador');
  assert.doesNotMatch(list.text, /Evento da A/);

  const direct = await b.get(`/organizador/eventos/${eventId}`);
  assert.equal(direct.status, 404);
  assert.doesNotMatch(direct.text, /Evento da A/);
  assert.doesNotMatch(direct.text, /Bar Central/);

  const edit = await b.post(`/organizador/eventos/${eventId}/editar`, {
    name: 'Invadido',
    startsAt: future(),
    venue: 'Outro',
    capacity: '99',
    price: '1,00',
  });
  assert.equal(edit.status, 404);
  const publishAttempt = await b.post(`/organizador/eventos/${eventId}/publicar`);
  assert.equal(publishAttempt.status, 404);

  const { rows } = await pool.query('SELECT name, capacity FROM events WHERE id = $1', [eventId]);
  assert.equal(rows[0].name, 'Evento da A');
  assert.equal(rows[0].capacity, 2);

  // Participante e visitante fora da área de organizador.
  const participant = await seedParticipant();
  const participantArea = await participant.get('/organizador');
  assert.equal(participantArea.status, 403);
  assert.doesNotMatch(participantArea.text, /Evento da A/);
  const participantDirect = await participant.get(`/organizador/eventos/${eventId}`);
  assert.equal(participantDirect.status, 403);
  assert.doesNotMatch(participantDirect.text, /Evento da A/);

  const visitor = new Client();
  const visitorArea = await visitor.get('/organizador');
  assert.equal(visitorArea.status, 303);
  assert.equal(visitorArea.location, '/login');
  const visitorDirect = await visitor.get(`/organizador/eventos/${eventId}`);
  assert.equal(visitorDirect.status, 303);
  assert.doesNotMatch(visitorDirect.text, /Evento da A/);
});

test('R07: 30 compras simultâneas em lotação 5 → 5 ok e 25 sold_out', async () => {
  const a = await organizerA();
  const eventId = await createEvent(a, { capacity: '5', price: '10,00' });
  await publish(a, eventId);

  const results = await Promise.allSettled(
    Array.from({ length: 30 }, (_, i) =>
      createPurchase(
        eventId,
        { buyerEmail: `carga${i}@example.com`, cardNumber: '4000000000000001' },
        pool,
      ),
    ),
  );
  const ok = results.filter((r) => r.status === 'fulfilled');
  const soldOut = results.filter(
    (r) => r.status === 'rejected' && r.reason.code === 'sold_out',
  );
  assert.equal(ok.length, 5);
  assert.equal(soldOut.length, 25);
  assert.equal(new Set(ok.map((r) => r.value.code)).size, 5);

  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS occupied FROM tickets
     WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
    [eventId],
  );
  assert.equal(rows[0].occupied, 5);

  await sleep(250);
  const confirmed = await ticketStatuses(eventId);
  assert.equal(confirmed.filter((r) => r.status === 'confirmed').length, 5);
});

test('gateway simulado: resultado e intervalos padrão por final de cartão', () => {
  delete process.env.GATEWAY_DELAY_MS;
  assert.equal(gatewayOutcome('4000000000000001'), 'confirmed');
  assert.equal(gatewayOutcome('4000000000000002'), 'declined');
  assert.equal(gatewayOutcome('4000000000000003'), 'confirmed');
  assert.equal(gatewayOutcome('4000000000000004'), 'declined');
  assert.equal(gatewayOutcome('4000000000009999'), 'declined');
  for (const card of ['4000000000000001', '4000000000000002', '4000000000009999']) {
    const delay = gatewayDelayMs(card);
    assert.ok(delay >= 2000 && delay <= 5000, `${card}: ${delay}`);
  }
  for (const card of ['4000000000000003', '4000000000000004']) {
    const delay = gatewayDelayMs(card);
    assert.ok(delay >= 30000 && delay <= 40000, `${card}: ${delay}`);
  }
});

test('resposta tardia do gateway não muda ingresso de evento cancelado', async () => {
  const a = await organizerA();
  const eventId = await createEvent(a);
  await publish(a, eventId);
  process.env.GATEWAY_DELAY_MS = '60000';
  const ticket = await createPurchase(
    eventId,
    { buyerEmail: 'tardia@example.com', cardNumber: '4000000000000003' },
    pool,
  );
  // Simula o cancelamento do evento (a transição dos ingressos é de outra feature).
  await pool.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [eventId]);
  const applied = await applyGatewayResult(pool, ticket.ticketId, 'confirmed');
  assert.equal(applied, false);
  const [row] = await ticketStatuses(eventId);
  assert.equal(row.status, 'pending');
});

test('compra em rascunho/cancelado/inexistente é recusada sem criar ingresso', async () => {
  const a = await organizerA();
  const draftId = await createEvent(a);
  await assert.rejects(
    createPurchase(draftId, { buyerEmail: 'x@example.com', cardNumber: '4000000000000001' }, pool),
    (error) => error.code === 'event_not_available',
  );
  await assert.rejects(
    createPurchase('nao-existe', { buyerEmail: 'x@example.com', cardNumber: '4000000000000001' }, pool),
    (error) => error.code === 'event_not_available',
  );
  assert.equal((await ticketStatuses(draftId)).length, 0);
});

test('HTML de dados do usuário é escapado na vitrine', async () => {
  const a = await organizerA();
  const eventId = await createEvent(a, { name: '<script>alert(1)</script>' });
  await publish(a, eventId);
  const home = await new Client().get('/');
  assert.doesNotMatch(home.text, /<script>alert\(1\)<\/script>/);
  assert.match(home.text, /&lt;script&gt;/);
});
