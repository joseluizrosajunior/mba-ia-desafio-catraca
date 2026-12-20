# F4 — API de parceiros: plano

Wave W4, em paralelo com a F5 (branch própria, integração à branch principal por PR; conflito de merge é esperado). Consome F2 e F3. Critérios: F4-C1 a F4-C5, X-F2F4-1 e X-F3F4-1 no [PRD](../../PRD.md).

## Etapas

1. **Autenticação por chave**: middleware/verificação de `X-Api-Key` nas três rotas, resposta 401 `{"error":"unauthorized"}` sem header ou com chave inválida, antes de qualquer outra checagem.
2. **Listagem de eventos**: `GET /api/partner/events` com publicados e não cancelados, `startsAt` ISO com offset, `priceCents` inteiro e `availableSeats` por R05.
3. **Compra**: `POST /api/partner/events/{eventId}/purchases` com a ordem de verificação chave → corpo (422) → evento (404) → vaga (409), chamando o serviço de compra da F3 e respondendo 202 `pending`.
4. **Consulta de ingresso**: `GET /api/partner/tickets/{ticketId}` para qualquer canal, com `status` e `checkedIn`; 404 `ticket_not_found` para inexistente.
5. **Testes automatizados**: as três rotas sem chave e com chave errada (401); corpo inválido (422) antes de evento inexistente (404) antes de esgotado (409); listagem sem rascunho/cancelado; compra pela API ocupando vaga da vitrine e ingresso da vitrine consultável pela API; rajada de 30 compras simultâneas em lotação 5 → 5× 202 e 25× 409, em duas rodadas.
6. **Verificação manual pelo contrato**: executar os `curl` de `contrato.md` contra o produto no ar e registrar as respostas como evidência.

## Riscos e cuidados

- Ordem de verificação trocada reprova o contrato fixo mesmo com os códigos certos: testar combinações (corpo inválido + evento inexistente → 422; evento rascunho + sem vaga → 404).
- Duplicar a lógica de compra em vez de reusar a da F3 quebra o estoque único entre canais: uma só implementação transacional.
- Formato de `startsAt` sem offset ou `priceCents` como decimal: validar tipos e formato nos testes.
