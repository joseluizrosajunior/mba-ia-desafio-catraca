# F2 — Eventos e vitrine: spec

Critérios no PRD: F2-C1 a F2-C5; cross-feature X-F1F2-1. Regras R01, R02, R03, R04, R13. Consome F1. Wave W2.

## Objetivo

O organizador cria, edita e publica os próprios eventos; cada evento tem página de gestão com URL própria; a vitrine pública mostra somente eventos publicados e não cancelados.

## Decisões técnicas

### Modelo de dados

Tabela `events`: `id` (string, formato livre — UUID), `organizer_id` (FK para `users`), `name`, `starts_at` (`timestamptz`), `location`, `capacity` (inteiro, `CHECK capacity >= 1`), `price_cents` (inteiro, `CHECK price_cents > 0`), `status` (`draft` | `published` | `cancelled`), timestamps de criação/atualização. O preço é digitado em reais na interface e convertido para centavos inteiros no banco; a exibição formata em R$.

### Regras aplicadas

- **R01**: nome, data/hora de início, local, lotação inteira ≥ 1 e preço > 0 são obrigatórios; data de início no futuro é exigida ao criar e ao editar — data passada rejeita a operação inteira com mensagem clara, sem gravar nada. A data/hora digitada é interpretada no fuso `America/Sao_Paulo` (fuso livre está fora de escopo; o fluxo usa datas com pelo menos um dia de folga).
- **R02**: todo evento nasce `draft`. Publicar muda para `published`. A vitrine lista somente `published` (cancelado, estado introduzido pela F5, também fica fora). Rascunho não aparece na vitrine nem aceita compra.
- **R03**: ao editar, a nova lotação não pode ser menor que as vagas ocupadas (pendentes + confirmados, R05 — contagem provida pela F3); reduzir abaixo das ocupadas é rejeitado e aumentar é aceito. A checagem roda em transação com `SELECT ... FOR UPDATE` na linha do evento, a mesma trava usada pela compra (F3), para não correr com compras simultâneas. Mudança de preço grava o novo `price_cents` do evento e vale só para compras posteriores — ingressos já comprados guardam o preço pago (F3-C6).
- **R04**: página de gestão com URL própria por evento (`/organizador/eventos/{id}`), de onde o organizador edita e publica; a mesma página hospeda, com a F5, cancelamento, check-in e painel.
- **R13**: toda consulta e operação da área de organizador é filtrada por `organizer_id` da sessão. Acessar diretamente a URL de gestão de evento de outro organizador responde sem exibir nome, números ou ingressos dele (resposta genérica de não encontrado, sem vazar existência). Participante e visitante não acessam a área de organizador (redirecionamento para login ou recusa, sem dados).

### Rotas e telas

- `GET /` — vitrine pública: eventos publicados e não cancelados, com nome, data/hora, local, preço em R$ e caminho para compra (compra em si é da F3).
- `GET /organizador` — lista somente os eventos do organizador da sessão, com status de cada um.
- `GET/POST /organizador/eventos/novo` — formulário de criação (nasce rascunho).
- `GET /organizador/eventos/{id}` — página de gestão (R04).
- `POST /organizador/eventos/{id}/editar` — edição com validações de R01/R03.
- `POST /organizador/eventos/{id}/publicar` — publica um rascunho. Evento cancelado (F5) não pode ser republicado nem editado.

HTML renderizado no servidor com formulários; recarregar a página basta (sem atualização em tempo real). Qualidade visual não é critério.

## Interfaces providas às outras features

- Eventos publicados com preço (`price_cents`) e lotação (`capacity`) vigentes, consumidos pela compra (F3) e pela listagem da API (F4).
- Página de gestão com URL própria, consumida por check-in/painel/cancelamento (F5).
- Visibilidade pública (publicado e não cancelado) como fonte única para vitrine e API.

## Fora desta feature

Compra e gateway (F3), API de parceiros (F4), check-in, painel e cancelamento (F5) — a página de gestão desta feature ainda não exibe painel nem check-in.
