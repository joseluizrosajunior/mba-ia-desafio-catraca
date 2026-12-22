import {
  EVENT_STATUS_LABELS,
  TICKET_STATUS_LABELS,
  errorBlock,
  esc,
  formatDateTime,
  formatMoney,
  layout,
  noticeBlock,
  toDateTimeLocalValue,
} from './html.js';
import { availableSeats } from './domain/events.js';

export function homePage({ user, events, error = '', notice = '' }) {
  const cards = events.length
    ? events
        .map((event) => {
          const soldOut = event.availableSeats <= 0;
          let action = '';
          if (soldOut) {
            action = '<p><strong>Ingressos esgotados</strong></p>';
          } else if (user?.role === 'participant') {
            action = `
              <form method="post" action="/eventos/${esc(event.id)}/comprar">
                <label>Cartão (16 dígitos)
                  <input name="cardNumber" inputmode="numeric" autocomplete="cc-number"
                         placeholder="4000000000000001" required>
                </label>
                <button type="submit">Comprar ingresso</button>
              </form>`;
          } else if (!user) {
            action = '<p><a href="/login">Entrar</a> para comprar.</p>';
          }
          return `
          <section class="card">
            <h2>${esc(event.name)}</h2>
            <p>${esc(formatDateTime(event.startsAt))} · ${esc(event.venue)}</p>
            <p>Preço: ${esc(formatMoney(event.priceCents))}</p>
            <p>Vagas disponíveis: ${event.availableSeats}</p>
            ${action}
          </section>`;
        })
        .join('\n')
    : '<p>Nenhum evento publicado no momento.</p>';
  return layout({
    title: 'Eventos',
    user,
    body: `<h1>Eventos</h1>${errorBlock(error)}${noticeBlock(notice)}${cards}`,
  });
}

export function loginPage({ user = null, error = '', notice = '' } = {}) {
  return layout({
    title: 'Entrar',
    user,
    body: `
      <h1>Entrar</h1>
      ${errorBlock(error)}${noticeBlock(notice)}
      <form method="post" action="/login">
        <label>E-mail <input name="email" type="email" required></label>
        <label>Senha <input name="password" type="password" required></label>
        <button type="submit">Entrar</button>
      </form>
      <p>Ainda não tem conta? <a href="/cadastro">Criar conta de participante</a></p>`,
  });
}

export function registerPage({ error = '', values = {} } = {}) {
  return layout({
    title: 'Criar conta',
    user: null,
    body: `
      <h1>Criar conta de participante</h1>
      ${errorBlock(error)}
      <form method="post" action="/cadastro">
        <label>Nome <input name="name" value="${esc(values.name || '')}" required></label>
        <label>E-mail <input name="email" type="email" value="${esc(values.email || '')}" required></label>
        <label>Senha <input name="password" type="password" required></label>
        <button type="submit">Criar conta</button>
      </form>`,
  });
}

export function myTicketsPage({ user, tickets }) {
  const rows = tickets.length
    ? `<table>
        <thead><tr><th>Evento</th><th>Data</th><th>Status</th><th>Código</th></tr></thead>
        <tbody>
        ${tickets
          .map(
            (ticket) => `<tr>
              <td>${esc(ticket.eventName)}</td>
              <td>${esc(formatDateTime(ticket.startsAt))}</td>
              <td>${esc(TICKET_STATUS_LABELS[ticket.status] || ticket.status)}</td>
              <td><code>${esc(ticket.code)}</code></td>
            </tr>`,
          )
          .join('\n')}
        </tbody>
      </table>`
    : '<p>Você ainda não comprou ingressos.</p>';
  return layout({ title: 'Meus ingressos', user, body: `<h1>Meus ingressos</h1>${rows}` });
}

export function organizerListPage({ user, events, notice = '' }) {
  const rows = events.length
    ? `<table>
        <thead><tr><th>Evento</th><th>Data</th><th>Status</th><th>Vagas disponíveis</th><th></th></tr></thead>
        <tbody>
        ${events
          .map(
            (event) => `<tr>
              <td>${esc(event.name)}</td>
              <td>${esc(formatDateTime(event.startsAt))}</td>
              <td>${esc(EVENT_STATUS_LABELS[event.status] || event.status)}</td>
              <td>${availableSeats(event, event.occupied)}</td>
              <td><a href="/organizador/eventos/${esc(event.id)}">Gerenciar</a></td>
            </tr>`,
          )
          .join('\n')}
        </tbody>
      </table>`
    : '<p>Você ainda não criou eventos.</p>';
  return layout({
    title: 'Meus eventos',
    user,
    body: `<h1>Meus eventos</h1>${noticeBlock(notice)}
      <p><a href="/organizador/eventos/novo">Novo evento</a></p>${rows}`,
  });
}

