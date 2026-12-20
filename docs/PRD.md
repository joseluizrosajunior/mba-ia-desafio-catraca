# PRD — Catraca (Desafio 311)

Produto mínimo para venda de ingressos de eventos pequenos (shows em bar, workshops, meetups): vitrine pública, compra por participante, venda por parceiros via API, check-in na porta, painel do organizador e cancelamento com estorno. Este PRD conecta as cinco features, declara o que cada uma provê e consome, o grafo de dependências, as waves de entrega, os critérios de aceite (incluindo critérios cross-feature por dependência) e o fora de escopo. As regras de negócio têm IDs R01–R13 e são citadas nos critérios para rastreabilidade.

Índice dos artefatos: [docs/README.md](README.md). Estado do projeto: [../estado.json](../estado.json).

## 1. Quem usa

- **Visitante**: sem login, vê a vitrine de eventos publicados.
- **Participante**: cria a própria conta (nome, e-mail, senha), entra, sai, compra ingressos na vitrine e vê os próprios ingressos em "Meus ingressos".
- **Organizador**: não se cadastra pelo produto; as contas vêm da seed. Cria e opera somente os próprios eventos.
- **Parceiro**: sistema externo que vende pela API de parceiros, autenticado por chave no header `X-Api-Key`.

## 2. Status do ingresso

| Rótulo na interface | Valor na API | Significado |
| --- | --- | --- |
| pendente | `pending` | compra criada, aguardando o gateway |
| confirmado | `confirmed` | gateway aprovou |
| recusado | `declined` | gateway recusou (vaga liberada) |
| cancelado | `cancelled` | estava pendente quando o evento foi cancelado |
| estornado | `refunded` | estava confirmado quando o evento foi cancelado |

Check-in não é status: é campo à parte (`checkedIn` na API).

## 3. Arquitetura decidida (resumo)

- Node.js LTS puro, ESM, sem framework web; HTML renderizado no servidor com formulários.
- Postgres em Docker Compose (somente o banco em container); a aplicação roda no Node da máquina de quem avalia. Driver `pg` como única dependência de runtime relevante.
- Um comando sobe tudo (`scripts/up.sh`): sobe o Postgres, aplica migrations, roda a seed idempotente e inicia o servidor em `http://127.0.0.1:3110`. Produto (`$WEB`) e API de parceiros (`$API`) ficam na mesma origem: `$WEB = $API = http://127.0.0.1:3110`.
- `scripts/down.sh` derruba tudo o que a subida iniciou; `scripts/gates.sh` roda os testes automatizados e as checagens do projeto.
- Sessões por cookie assinado; senhas com hash `scrypt`.
- Preço em centavos no banco (`price_cents`); exibição em reais (R$).
- Lotação sob simultaneidade (R07) garantida no banco: transação com `SELECT ... FOR UPDATE` na linha do evento, contagem das vagas ocupadas e inserção do ingresso na mesma transação.
- Gateway simulado assíncrono em processo (`setTimeout` conforme o final do cartão), com transição condicional: a resposta só muda o status se o ingresso ainda estiver pendente e o evento não estiver cancelado — resposta tardia não muda status após cancelamento (R11).
- Seed: organizador A `organizadora@catraca.dev` / `Organiza@123`; organizador B `organizadorb@catraca.dev` / `Organiza@123`; participante `participante@catraca.dev` / `Participa@123`; chave de parceiro `catraca-parceiro-dev` (chave de desenvolvimento local, sem valor fora deste ambiente).

## 4. Gateway de pagamento simulado (modo padrão)

Responde pelo final do cartão de 16 dígitos:

| Final do cartão | Resultado | Atraso |
| --- | --- | --- |
| `0001` | aprovado | 2–5 s |
| `0002` | recusado | 2–5 s |
| `0003` | aprovado | 30–40 s |
| `0004` | recusado | 30–40 s |
| qualquer outro | recusado | 2–5 s |

Cartão fora do formato de 16 dígitos: compra rejeitada antes de criar o ingresso. O atraso pode ser configurável no ambiente de testes, desde que o modo padrão siga esta tabela. Nenhuma chave real de pagamento é usada.

## 5. API de parceiros (contrato fixo, resumo)

