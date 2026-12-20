# F3 — Compra e gateway: plano

Wave W3 (consome F1 e F2). Critérios: F3-C1 a F3-C6, X-F1F3-1 e X-F2F3-1 no [PRD](../../PRD.md).

## Etapas

1. **Migration de ingressos**: tabela `tickets` com status, código único, canal, e-mail do comprador, participante opcional, `price_cents` da compra e `checked_in_at` nulo.
2. **Serviço de compra transacional**: validação do cartão (16 dígitos) antes de criar ingresso; transação com `SELECT ... FOR UPDATE` no evento, conferência de publicado/não cancelado, contagem de ocupadas e inserção `pending` (R05–R07).
3. **Gateway simulado**: agendamento pós-commit com `setTimeout` pela tabela de finais/prazos; transição condicional (só se ainda `pending` e evento não cancelado); atraso configurável só para testes, padrão fiel à tabela.
4. **Compra na vitrine**: formulário de cartão para participante logado, "Ingressos esgotados" sem vaga, visitante direcionado ao login.
5. **"Meus ingressos"**: lista do participante com evento, status em português e código (R09).
6. **Testes automatizados**: compra nasce pendente e confirma com final `0001`; recusa com `0002` libera a vaga; cartão inválido não cria ingresso; rascunho não aceita compra; rajada simultânea em lotação 5 resulta em exatamente 5 aceitas; preço registrado é o vigente na compra.
7. **Verificação manual pelo contrato**: executar os itens de `contrato.md`, incluindo a rajada de concorrência repetida em evento novo, e registrar evidências.

## Riscos e cuidados

- Corrida entre contagem e inserção sem trava estoura a lotação: a trava é na linha do evento, dentro da mesma transação da contagem e do insert (R07).
- Agendar o gateway antes do commit pode transicionar ingresso ainda invisível: agendar somente após o commit.
- Transição do gateway sem condição sobrescreve cancelamento: atualização condicional obrigatória (prepara R11).
- Código duplicado sob simultaneidade: constraint única + nova geração em colisão.
