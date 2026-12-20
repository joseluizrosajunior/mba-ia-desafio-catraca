# F5 — Check-in, painel e cancelamento: contrato

Itens verificáveis por comando ou efeito observável. Quem avalia registra, para cada item, o veredito com evidência (saída de comando, resposta HTTP ou captura de tela).

## Pré-requisitos de ambiente

- Produto no ar com `./scripts/up.sh`, modo padrão do gateway (finais `0003`/`0004` respondem em 30–40 s); `$WEB` e `$API` = `http://127.0.0.1:3110`; `$KEY` = `catraca-parceiro-dev`.
- Contas da seed: organizador A `organizadora@catraca.dev` / `Organiza@123`; organizador B `organizadorb@catraca.dev` / `Organiza@123`; participante `participante@catraca.dev` / `Participa@123`.
- Compras pela API usam `curl -s -X POST -H "X-Api-Key: $KEY" -H "Content-Type: application/json" -d '{"buyerEmail":"...","cardNumber":"..."}' "$API/api/partner/events/$EVENTO/purchases"`; consulta de ingresso: `curl -s -H "X-Api-Key: $KEY" "$API/api/partner/tickets/$TICKET"`. Datas de evento no mês seguinte.

## Itens verificáveis

- **F5-V1** — Painel e receita com preço vigente por compra: como A, criar e publicar E1 (lotação 2, R$ 100,00); comprar 1 ingresso na vitrine como participante (final `0001`, código C1) e 1 pela API (final `0001`), aguardar confirmações. Como A, tentar reduzir a lotação para 1 (rejeitado); mudar preço para R$ 150,00 e lotação para 3 (aceito); comprar mais 1 pela API (final `0001`) e aguardar confirmação. Painel de E1: Confirmados 3, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 350,00, Estornados 0.
- **F5-V2** — Mensagens exatas do check-in em E1 (página de gestão, como A): código C1 → "Entrada liberada"; C1 de novo → "Ingresso já utilizado"; código de ingresso recusado (comprar em outro evento publicado com final `0002`, aguardar a recusa e usar o código dele no próprio evento) → "Ingresso não confirmado"; código `ZZZZZZZZ` → "Ingresso inválido para este evento". Após o primeiro check-in, o painel de E1 mostra Check-ins 1 e Confirmados continua 3.
- **F5-V3** — Código de outro evento: como B, criar e publicar E2 (lotação 1, R$ 20,00), comprar pela API com final `0001` e anotar o código C3; como A, informar C3 no check-in de E1 → "Ingresso inválido para este evento". A compra de API de E2 conta no painel de E2 (Confirmados 1 após a confirmação).
- **F5-V4** — Isolamento da gestão: com a URL de gestão de E1 guardada, como B, como participante da seed e deslogado, abrir a URL: nenhum dado de E1 (nome, números do painel, ingressos) é exibido.
- **F5-V5** — Cancelamento com pendente lento: como A, criar e publicar E3 (lotação 5, R$ 50,00), guardar `$E3`; comprar pela API com final `0003` (`$T5`, aprovado em 30–40 s) e logo depois com final `0001` (`$T6`, código C6); aguardar T6 `confirmed` e, antes de 30 s da compra de T5, cancelar E3 na página de gestão. Conferir: E3 sai da vitrine e da listagem da API; compra de E3 pela API responde 404 `{"error":"event_not_available"}`; em até 10 s, T6 está `refunded` e T5 está `cancelled`; a gestão de E3 não permite editar nem republicar.
- **F5-V6** — Resposta tardia e painel pós-cancelamento: após 45 s da compra de T5, T5 continua `cancelled` (a aprovação tardia do gateway não muda o status). Check-in de E3 com C6 → "Evento cancelado"; código `ZZZZZZZZ` em E3 → "Ingresso inválido para este evento" (a ordem de R10 vale mesmo cancelado). Painel de E3: Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00, Estornados 1.

## Mapeamento critério do PRD → item do contrato

| Critério | Itens |
| --- | --- |
| F5-C1 | F5-V2, F5-V3, F5-V6 |
| F5-C2 | F5-V5 |
| F5-C3 | F5-V5, F5-V6 |
| F5-C4 | F5-V1, F5-V3, F5-V6 |
| F5-C5 | F5-V1, F5-V2 |
| X-F2F5-1 | F5-V4, F5-V5 |
| X-F3F5-1 | F5-V1, F5-V2, F5-V5, F5-V6 |
