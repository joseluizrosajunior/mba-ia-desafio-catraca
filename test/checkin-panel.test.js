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
