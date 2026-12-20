# F4 — API de parceiros: contrato

Itens verificáveis por comando ou efeito observável. Quem avalia registra, para cada item, o veredito com evidência (saída de comando ou resposta HTTP).

## Pré-requisitos de ambiente

- Produto no ar com `./scripts/up.sh`, modo padrão do gateway; `$API` = `http://127.0.0.1:3110`; `$KEY` = `catraca-parceiro-dev`.
- Organizador A da seed (`organizadora@catraca.dev` / `Organiza@123`) para criar/publicar eventos pela interface; participante da seed para a compra de vitrine do item F4-V6.
- Datas de evento no mês seguinte. Nos comandos, `$E1` é o `id` do evento publicado, obtido na listagem.

## Itens verificáveis

- **F4-V1** — Sem header e com chave errada, as três rotas respondem 401 `{"error":"unauthorized"}`:
  `curl -s -w "\n%{http_code}\n" "$API/api/partner/events"`, o mesmo com `-H "X-Api-Key: errada"`, e idem para `POST $API/api/partner/events/$E1/purchases` e `GET $API/api/partner/tickets/qualquer`.
- **F4-V2** — Criar evento E1 (lotação 2, R$ 100,00) sem publicar: `curl -s -H "X-Api-Key: $KEY" "$API/api/partner/events"` não lista E1. Publicar E1: a listagem passa a mostrar E1 com `availableSeats` 2, `priceCents` 10000, `name` e `startsAt` em ISO com offset (ex.: `...-03:00`); guardar o `id` em `$E1`.
- **F4-V3** — Comprar pela API: `curl -s -w "\n%{http_code}\n" -X POST -H "X-Api-Key: $KEY" -H "Content-Type: application/json" -d '{"buyerEmail":"t2@example.com","cardNumber":"4000000000000001"}' "$API/api/partner/events/$E1/purchases"` responde 202 com `ticketId`, `code` e `status` `pending`, sem esperar o gateway; guardar `$T1`. A listagem passa a mostrar `availableSeats` 1 (pendente já ocupa vaga).
- **F4-V4** — Ordem de erros da compra, sempre com a chave válida: (a) `cardNumber` `"123"` → 422 `{"error":"invalid_request"}`; (b) campo faltando ou e-mail mal formado → 422; (c) corpo inválido em evento inexistente → 422 (corpo antes de evento); (d) corpo válido em evento inexistente → 404 `{"error":"event_not_available"}`; (e) corpo válido em evento rascunho → 404 `event_not_available`.
- **F4-V5** — Consultar o ingresso: `curl -s -H "X-Api-Key: $KEY" "$API/api/partner/tickets/$T1"` responde 200 com `ticketId`, `code`, `eventId` igual a `$E1`, `status` e `checkedIn` `false`; após até 5 s (final `0001`), `status` vira `confirmed`. Ticket inexistente → 404 `{"error":"ticket_not_found"}`.
- **F4-V6** — Estoque único entre canais: comprar E1 na vitrine como participante da seed (final `0001`) e anotar o código em "Meus ingressos"; a listagem da API reflete a vaga ocupada pela vitrine. Com E1 lotado (lotação 2, duas vagas ocupadas), nova compra pela API responde 409 `{"error":"sold_out"}` e a vitrine exibe "Ingressos esgotados".
- **F4-V7** — Concorrência em duas rodadas: criar e publicar E4 (lotação 5, R$ 10,00), guardar `$E4` e disparar 30 compras simultâneas contando os códigos HTTP:
  `seq 30 | xargs -P 30 -I{} curl -s -o /dev/null -w "%{http_code}\n" -X POST -H "X-Api-Key: $KEY" -H "Content-Type: application/json" -d '{"buyerEmail":"carga{}@example.com","cardNumber":"4000000000000001"}' "$API/api/partner/events/$E4/purchases" | sort | uniq -c`
  Resultado: exatamente 5 respostas 202 e 25 respostas 409. Repetir com evento novo E5 (lotação 5), mesmo resultado.

## Mapeamento critério do PRD → item do contrato

| Critério | Itens |
| --- | --- |
| F4-C1 | F4-V1 |
| F4-C2 | F4-V2 |
| F4-C3 | F4-V3, F4-V4, F4-V6, F4-V7 |
| F4-C4 | F4-V5 |
| F4-C5 | F4-V3, F4-V6 (painel/check-in/cancelamento da compra de API são exercitados no contrato da F5, itens F5-V3 e F5-V5) |
| X-F2F4-1 | F4-V2 |
| X-F3F4-1 | F4-V3, F4-V5, F4-V6, F4-V7 |