Detalhe completo na spec/contrato da F4. Toda rota exige header `X-Api-Key` com a chave documentada; sem ele ou com chave inválida: HTTP 401 com `{"error":"unauthorized"}`. IDs são strings, formato livre.

- `GET /api/partner/events` → 200, lista de eventos publicados e não cancelados, com `id`, `name`, `startsAt` (ISO com offset, ex. `"2026-12-05T21:00:00-03:00"`), `priceCents` (inteiro em centavos) e `availableSeats` (R05).
- `POST /api/partner/events/{eventId}/purchases` com JSON `{"buyerEmail": "...", "cardNumber": "4000000000000001"}` → 202 com `{"ticketId": "...", "code": "...", "status": "pending"}`. Ordem de verificação após a chave: corpo inválido (campo faltando, e-mail mal formado ou cartão sem 16 dígitos) → 422 `{"error":"invalid_request"}`; evento inexistente/rascunho/cancelado → 404 `{"error":"event_not_available"}`; sem vaga → 409 `{"error":"sold_out"}`.
- `GET /api/partner/tickets/{ticketId}` (ingresso de qualquer canal) → 200 com `ticketId`, `code`, `eventId`, `status`, `checkedIn`. Inexistente → 404 `{"error":"ticket_not_found"}`.

Compras via API não se vinculam a contas de participante, mas contam para lotação, painel, check-in e cancelamento como as da vitrine.

## 6. Features

### F1 — Fundação e harness

**Escopo**: subida/derrubada/gates com um comando cada, seed (2 organizadores + 1 participante), autenticação e sessões, `AGENTS.md`/`CLAUDE.md`.

- **Provê**: ambiente executável de clone limpo (`scripts/up.sh`, `scripts/down.sh`, `scripts/gates.sh`); banco Postgres migrado; contas da seed e chave de parceiro documentadas; cadastro/login/logout de participante e login de organizador com sessão por cookie assinado; identidade e papel (organizador/participante) disponíveis para as demais features; `AGENTS.md` como porta de entrada com comandos, regras do projeto e mapa dos artefatos.
- **Consome**: nada das outras features (é a base).

Critérios de aceite:

- **F1-C1** — De clone limpo, um único comando de subida deixa o produto acessível em `$WEB` (`http://127.0.0.1:3110`) com a seed carregada, sem nenhum outro passo.
- **F1-C2** — Um único comando de derrubada encerra tudo o que a subida iniciou: nenhuma porta aberta pela subida responde e nenhum container do projeto permanece rodando; derrubar e subir de novo funciona sem erro.
- **F1-C3** — Um único comando de gates passa na branch principal e roda os testes automatizados do projeto.
- **F1-C4** — A seed cria dois organizadores e um participante, pode rodar de novo sem erro (idempotente) e as credenciais e a chave de parceiro estão documentadas; organizador não se cadastra pelo produto.
- **F1-C5** — Participante cria a própria conta (nome, e-mail, senha), entra e sai; organizador entra com a conta da seed; senhas ficam com hash `scrypt` e a sessão é por cookie assinado.
- **F1-C6** — `AGENTS.md` na raiz traz comandos de subir/derrubar/gates, regras do projeto e mapa dos artefatos; `CLAUDE.md`, se existir, apenas aponta para o `AGENTS.md`.
- **F1-C7** — O modo padrão usa o gateway simulado, sem chave real de pagamento, e o produto sobe e vende nesse modo.

### F2 — Eventos e vitrine

**Escopo**: CRUD de eventos do organizador, publicar, página de gestão com URL própria, vitrine pública. Regras R01, R02, R03, R04, R13.

- **Provê**: eventos com nome, data/hora de início, local, lotação e preço (R01); ciclo rascunho → publicado (R02); página de gestão por evento com URL própria (R04), que hospeda edição, publicação e, nas features seguintes, cancelamento, check-in e painel; vitrine pública só com publicados e não cancelados (R02); isolamento entre organizadores (R13).
- **Consome**: da F1, autenticação/sessões, papéis e contas da seed; da F3 (apenas para validar R03), a contagem de vagas ocupadas definida em R05.

Critérios de aceite:

