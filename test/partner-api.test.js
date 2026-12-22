import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';

process.env.SESSION_SECRET = 'segredo-de-teste';
process.env.GATEWAY_DELAY_MS = '40';

const { createApp } = await import('../src/app.js');
const { createPool, migrate } = await import('../src/db.js');
const { seed } = await import('../src/seed.js');
const { toDateTimeLocalValue } = await import('../src/html.js');

const databaseUrl =
  process.env.TEST_DATABASE_URL ||
  process.env.DATABASE_URL ||
  'postgres://catraca:catraca@127.0.0.1:54329/catraca';
const pool = createPool(databaseUrl);
const server = createApp(pool);
let base;

const API_KEY = 'catraca-parceiro-dev';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const future = () => toDateTimeLocalValue(new Date(Date.now() + 30 * 24 * 3600 * 1000));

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

// Chamada à API de parceiros. key: undefined = sem header; null = chave errada.
async function api(path, { method = 'GET', body, rawBody, ...rest } = {}) {
  const key = 'key' in rest ? rest.key : API_KEY;
  const headers = {};
  if (key === null) headers['x-api-key'] = 'chave-errada';
  else if (key !== undefined) headers['x-api-key'] = key;
  let payload;
  if (rawBody !== undefined) {
    headers['content-type'] = 'application/json';
    payload = rawBody;
  } else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(base + path, { method, headers, body: payload });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // json permanece null; as asserções de content-type/corpo acusam.
  }
  return { status: res.status, contentType: res.headers.get('content-type') || '', json, text };
}

// Sessão web mínima (organizador/participante da seed) para montar cenários.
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

async function login(email, password) {
  const client = new Client();
  const res = await client.post('/login', { email, password });
  assert.equal(res.status, 303, `login de ${email}`);
  return client;
}
const organizerA = () => login('organizadora@catraca.dev', 'Organiza@123');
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

async function createPublishedEvent(overrides = {}) {
  const a = await organizerA();
  const eventId = await createEvent(a, overrides);
  await publish(a, eventId);
  return { organizer: a, eventId };
}

test('F4-C1: sem chave ou com chave errada, as três rotas respondem 401 unauthorized', async () => {
  const routes = [
    { path: '/api/partner/events' },
    {
      path: '/api/partner/events/qualquer/purchases',
      method: 'POST',
      body: { buyerEmail: 't@example.com', cardNumber: '4000000000000001' },
    },
    { path: '/api/partner/tickets/qualquer' },
  ];
  for (const route of routes) {
    for (const key of [undefined, null, '']) {
      const res = await api(route.path, { ...route, key });
      assert.equal(res.status, 401, `${route.method || 'GET'} ${route.path} key=${String(key)}`);
      assert.deepEqual(res.json, { error: 'unauthorized' });
      assert.match(res.contentType, /application\/json/);
    }
  }
});

test('F4-C2: listagem vazia sem eventos publicados', async () => {
  const res = await api('/api/partner/events');
  assert.equal(res.status, 200);
  assert.match(res.contentType, /application\/json/);
  assert.deepEqual(res.json, []);
});

async function waitTicketStatus(ticketId, expected, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    const res = await api(`/api/partner/tickets/${ticketId}`);
    assert.equal(res.status, 200, res.text);
    last = res.json;
    if (last.status === expected) return last;
    await sleep(25);
  }
  throw new Error(`ingresso ${ticketId} não chegou a ${expected} (último: ${JSON.stringify(last)})`);
}

const buyViaApi = (eventId, overrides = {}) =>
  api(`/api/partner/events/${eventId}/purchases`, {
    method: 'POST',
    body: { buyerEmail: 'parceiro@example.com', cardNumber: '4000000000000001', ...overrides },
  });

test('F4-C2/X-F2F4-1: listagem só publicados, campos e tipos do contrato', async () => {
  const a = await organizerA();
  const draftId = await createEvent(a, { name: 'Rascunho secreto' });
  const publishedId = await createEvent(a, { name: 'Show publicado', capacity: '2', price: '100,00' });
  await publish(a, publishedId);
  const cancelledId = await createEvent(a, { name: 'Show cancelado' });
  await publish(a, cancelledId);
  // Cancelamento é da F5; aqui o estado é simulado direto no banco.
  await pool.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [cancelledId]);

  const res = await api('/api/partner/events');
  assert.equal(res.status, 200);
  assert.match(res.contentType, /application\/json/);
  assert.equal(res.json.length, 1);
  const [event] = res.json;
  assert.equal(event.id, publishedId);
  assert.equal(typeof event.id, 'string');
  assert.equal(event.name, 'Show publicado');
  assert.match(event.startsAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00$/);
  assert.equal(event.priceCents, 10000);
  assert.ok(Number.isInteger(event.priceCents));
  assert.equal(event.availableSeats, 2);
  assert.ok(Number.isInteger(event.availableSeats));
  assert.ok(!res.text.includes(draftId));
  assert.ok(!res.text.includes(cancelledId));
});

test('F4-C3/C4: compra 202 pending ocupa vaga, confirma e é consultável', async () => {
  const { eventId } = await createPublishedEvent({ capacity: '2', price: '100,00' });

  process.env.GATEWAY_DELAY_MS = '600';
  const buy = await buyViaApi(eventId, { buyerEmail: 't2@example.com' });
  assert.equal(buy.status, 202, buy.text);
  assert.match(buy.contentType, /application\/json/);
  assert.equal(typeof buy.json.ticketId, 'string');
  assert.ok(buy.json.code.length >= 8);
  assert.equal(buy.json.status, 'pending');

  // Pendente já ocupa vaga (R05/R06).
  const list = await api('/api/partner/events');
  assert.equal(list.json.find((e) => e.id === eventId).availableSeats, 1);

  const pending = await api(`/api/partner/tickets/${buy.json.ticketId}`);
  assert.equal(pending.status, 200);
  assert.deepEqual(pending.json, {
    ticketId: buy.json.ticketId,
    code: buy.json.code,
    eventId,
    status: 'pending',
    checkedIn: false,
  });

  // Sem vínculo com participante; preço vigente gravado no ingresso.
  const { rows } = await pool.query(
    'SELECT participant_id, buyer_email, price_cents FROM tickets WHERE id = $1',
    [buy.json.ticketId],
  );
  assert.equal(rows[0].participant_id, null);
  assert.equal(rows[0].buyer_email, 't2@example.com');
  assert.equal(rows[0].price_cents, 10000);

  const confirmed = await waitTicketStatus(buy.json.ticketId, 'confirmed');
  assert.equal(confirmed.checkedIn, false);
});
