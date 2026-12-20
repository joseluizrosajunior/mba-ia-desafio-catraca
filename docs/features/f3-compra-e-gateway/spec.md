# F3 — Compra e gateway: spec

Critérios no PRD: F3-C1 a F3-C6; cross-feature X-F1F3-1 e X-F2F3-1. Regras R05, R06, R07, R08, R09 (e R03 pelo preço registrado). Consome F1 e F2. Wave W3.

## Objetivo

Participante compra um ingresso por vez na vitrine; a compra nasce pendente ocupando vaga, o gateway simulado responde de forma assíncrona aprovando ou recusando, e a lotação nunca é ultrapassada, nem sob compras simultâneas.

## Decisões técnicas

### Modelo de dados

Tabela `tickets`: `id` (string — UUID), `event_id` (FK), `participant_id` (FK para `users`, nulo em compra de parceiro), `buyer_email`, `channel` (`vitrine` | `partner`), `code` (único, gerado na compra), `status` (`pending` | `confirmed` | `declined` | `cancelled` | `refunded`), `price_cents` (preço vigente no momento da compra, copiado do evento), `checked_in_at` (nulo até o check-in, F5), timestamps.

### Vagas (R05)

Vagas ocupadas = ingressos `pending` + `confirmed` do evento. Disponíveis = lotação − ocupadas; em evento cancelado, disponíveis = 0. Não há contador denormalizado: a contagem é sempre derivada dos ingressos, para painel, vitrine e API nunca divergirem.

### Compra (R06) e lotação sob simultaneidade (R07)

Serviço único de compra, reutilizado pela vitrine (esta feature) e pela API de parceiros (F4):

1. Validar o cartão: exatamente 16 dígitos; fora disso, rejeitar antes de criar ingresso ou ocupar vaga.
2. Transação no Postgres: `SELECT ... FOR UPDATE` na linha do evento (serializa compras e edições de lotação do mesmo evento); conferir que o evento está publicado e não cancelado; contar ocupadas (`pending` + `confirmed`); se ocupadas ≥ lotação, encerrar sem criar ingresso (esgotado); senão inserir o ingresso `pending` com código único e `price_cents` vigente, e confirmar a transação.
3. Só depois do commit, agendar a resposta do gateway simulado e responder ao comprador sem esperar por ela: a compra nasce pendente, já ocupa vaga e a resposta é assíncrona (R06).

Como a contagem e a inserção acontecem sob a trava da linha do evento, ocupadas nunca passam da lotação, nem com 30 compras simultâneas em evento de lotação 5: exatamente 5 nascem pendentes e 25 recebem esgotado. Na vitrine, sem vaga a interface exibe "Ingressos esgotados" (no lugar da compra ou como resposta à tentativa); na API, o mesmo serviço responde `sold_out` (F4).

### Gateway simulado assíncrono (R08)

Em processo, com `setTimeout` conforme o final do cartão, no modo padrão:

| Final | Resultado | Atraso |
| --- | --- | --- |
| `0001` | aprovado → `confirmed` | 2–5 s |
| `0002` | recusado → `declined`, vaga liberada | 2–5 s |
| `0003` | aprovado → `confirmed` | 30–40 s |
| `0004` | recusado → `declined`, vaga liberada | 30–40 s |
| outro | recusado → `declined`, vaga liberada | 2–5 s |

O atraso pode ser configurável no ambiente de testes (variável de ambiente), desde que o modo padrão siga a tabela. A transição é condicional em uma única atualização: só muda o status se o ingresso ainda estiver `pending` **e** o evento não estiver cancelado. Assim, resposta tardia após cancelamento (F5/R11) não altera `cancelled`/`refunded`, e uma recusa libera a vaga automaticamente por sair da contagem de ocupadas.

### Código e "Meus ingressos" (R09)

Cada ingresso tem código único (gerado na compra, com unicidade garantida por constraint no banco e nova tentativa em caso de colisão), usado no check-in (F5). Em "Meus ingressos", o participante vê, de cada ingresso comprado, o evento, o status (rótulo em português: pendente, confirmado, recusado, cancelado, estornado) e o código. Somente os ingressos do próprio participante aparecem.

### Telas e rotas

- Na vitrine, evento publicado com vaga oferece compra ao participante logado (formulário com número do cartão); sem vaga, exibe "Ingressos esgotados". Visitante sem login é direcionado a entrar/cadastrar antes de comprar.
- `POST /eventos/{id}/comprar` — compra de um ingresso (R06: um por compra, sem quantidade).
- `GET /meus-ingressos` — lista do participante da sessão (R09). Recarregar mostra o status atualizado após a resposta do gateway (sem tempo real).

## Interfaces providas às outras features

- Serviço de compra transacional e contagem de vagas (R05/R07), consumidos pela API (F4).
- Ingressos com status, código, canal e preço pago, consumidos por painel, check-in e cancelamento (F5) e pela consulta de ingresso da API (F4).
- Garantia de transição condicional do gateway, da qual o cancelamento (R11) depende.

## Fora desta feature

Rotas da API de parceiros (F4) e check-in/painel/cancelamento (F5). Mais de um ingresso por compra, mapa de assentos e cancelamento pelo participante estão fora do escopo do produto.