- **F2-C1** (R01) — Evento tem nome, data/hora de início, local, lotação inteira ≥ 1 e preço em reais > 0; data de início no passado é rejeitada ao criar e ao editar.
- **F2-C2** (R02) — Todo evento nasce rascunho; rascunho não aparece na vitrine; só evento publicado e não cancelado aparece na vitrine.
- **F2-C3** (R03) — Lotação nunca fica menor que as vagas ocupadas (R05): reduzir abaixo das ocupadas é rejeitado e aumentar é aceito; mudança de preço vale só para compras posteriores.
- **F2-C4** (R04) — Cada evento tem página de gestão com URL própria, onde o organizador edita e publica (e, com a F5, cancela, faz check-in e vê o painel).
- **F2-C5** (R13) — Cada organizador só vê/opera os próprios eventos, inclusive acessando diretamente a URL de gestão de evento de outro organizador (sem exibir nome, números ou ingressos dele); participante e visitante não acessam a área de organizador.

### F3 — Compra e gateway

**Escopo**: compra do participante na vitrine, "Meus ingressos", gateway simulado assíncrono, vagas. Regras R05, R06, R07, R08, R09.

- **Provê**: compra de um único ingresso que nasce pendente, já ocupa vaga e responde sem esperar o gateway (R06); contagem de vagas ocupadas/disponíveis (R05); recusa por lotação esgotada sem nunca passar da lotação, nem sob compras simultâneas (R07); transições do gateway aprovado/recusado com liberação de vaga na recusa (R08); código único por ingresso e "Meus ingressos" com evento, status e código (R09); serviço de compra reutilizável pela API de parceiros (F4).
- **Consome**: da F1, sessão do participante e ambiente; da F2, eventos publicados, preço e lotação vigentes.

Critérios de aceite:

- **F3-C1** (R05, R06) — Cada compra é de um único ingresso, nasce pendente, já ocupa vaga e é respondida sem esperar o gateway (assíncrona); vagas ocupadas = pendentes + confirmados e disponíveis = lotação − ocupadas (em evento cancelado, disponíveis = 0).
- **F3-C2** (R07) — Sem vaga, a compra é recusada e a vitrine exibe "Ingressos esgotados" (no lugar da compra ou como resposta à tentativa); ocupadas nunca passam da lotação, nem sob compras simultâneas.
- **F3-C3** (R08) — Gateway aprovando leva o ingresso a confirmado; recusando leva a recusado e libera a vaga, nos prazos e finais da tabela do gateway simulado (seção 4).
- **F3-C4** (R09) — Cada ingresso tem código único; em "Meus ingressos", o participante vê evento, status e código de cada ingresso comprado.
- **F3-C5** — Cartão sem 16 dígitos é rejeitado antes de criar o ingresso (nenhum ingresso nasce e nenhuma vaga é ocupada).
- **F3-C6** (R03) — O valor pago fica registrado no ingresso com o preço vigente no momento da compra, para a receita do painel (R12) não mudar com edições posteriores de preço.

### F4 — API de parceiros

**Escopo**: o contrato fixo da seção 5 (listagem de eventos, compra, consulta de ingresso), com autenticação por chave.

- **Provê**: as três rotas do contrato fixo com campos, status HTTP e códigos de erro exatos; venda por parceiro integrada ao mesmo estoque de vagas da vitrine.
- **Consome**: da F2, eventos publicados e não cancelados, preço e lotação; da F3, o serviço de compra, a contagem de vagas, as transições do gateway e os códigos de ingresso.

Critérios de aceite:

- **F4-C1** — As três rotas exigem `X-Api-Key` válida; sem header ou com chave inválida, as três respondem HTTP 401 com `{"error":"unauthorized"}`.
- **F4-C2** (R02, R05) — `GET /api/partner/events` responde 200 com os eventos publicados e não cancelados, campos `id`, `name`, `startsAt` (ISO com offset), `priceCents` (inteiro em centavos) e `availableSeats` conforme R05; rascunho e cancelado não aparecem.
- **F4-C3** (R06, R07) — `POST /api/partner/events/{eventId}/purchases` responde 202 com `ticketId`, `code` e `status: "pending"` sem esperar o gateway; após a chave, a ordem de verificação é: corpo inválido → 422 `invalid_request`; evento inexistente/rascunho/cancelado → 404 `event_not_available`; sem vaga → 409 `sold_out`.
- **F4-C4** (R09) — `GET /api/partner/tickets/{ticketId}` responde 200 com `ticketId`, `code`, `eventId`, `status` e `checkedIn` para ingresso de qualquer canal; inexistente → 404 `{"error":"ticket_not_found"}`.
- **F4-C5** (R05, R12) — Compras via API não se vinculam a contas de participante, mas contam para lotação, painel, check-in e cancelamento como as da vitrine.

