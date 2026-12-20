# F4 — API de parceiros: spec

Critérios no PRD: F4-C1 a F4-C5; cross-feature X-F2F4-1 e X-F3F4-1. Consome F2 e F3. Wave W4, em paralelo com a F5 (branch própria, integração por PR).

## Objetivo

Expor o contrato fixo da API de parceiros exatamente como especificado: três rotas autenticadas por chave, mesmos campos, status HTTP e códigos de erro, vendendo sobre o mesmo estoque de vagas da vitrine.

## Contrato fixo (fiel ao enunciado)

Toda rota exige header `X-Api-Key` com a chave documentada no README (`catraca-parceiro-dev`, chave de desenvolvimento local); sem ele ou com chave inválida: HTTP 401 com `{"error":"unauthorized"}`. IDs são strings, formato livre. `$API` é a mesma origem do produto: `http://127.0.0.1:3110`.

### `GET /api/partner/events`

200 com a lista de eventos publicados e não cancelados (R02). Cada item tem:

- `id` — string;
- `name` — nome do evento;
- `startsAt` — ISO com offset (ex.: `"2026-12-05T21:00:00-03:00"`; a data/hora do evento é formatada no fuso `America/Sao_Paulo`);
- `priceCents` — inteiro em centavos;
- `availableSeats` — vagas disponíveis conforme R05 (lotação − pendentes − confirmados; evento cancelado nem aparece na lista).

### `POST /api/partner/events/{eventId}/purchases`

Corpo JSON: `{"buyerEmail": "...", "cardNumber": "4000000000000001"}`.

- Sucesso: 202 com `{"ticketId": "...", "code": "...", "status": "pending"}` — nasce pendente, já ocupa vaga e responde sem esperar o gateway (R06).
- Ordem de verificação após a chave:
  1. corpo inválido (campo faltando, e-mail mal formado ou cartão sem 16 dígitos) → 422 `{"error":"invalid_request"}`;
  2. evento inexistente, rascunho ou cancelado → 404 `{"error":"event_not_available"}`;
  3. sem vaga → 409 `{"error":"sold_out"}` (R07).

### `GET /api/partner/tickets/{ticketId}`

Ingresso de qualquer canal (vitrine ou API): 200 com `ticketId`, `code`, `eventId`, `status` (`pending` | `confirmed` | `declined` | `cancelled` | `refunded`) e `checkedIn` (booleano; check-in é campo à parte, não status). Inexistente → 404 `{"error":"ticket_not_found"}`.

Compras via API não se vinculam a contas de participante (`participant_id` nulo, canal `partner`, `buyer_email` do corpo), mas contam para lotação, painel, check-in e cancelamento como as da vitrine.

## Decisões técnicas

- **Reuso do serviço de compra da F3**: a rota de compra chama o mesmo serviço transacional da vitrine (`SELECT ... FOR UPDATE` no evento, contagem de ocupadas, insert `pending`, gateway agendado pós-commit). É isso que garante estoque único entre canais e R07 sob simultaneidade também pela API: 30 compras simultâneas em evento de lotação 5 resultam em exatamente 5 respostas 202 e 25 respostas 409.
- **Ordem de verificação**: chave → corpo → disponibilidade do evento → vaga. A checagem de vaga acontece dentro da transação de compra; evento inexistente/rascunho/cancelado é detectado antes dela, sem criar ingresso. Corpo JSON malformado ou campo faltando é tratado como corpo inválido (422), nunca como erro 500.
- **Autenticação**: comparação da chave recebida com a chave configurada antes de qualquer outra verificação, nas três rotas, com a mesma resposta 401.
- **Respostas**: sempre JSON com os campos do contrato, sem campos obrigatórios faltando; `priceCents` e `availableSeats` como inteiros; `startsAt` com offset explícito.
- **Consulta de ingresso**: lê o estado atual do ingresso (incluindo transições do gateway e do cancelamento, F5) e o `checkedIn` derivado de `checked_in_at`.

## Fora desta feature

Qualquer rota além das três do contrato fixo; vínculo de compra de parceiro a conta de participante; cadastro de parceiros ou múltiplas chaves (uma chave de desenvolvimento local documentada basta).
