# AGENTS.md — Catraca

Porta de entrada para agentes que trabalham neste repositório. Leia este
arquivo, o `README.md` e a spec/plano/contrato da feature em que for mexer
(em `docs/features/`) antes de alterar código.

## Comandos

Pré-requisitos: Node.js LTS (≥ 20), Docker (com Compose) e Git.

| Ação | Comando |
| --- | --- |
| Subir tudo (banco, migrations, seed e servidor) | `bash scripts/up.sh` |
| Derrubar tudo (servidor e containers do projeto) | `bash scripts/down.sh` |
| Gates (checagens sintáticas + testes automatizados) | `bash scripts/gates.sh` |
| Só os testes (precisa de `TEST_DATABASE_URL`) | `npm test` |
| Servidor em primeiro plano (banco já no ar) | `npm start` |

- Produto e API na mesma origem: `http://127.0.0.1:3110`
  (`PORT`/`HOST` configuráveis; porta do banco no host via
  `CATRACA_DB_PORT`, padrão `54329`).
- `scripts/up.sh` é idempotente: rodar de novo com tudo no ar reaplica
  migrations/seed e mantém o servidor. Estado local (pid, log e segredo de
  sessão) fica em `.catraca/`, fora do git.
- `scripts/gates.sh` sobe um banco de teste isolado via Compose
  (projeto `catraca-test`, porta `CATRACA_TEST_DB_PORT`, padrão `54330`) e o
  derruba ao final; se `TEST_DATABASE_URL` estiver definida, usa esse banco.
- Credenciais da seed e chave de parceiro: ver `README.md`.

## Stack e arquitetura

- Node.js ESM puro, sem framework web: `node:http`, HTML renderizado no
  servidor com formulários e escape de HTML (`src/html.js`).
- Postgres via Docker Compose (só o banco em container), driver `pg`.
- Sessão por cookie assinado (HMAC; segredo em `.catraca/session-secret` ou
  `SESSION_SECRET`), senhas com scrypt (`src/auth.js`).
- Gateway de pagamento simulado pelo final do cartão, assíncrono
  (`src/domain/purchases.js`). `GATEWAY_DELAY_MS` fixa o atraso apenas em
  testes; sem ele valem os intervalos do brief (2–5s / 30–40s).

```
src/
  config.js          configuração e segredo de sessão
  db.js              pool Postgres, schema e migrations
  auth.js            senhas, sessão, cadastro/login
  errors.js          DomainError com código estável
  html.js            escape, layout, formatação
  views.js           páginas (vitrine, conta, organizador)
  app.js             roteador HTTP (mesma origem)
  partner-api.js     API de parceiros (F4, contrato fixo)
  server.js          ponto de entrada
  seed.js            contas da seed (idempotente)
  migrate.js         aplica o schema
  domain/
    events.js        eventos, vagas, validação (R01–R05, R13)
    purchases.js     compra, gateway simulado (R05–R09)
    management.js    painel, check-in e cancelamento (R10–R12)
test/                testes de integração (node:test) contra Postgres real
scripts/             up.sh, down.sh, gates.sh
```

## Regras do projeto

- As regras de negócio têm IDs R01–R13 (ver `docs/PRD.md`). Não mude
  comportamento coberto por uma regra sem atualizar spec/contrato da feature.
- Vagas ocupadas = ingressos `pending` + `confirmed` (R05). Compra é sempre
  pela função de domínio `createPurchase(eventId, { buyerEmail,
  participantId, cardNumber }, pool)` — vitrine e API de parceiros usam a
  mesma função, que garante a lotação com transação e
  `SELECT ... FOR UPDATE` no evento (R07) e grava o preço pago no ingresso.
- Transição do gateway é condicional: só muda ingresso ainda `pending` de
  evento não cancelado (prepara R11).
- Status: `events.status` ∈ `draft|published|cancelled`;
  `tickets.status` ∈ `pending|confirmed|declined|cancelled|refunded`;
  check-in é `tickets.checked_in_at` (não é status).
- Organizador não se cadastra pelo produto; contas vêm da seed
  (`src/seed.js`). Cada organizador só vê/opera os próprios eventos,
  inclusive por URL direta (R13) — consultas da área do organizador sempre
  filtram por `organizer_id`.
- Todo dado de usuário exibido em HTML passa por `esc()` (`src/html.js`).
- Sem dependências novas sem necessidade: hoje só `pg`.
- Rode `bash scripts/gates.sh` antes de considerar uma mudança pronta;
  comportamento novo entra com teste em `test/`.

## Mapa de artefatos

- `README.md` — como rodar, endereços, credenciais, mapa e decisões.
- `docs/PRD.md` — PRD com features, dependências, waves e critérios.
- `docs/features/<feature>/` — `spec.md`, `plano.md`, `contrato.md` e
  relatórios de avaliação de cada feature.
- `estado.json` — status de cada feature e caminho do relatório mais recente.
- `AGENTS.md` — este arquivo (o `CLAUDE.md` aponta para ele).