### F5 — Check-in, painel e cancelamento

**Escopo**: check-in com mensagens exatas, painel do evento e cancelamento com estorno. Regras R10, R11, R12.

- **Provê**: check-in na página de gestão com a ordem e as mensagens exatas de R10; cancelamento irreversível de evento publicado com transição de ingressos em até 10 segundos (R11); painel com confirmados, pendentes, check-ins, vagas disponíveis, receita e estornados (R12).
- **Consome**: da F2, a página de gestão com URL própria e o isolamento do organizador (R04, R13); da F3, ingressos de todos os canais, status, códigos, preço pago por ingresso e a garantia de que resposta tardia do gateway não altera status após cancelamento.

Critérios de aceite:

- **F5-C1** (R10) — No check-in, vale a primeira situação verdadeira, nesta ordem, com a mensagem exata: (1) código inexistente ou de outro evento → "Ingresso inválido para este evento"; (2) evento cancelado → "Evento cancelado"; (3) ingresso não confirmado → "Ingresso não confirmado"; (4) ingresso já passou pelo check-in → "Ingresso já utilizado"; (5) nenhuma das anteriores → "Entrada liberada".
- **F5-C2** (R11) — O organizador pode cancelar evento publicado; o cancelamento é irreversível: o evento sai da vitrine e da API, não vende mais, não pode ser editado nem republicado.
- **F5-C3** (R11) — Em até 10 segundos do cancelamento, confirmados viram estornados e pendentes viram cancelados; resposta tardia do gateway não muda nenhum desses status.
- **F5-C4** (R12) — A página de gestão mostra o painel contando vendas da vitrine e da API: Confirmados (inclusive já com check-in), Pendentes, Check-ins, Vagas disponíveis (R05), Receita (soma do valor pago pelos confirmados, com preço vigente em cada compra) e Estornados.
- **F5-C5** (R04, R10, R12) — Check-in e painel vivem na página de gestão do evento; um check-in liberado passa a contar em Check-ins sem sair de Confirmados.

## 7. Grafo de dependências

Seta `A --> B` significa "B consome de A" (A precisa estar pronta antes de B).

```mermaid
graph TD
    F1[F1 fundação e harness] --> F2[F2 eventos e vitrine]
    F1 --> F3[F3 compra e gateway]
    F2 --> F3
    F2 --> F4[F4 API de parceiros]
    F3 --> F4
    F2 --> F5[F5 check-in, painel e cancelamento]
    F3 --> F5
```

Dependências (7): F1→F2, F1→F3, F2→F3, F2→F4, F3→F4, F2→F5, F3→F5. A validação de R03 na F2 usa a contagem de ocupadas de R05, cuja implementação é da F3; essa leitura cruzada é coberta pelo critério cross-feature X-F2F3-1 e não cria uma dependência F3→F2 no grafo de entrega (a F2 entrega a regra de edição e a F3 entrega a contagem que a alimenta).

## 8. Waves de entrega

| Wave | Features | Modo |
| --- | --- | --- |
| W1 | F1 | sequencial |
| W2 | F2 | sequencial |
| W3 | F3 | sequencial |
| W4 | F4, F5 | **em paralelo**, cada feature em sua branch, integradas à branch principal por PRs |

Justificativa: F2 consome a fundação da F1 e F3 consome eventos publicados da F2, então W1–W3 são sequenciais por dependência direta. F4 e F5 consomem o mesmo par F2+F3, mas atuam em superfícies distintas — F4 nas rotas `/api/partner/*` e F5 na página de gestão (check-in, painel, cancelamento) — o que permite a execução em paralelo na W4, cada uma em sua branch, com integração por PRs; conflito de merge é esperado e resolvido na integração. A prova do paralelismo é a lista de commits dos PRs: o primeiro commit de cada PR da W4 é anterior ao último commit do outro.

