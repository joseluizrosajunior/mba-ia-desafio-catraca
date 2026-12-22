export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function formatMoney(cents) {
  // Normaliza o espaço não separável do Intl para espaço comum ("R$ 350,00").
  return (cents / 100)
    .toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
    .replace(/\u00a0/g, ' ');
}

const dateTimeFormat = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatDateTime(date) {
  return dateTimeFormat.format(new Date(date));
}

// Valor para <input type="datetime-local"> no fuso America/Sao_Paulo.
export function toDateTimeLocalValue(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(date));
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

export const TICKET_STATUS_LABELS = {
  pending: 'pendente',
  confirmed: 'confirmado',
  declined: 'recusado',
  cancelled: 'cancelado',
  refunded: 'estornado',
};

export const EVENT_STATUS_LABELS = {
  draft: 'rascunho',
  published: 'publicado',
  cancelled: 'cancelado',
};

export function layout({ title, user, body }) {
  const nav = user
    ? `
      <span>Olá, ${esc(user.name)}</span>
      ${user.role === 'organizer' ? '<a href="/organizador">Meus eventos</a>' : '<a href="/meus-ingressos">Meus ingressos</a>'}
      <form method="post" action="/logout" style="display:inline"><button type="submit">Sair</button></form>`
    : '<a href="/login">Entrar</a> <a href="/cadastro">Criar conta</a>';
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} — Catraca</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 2rem auto; max-width: 860px; padding: 0 1rem; line-height: 1.45; }
  header { display: flex; gap: 1rem; align-items: center; justify-content: space-between; border-bottom: 1px solid #ccc; padding-bottom: .5rem; }
  nav { display: flex; gap: 1rem; align-items: center; flex-wrap: wrap; }
  .card { border: 1px solid #ccc; border-radius: 8px; padding: 1rem; margin: 1rem 0; }
  label { display: block; margin: .6rem 0; }
  input { padding: .4rem; width: 100%; max-width: 420px; box-sizing: border-box; }
  button { padding: .45rem 1rem; cursor: pointer; }
  .error { color: #b00020; font-weight: 600; }
  .notice { color: #146c2e; font-weight: 600; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #ccc; padding: .45rem; text-align: left; }
  code { font-size: 1.05em; }
</style>
</head>
<body>
<header>
  <strong><a href="/">Catraca</a></strong>
  <nav>${nav}</nav>
</header>
<main>
${body}
</main>
</body>
</html>`;
}

export function errorBlock(message) {
  return message ? `<p class="error">${esc(message)}</p>` : '';
}

export function noticeBlock(message) {
  return message ? `<p class="notice">${esc(message)}</p>` : '';
}
