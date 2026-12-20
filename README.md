# Catraca

Venda de ingressos para eventos pequenos (shows em bar, workshops, meetups):
vitrine pública, compra de ingresso com gateway de pagamento simulado, área
do organizador e API de parceiros.

## Como rodar

Pré-requisitos: Node.js LTS (≥ 20), Docker (com Compose) e Git. Nenhuma
chave de pagamento real é necessária: o gateway é simulado.

```bash
bash scripts/up.sh      # sobe tudo: banco, migrations, seed e servidor
bash scripts/down.sh    # derruba servidor e containers do projeto
bash scripts/gates.sh   # gates: checagens sintáticas + testes automatizados
```

`scripts/up.sh` funciona de um clone limpo, sem outro passo, e pode rodar de
novo com tudo no ar (reaplica migrations e a seed idempotente e mantém o
servidor). O servidor roda em background; log e pid ficam em `.catraca/`
(fora do git). `scripts/down.sh` encerra o servidor e os containers do
projeto — nenhuma porta aberta pela subida continua respondendo.
`scripts/gates.sh` roda os testes contra um banco de teste isolado via
Compose (porta `54330`, configurável com `CATRACA_TEST_DB_PORT`) e o derruba
ao final; com `TEST_DATABASE_URL` definida, usa esse banco.

Portas configuráveis: produto em `PORT` (padrão `3110`), banco no host em
`CATRACA_DB_PORT` (padrão `54329`).

## Endereços

- `$WEB` (produto): `http://127.0.0.1:3110`
- `$API` (API de parceiros): `http://127.0.0.1:3110` (mesma origem do produto)

## Credenciais

Contas criadas pela seed (rodar a seed de novo não duplica nem quebra):

| Conta | E-mail | Senha |
| --- | --- | --- |
| Organizador A | `organizadora@catraca.dev` | `Organiza@123` |
| Organizador B | `organizadorb@catraca.dev` | `Organiza@123` |
| Participante | `participante@catraca.dev` | `Participa@123` |

- Chave de parceiro (`$KEY`, header `X-Api-Key`): `catraca-parceiro-dev`

Organizador não se cadastra pelo produto; participante cria a própria conta
em `/cadastro`. Cartões do gateway simulado têm 16 dígitos e respondem pelo
final: `0001` aprovado em 2–5s, `0002` recusado em 2–5s, `0003` aprovado em
30–40s, `0004` recusado em 30–40s, qualquer outro final recusado em 2–5s
(ex.: `4000000000000001`).

## Mapa dos artefatos

- **PRD**: [`docs/PRD.md`](docs/PRD.md) — features, o que cada uma provê e
  consome, grafo de dependências, waves, critérios de aceite (com as regras
  R01–R13) e fora de escopo.
- **Features** (spec, plano, contrato e relatórios de avaliação em cada pasta):
  - F1 fundação e harness: [`docs/features/f1-fundacao-e-harness/`](docs/features/f1-fundacao-e-harness/)
  - F2 eventos e vitrine: [`docs/features/f2-eventos-e-vitrine/`](docs/features/f2-eventos-e-vitrine/)
  - F3 compra e gateway: [`docs/features/f3-compra-e-gateway/`](docs/features/f3-compra-e-gateway/)
  - F4 API de parceiros: [`docs/features/f4-api-de-parceiros/`](docs/features/f4-api-de-parceiros/)
  - F5 check-in, painel e cancelamento: [`docs/features/f5-checkin-painel-e-cancelamento/`](docs/features/f5-checkin-painel-e-cancelamento/)
- **Estado do projeto**: [`estado.json`](estado.json) — status de cada
  feature e caminho do relatório de avaliação mais recente.
- **Guia dos agentes**: [`AGENTS.md`](AGENTS.md) (comandos, regras do projeto
  e mapa dos artefatos); [`CLAUDE.md`](CLAUDE.md) aponta para ele.
- **Código**: `src/` (domínio em `src/domain/`), testes em `test/`,
  harness em `scripts/` e `docker-compose.yml`.
- **PRs da wave paralela (W4)**: F4 em
  [PR #1](https://github.com/joseluizrosajunior/mba-ia-desafio-catraca/pull/1)
  e F5 em
  [PR #3](https://github.com/joseluizrosajunior/mba-ia-desafio-catraca/pull/3),
  ambos mergeados na `main` (o PR #2, primeira abertura da F5, foi fechado
  por conflito de merge em `src/app.js` após a entrada da F4 e substituído
  pelo PR #3 com a integração do roteador).

## Decisões

- **Stack**: Node.js ESM puro, sem framework web (`node:http`, HTML
  renderizado no servidor com formulários e escape de HTML), Postgres via
  Docker Compose (só o banco em container) com o driver `pg`. A máquina de
  quem avalia só precisa de Node LTS e Docker; sem framework, há menos
  superfície para quebrar e o fluxo inteiro (vitrine, área do organizador e
  API) fica na mesma origem. Sessão por cookie assinado com HMAC (segredo
  gerado em `.catraca/`, fora do git) e senhas com scrypt.
- **R07 sob concorrência**: toda compra (vitrine ou API de parceiros) passa
  pela mesma função de domínio, que abre uma transação, trava a linha do
  evento com `SELECT ... FOR UPDATE`, conta as vagas ocupadas (pendentes +
  confirmados) dentro da transação e só insere o ingresso se houver vaga;
  sem vaga, responde `sold_out`. A trava serializa as compras simultâneas do
  mesmo evento, então as ocupadas nunca passam da lotação. A prova está nos
  testes automatizados: 30 compras simultâneas em evento de lotação 5
  resultam em exatamente 5 ingressos criados e 25 recusas `sold_out`.
- **Gateway assíncrono**: a compra nasce `pending` já ocupando a vaga e a
  resposta não espera o gateway. Um temporizador aplica o resultado depois
  do atraso do final do cartão (2–5s ou 30–40s) com uma atualização
  condicional — só muda o ingresso se ele ainda estiver pendente e o evento
  não estiver cancelado — de modo que a resposta tardia nunca altera um
  ingresso de evento cancelado. Recusa libera a vaga porque `declined` não
  conta como ocupada. O preço vigente no momento da compra fica gravado no
  ingresso, para a receita do painel usar o preço de cada compra.
- **Avaliação isolada do implementador**: cada feature é avaliada contra o
  seu contrato por um agente avaliador com contexto separado de quem
  implementou, gerando um relatório novo na pasta da feature (data, commit
  avaliado, ferramenta/modelo e veredito por item com evidência); relatórios
  não são alterados depois de criados e o `estado.json` aponta para o mais
  recente de cada feature.