function eventFields(values = {}) {
  return `
    <label>Nome <input name="name" value="${esc(values.name || '')}" required></label>
    <label>Data/hora de início
      <input name="startsAt" type="datetime-local" value="${esc(values.startsAt || '')}" required>
    </label>
    <label>Local <input name="venue" value="${esc(values.venue || '')}" required></label>
    <label>Lotação <input name="capacity" type="number" min="1" step="1"
      value="${esc(values.capacity ?? '')}" required></label>
    <label>Preço (R$) <input name="price" inputmode="decimal"
      value="${esc(values.price ?? '')}" placeholder="100,00" required></label>`;
}

export function newEventPage({ user, error = '', values = {} }) {
  return layout({
    title: 'Novo evento',
    user,
    body: `<h1>Novo evento</h1>${errorBlock(error)}
      <form method="post" action="/organizador/eventos">
        ${eventFields(values)}
        <button type="submit">Criar evento (rascunho)</button>
      </form>`,
  });
}

// R12: painel com rótulos exatos, contando vitrine e API.
function panelSection(panel) {
  if (!panel) return '';
  return `
      <section>
        <h2>Painel</h2>
        <ul>
          <li>Confirmados: ${panel.confirmed}</li>
          <li>Pendentes: ${panel.pending}</li>
          <li>Check-ins: ${panel.checkIns}</li>
          <li>Vagas disponíveis: ${panel.availableSeats}</li>
          <li>Receita: ${esc(formatMoney(panel.revenueCents))}</li>
          <li>Estornados: ${panel.refunded}</li>
        </ul>
      </section>`;
}

// R10: campo de check-in na gestão. Em evento cancelado, "Evento
// cancelado" aparece em destaque e o campo continua disponível, para a
// ordem das mensagens valer por completo (código inválido em evento
// cancelado responde "Ingresso inválido para este evento").
function checkInSection(event, checkInMessage, checkInOk) {
  const result = checkInMessage
    ? `<p class="${checkInOk ? 'notice' : 'error'}">${esc(checkInMessage)}</p>`
    : '';
  const cancelled = event.status === 'cancelled' ? '<p><strong>Evento cancelado</strong></p>' : '';
  return `
      <section>
        <h2>Check-in</h2>
        ${cancelled}
        ${result}
        <form method="post" action="/organizador/eventos/${esc(event.id)}/check-in">
          <label>Código do ingresso
            <input name="code" autocomplete="off" placeholder="Código do ingresso" required>
          </label>
          <button type="submit">Fazer check-in</button>
        </form>
      </section>`;
}

// R11: cancelar só aparece para evento publicado (rascunho não cancela;
// cancelado não cancela de novo, não edita nem republica).
function cancelSection(event) {
  if (event.status !== 'published') return '';
  return `
      <section>
        <h2>Cancelar evento</h2>
        <p>Cancelar é irreversível: o evento sai da vitrine, confirmados são
           estornados e pendentes são cancelados.</p>
        <form method="post" action="/organizador/eventos/${esc(event.id)}/cancelar">
          <button type="submit">Cancelar evento</button>
        </form>
      </section>`;
}

export function managementPage({
  user,
  event,
  panel = null,
  checkInMessage = '',
  checkInOk = false,
  error = '',
  notice = '',
  values = null,
}) {
  const formValues = values || {
    name: event.name,
    startsAt: toDateTimeLocalValue(event.startsAt),
    venue: event.venue,
    capacity: event.capacity,
    price: (event.priceCents / 100).toFixed(2).replace('.', ','),
  };
  const publishForm =
    event.status === 'draft'
      ? `<form method="post" action="/organizador/eventos/${esc(event.id)}/publicar">
           <button type="submit">Publicar evento</button>
         </form>`
      : '';
  const editForm =
    event.status === 'cancelled'
      ? '<p>Evento cancelado não pode ser editado nem republicado.</p>'
      : `<h2>Editar evento</h2>
         <form method="post" action="/organizador/eventos/${esc(event.id)}/editar">
           ${eventFields(formValues)}
           <button type="submit">Salvar alterações</button>
         </form>`;
  return layout({
    title: event.name,
    user,
    body: `
      <h1>${esc(event.name)}</h1>
      ${errorBlock(error)}${noticeBlock(notice)}
      <p>Status: ${esc(EVENT_STATUS_LABELS[event.status] || event.status)}</p>
      <p>${esc(formatDateTime(event.startsAt))} · ${esc(event.venue)}</p>
      <p>Preço: ${esc(formatMoney(event.priceCents))}</p>
      <p>Lotação: ${event.capacity} · Vagas ocupadas: ${event.occupied} ·
         Vagas disponíveis: ${availableSeats(event, event.occupied)}</p>
      ${panelSection(panel)}
      ${checkInSection(event, checkInMessage, checkInOk)}
      ${publishForm}
      ${editForm}
      ${cancelSection(event)}
      <p><a href="/organizador">Voltar para meus eventos</a></p>`,
  });
}

export function simplePage({ user = null, title, message }) {
  return layout({ title, user, body: `<h1>${esc(title)}</h1><p>${esc(message)}</p>` });
}
