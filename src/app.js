import { createServer } from 'node:http';
import {
  authenticate,
  currentUser,
  registerParticipant,
  sessionClearCookieHeader,
  sessionSetCookieHeader,
} from './auth.js';
import { getPool } from './db.js';
import {
  createEvent,
  getOwnEvent,
  listOwnEvents,
  listPublishedEvents,
  publishEvent,
  updateEvent,
} from './domain/events.js';
import { cancelEvent, checkInTicket, getEventPanel } from './domain/management.js';
import { createPurchase, listTicketsForParticipant } from './domain/purchases.js';
import { DomainError } from './errors.js';
import { handlePartnerApi } from './partner-api.js';
import {
  homePage,
  loginPage,
  managementPage,
  myTicketsPage,
  newEventPage,
  organizerListPage,
  registerPage,
  simplePage,
} from './views.js';

function sendHtml(res, status, html, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...headers });
  res.end(html);
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

// Página de gestão sempre com o painel (R12) recalculado dos ingressos.
async function managementHtml(pool, user, event, options = {}) {
  const panel = await getEventPanel(pool, event);
  return managementPage({ user, event, panel, ...options });
}

function redirect(res, location, headers = {}) {
  res.writeHead(303, { Location: location, ...headers });
  res.end();
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64 * 1024) throw new DomainError('invalid_request', 413, 'Corpo muito grande.');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  const contentType = req.headers['content-type'] || '';
  if (contentType.includes('application/json')) {
    if (!raw) return {};
    try {
      return JSON.parse(raw);
    } catch {
      throw new DomainError('invalid_request', 422, 'JSON inválido.');
    }
  }
  return Object.fromEntries(new URLSearchParams(raw));
}