## 9. Critérios cross-feature (um por dependência)

- **X-F1F2-1** (F1→F2; R13) — Com as contas da seed da F1, o organizador A cria e publica um evento e o organizador B não o vê na própria lista nem pela URL direta de gestão; sem a autenticação da F1, a área de organizador da F2 não é acessível.
- **X-F1F3-1** (F1→F3; R06, R09) — O participante da seed (e um participante recém-cadastrado) entra com a sessão da F1, compra na vitrine e vê o ingresso em "Meus ingressos"; visitante sem login não conclui compra.
- **X-F2F3-1** (F2→F3; R02, R03, R05) — Só evento publicado e não cancelado aceita compra na vitrine; preço e lotação definidos na F2 governam a compra da F3, e reduzir a lotação abaixo das ocupadas (contagem da F3) é rejeitado na edição da F2.
- **X-F2F4-1** (F2→F4; R02, R05) — A listagem da API espelha a visibilidade da vitrine: rascunho fora, publicado dentro com `priceCents` e `availableSeats` fiéis ao evento da F2, cancelado fora.
- **X-F3F4-1** (F3→F4; R05, R06, R07, R08) — Vitrine e API dividem o mesmo estoque: compra pela API ocupa vaga vista na vitrine (e vice-versa), `sold_out` vale para o conjunto, a transição do gateway aparece na consulta do ingresso e ingresso comprado na vitrine é consultável pela API.
- **X-F2F5-1** (F2→F5; R04, R11, R13) — Cancelamento, check-in e painel operam na página de gestão criada pela F2, só para o organizador dono; após cancelar, a mesma página não permite editar nem republicar o evento.
- **X-F3F5-1** (F3→F5; R10, R11, R12) — Ingressos da vitrine e da API alimentam painel, check-in e cancelamento: receita usa o preço pago registrado na compra, check-in reconhece o código emitido na compra e, no cancelamento, pendentes/confirmados transitam sem que a resposta tardia do gateway os altere.

## 10. Rastreabilidade das regras

| Regra | Critérios que a citam |
| --- | --- |
| R01 | F2-C1 |
| R02 | F2-C2, F4-C2, X-F2F3-1, X-F2F4-1 |
| R03 | F2-C3, F3-C6, X-F2F3-1 |
| R04 | F2-C4, F5-C5, X-F2F5-1 |
| R05 | F3-C1, F4-C2, F4-C5, X-F2F3-1, X-F2F4-1, X-F3F4-1 |
| R06 | F3-C1, F4-C3, X-F1F3-1, X-F3F4-1 |
| R07 | F3-C2, F4-C3, X-F3F4-1 |
| R08 | F3-C3, X-F3F4-1 |
| R09 | F3-C4, F4-C4, X-F1F3-1 |
| R10 | F5-C1, F5-C5, X-F3F5-1 |
| R11 | F5-C2, F5-C3, X-F2F5-1, X-F3F5-1 |
| R12 | F4-C5, F5-C4, X-F3F5-1 |
| R13 | F2-C5, X-F1F2-1, X-F2F5-1 |

## 11. Fora de escopo

- Deploy ou ambiente além do local.
- Gateway real, e-mail e notificações.
- App mobile e qualidade visual (nenhum critério avalia design).
- Cadastro de organizador pelo produto (contas de organizador vêm só da seed).
- Mais de um ingresso por compra, mapa de assentos, cancelamento ou transferência pelo participante.
- Atualização em tempo real (recarregar a página basta).
- Fuso horário livre (o fluxo usa datas com pelo menos um dia de folga).

## 12. Artefatos por feature

Cada feature tem `spec.md` (decisões técnicas), `plano.md` (etapas) e `contrato.md` (itens verificáveis e mapeamento critério → item) em `docs/features/<id>-<slug>/`; os relatórios de avaliação de cada feature ficam na mesma pasta, e o [estado.json](../estado.json) aponta, para cada feature, o status e o relatório de avaliação mais recente. O índice completo está em [docs/README.md](README.md).