// Aplicação HTTP (mesma origem para vitrine e API de parceiros).
// As rotas da API de parceiros ficam em src/partner-api.js; check-in,
// painel e cancelamento vivem na página de gestão do organizador,
// reutilizando o domínio em src/domain/.
export function createApp(pool = getPool()) {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const path = url.pathname;
      const method = req.method;

      // API de parceiros (F4): autenticada por X-Api-Key, sem sessão.
      if (await handlePartnerApi(pool, req, res, path, method)) return;

      const user = await currentUser(pool, req);

      if (method === 'GET' && path === '/health') {
        return sendJson(res, 200, { ok: true });
      }

      // Vitrine pública (R02, R07)
      if (method === 'GET' && path === '/') {
        const events = await listPublishedEvents(pool);
        return sendHtml(res, 200, homePage({ user, events }));
      }

      // Conta de participante e sessão
      if (method === 'GET' && path === '/cadastro') {
        if (user) return redirect(res, '/');
        return sendHtml(res, 200, registerPage());
      }
      if (method === 'POST' && path === '/cadastro') {
        const body = await readBody(req);
        try {
          const created = await registerParticipant(pool, body);
          return redirect(res, '/', { 'Set-Cookie': sessionSetCookieHeader(created.id) });
        } catch (error) {
          if (error instanceof DomainError) {
            return sendHtml(
              res,
              error.status,
              registerPage({ error: error.message, values: body }),
            );
          }
          throw error;
        }
      }
      if (method === 'GET' && path === '/login') {
        if (user) return redirect(res, user.role === 'organizer' ? '/organizador' : '/');
        return sendHtml(res, 200, loginPage());
      }
      if (method === 'POST' && path === '/login') {
        const body = await readBody(req);
        try {
          const authenticated = await authenticate(pool, body);
          return redirect(res, authenticated.role === 'organizer' ? '/organizador' : '/', {
            'Set-Cookie': sessionSetCookieHeader(authenticated.id),
          });
        } catch (error) {
          if (error instanceof DomainError) {
            return sendHtml(res, error.status, loginPage({ error: error.message }));
          }
          throw error;
        }
      }
      if (method === 'POST' && path === '/logout') {
        return redirect(res, '/', { 'Set-Cookie': sessionClearCookieHeader() });
      }

      // Compra na vitrine (R05–R09)
      const buyMatch = path.match(/^\/eventos\/([^/]+)\/comprar$/);
      if (method === 'POST' && buyMatch) {
        if (!user) return redirect(res, '/login');
        if (user.role !== 'participant') {
          return sendHtml(
            res,
            403,
            simplePage({ user, title: 'Acesso negado', message: 'Somente participantes compram ingressos.' }),
          );
        }
        const body = await readBody(req);
        try {
          await createPurchase(
            decodeURIComponent(buyMatch[1]),
            { buyerEmail: user.email, participantId: user.id, cardNumber: body.cardNumber },
            pool,
          );
          return redirect(res, '/meus-ingressos');
        } catch (error) {
          if (error instanceof DomainError) {
            const events = await listPublishedEvents(pool);
            const message =
              error.code === 'sold_out' ? 'Ingressos esgotados' : error.message;
            return sendHtml(res, error.status, homePage({ user, events, error: message }));
          }
          throw error;
        }
      }

      if (method === 'GET' && path === '/meus-ingressos') {
        if (!user) return redirect(res, '/login');
        if (user.role !== 'participant') return redirect(res, '/organizador');
        const tickets = await listTicketsForParticipant(pool, user.id);
        return sendHtml(res, 200, myTicketsPage({ user, tickets }));
      }

      // Área do organizador (R13: participante/visitante fora)
      if (path === '/organizador' || path.startsWith('/organizador/')) {
        if (!user) return redirect(res, '/login');
        if (user.role !== 'organizer') {
          return sendHtml(
            res,
            403,
            simplePage({ user, title: 'Acesso negado', message: 'Área restrita a organizadores.' }),
          );
        }

        if (method === 'GET' && path === '/organizador') {
          const events = await listOwnEvents(pool, user.id);
          return sendHtml(res, 200, organizerListPage({ user, events }));
        }
        if (method === 'GET' && path === '/organizador/eventos/novo') {
          return sendHtml(res, 200, newEventPage({ user }));
        }
        if (method === 'POST' && path === '/organizador/eventos') {
          const body = await readBody(req);
          try {
            const event = await createEvent(pool, user.id, body);
            return redirect(res, `/organizador/eventos/${event.id}`);
          } catch (error) {
            if (error instanceof DomainError) {
              return sendHtml(res, error.status, newEventPage({ user, error: error.message, values: body }));
            }
            throw error;
          }
        }

        const managementMatch = path.match(/^\/organizador\/eventos\/([^/]+)$/);
        if (method === 'GET' && managementMatch) {
          const event = await getOwnEvent(pool, user.id, decodeURIComponent(managementMatch[1]));
          if (!event) {
            // URL direta de evento de outro organizador: nenhum dado exibido.
            return sendHtml(
              res,
              404,
              simplePage({ user, title: 'Evento não encontrado', message: 'Evento não encontrado.' }),
            );
          }
          return sendHtml(res, 200, await managementHtml(pool, user, event));
        }

        const editMatch = path.match(/^\/organizador\/eventos\/([^/]+)\/editar$/);
        if (method === 'POST' && editMatch) {
          const eventId = decodeURIComponent(editMatch[1]);
          const body = await readBody(req);
          try {
            await updateEvent(pool, user.id, eventId, body);
            return redirect(res, `/organizador/eventos/${eventId}`);
          } catch (error) {
            if (error instanceof DomainError) {
              const event = await getOwnEvent(pool, user.id, eventId);
              if (!event) {
                return sendHtml(
                  res,
                  404,
                  simplePage({ user, title: 'Evento não encontrado', message: 'Evento não encontrado.' }),
                );
              }
              return sendHtml(
                res,
                error.status,
                await managementHtml(pool, user, event, {
                  error: error.message,
                  values: body,
                }),
              );
            }
            throw error;
          }
        }

        const publishMatch = path.match(/^\/organizador\/eventos\/([^/]+)\/publicar$/);
        if (method === 'POST' && publishMatch) {
          const eventId = decodeURIComponent(publishMatch[1]);
          try {
            await publishEvent(pool, user.id, eventId);
            return redirect(res, `/organizador/eventos/${eventId}`);
          } catch (error) {
            if (error instanceof DomainError) {
              const event = await getOwnEvent(pool, user.id, eventId);
              if (!event) {
                return sendHtml(
                  res,
                  404,
                  simplePage({ user, title: 'Evento não encontrado', message: 'Evento não encontrado.' }),
                );
              }
              // Ex.: republicar cancelado (R11) volta à gestão com o erro.
              return sendHtml(
                res,
                error.status,
                await managementHtml(pool, user, event, { error: error.message }),
              );
            }
            throw error;
          }
        }

        // Check-in por código (R10): a resposta é a própria página de
        // gestão, com a mensagem exata e o painel já recalculado.
        const checkInMatch = path.match(/^\/organizador\/eventos\/([^/]+)\/check-?in$/);
        if (method === 'POST' && checkInMatch) {
          const eventId = decodeURIComponent(checkInMatch[1]);
          const body = await readBody(req);
          try {
            const result = await checkInTicket(
              pool,
              user.id,
              eventId,
              body.code ?? body.codigo ?? body.ticketCode,
            );
            const event = await getOwnEvent(pool, user.id, eventId);
            return sendHtml(
              res,
              200,
              await managementHtml(pool, user, event, {
                checkInMessage: result.message,
                checkInOk: result.ok,
              }),
            );
          } catch (error) {
            if (error instanceof DomainError) {
              return sendHtml(
                res,
                error.status,
                simplePage({ user, title: 'Evento não encontrado', message: 'Evento não encontrado.' }),
              );
            }
            throw error;
          }
        }

        // Cancelamento de evento publicado (R11), irreversível.
        const cancelMatch = path.match(/^\/organizador\/eventos\/([^/]+)\/cancelar$/);
        if (method === 'POST' && cancelMatch) {
          const eventId = decodeURIComponent(cancelMatch[1]);
          try {
            await cancelEvent(pool, user.id, eventId);
            return redirect(res, `/organizador/eventos/${eventId}`);
          } catch (error) {
            if (error instanceof DomainError) {
              const event = await getOwnEvent(pool, user.id, eventId);
              if (!event) {
                return sendHtml(
                  res,
                  404,
                  simplePage({ user, title: 'Evento não encontrado', message: 'Evento não encontrado.' }),
                );
              }
              return sendHtml(
                res,
                error.status,
                await managementHtml(pool, user, event, { error: error.message }),
              );
            }
            throw error;
          }
        }
      }

      return sendHtml(
        res,
        404,
        simplePage({ user, title: 'Página não encontrada', message: 'Página não encontrada.' }),
      );
    } catch (error) {
      console.error(error);
      if (!res.headersSent) {
        sendHtml(
          res,
          500,
          simplePage({ title: 'Erro interno', message: 'Algo deu errado. Tente novamente.' }),
        );
      } else {
        res.end();
      }
    }
  });
}
