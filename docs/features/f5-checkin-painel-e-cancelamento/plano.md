# F5 — Check-in, painel e cancelamento: plano

Wave W4, em paralelo com a F4 (branch própria, integração à branch principal por PR; conflito de merge é esperado). Consome F2 e F3. Critérios: F5-C1 a F5-C5, X-F2F5-1 e X-F3F5-1 no [PRD](../../PRD.md).

## Etapas

1. **Painel na página de gestão**: consultas derivadas dos ingressos para Confirmados, Pendentes, Check-ins, Vagas disponíveis (R05), Receita (soma do preço pago dos confirmados) e Estornados (R12), contando vitrine e API.
2. **Check-in**: formulário de código na página de gestão com a ordem e as mensagens exatas de R10; registro condicional de `checked_in_at` para liberar uma única entrada por código.
3. **Cancelamento**: ação para evento publicado, transacional — evento `cancelled`, confirmados → `refunded`, pendentes → `cancelled`; edição, republicação e venda recusadas a partir daí (R11).
4. **Conferência da resposta tardia**: garantir, com a transição condicional do gateway da F3, que ingresso cancelado/estornado não muda quando o gateway responde depois.
5. **Testes automatizados**: as cinco mensagens de R10 na ordem (incluindo código de outro evento e código inválido em evento cancelado); painel do exemplo R$ 350,00; cancelamento com confirmado + pendente e painel pós-cancelamento; evento cancelado fora da vitrine/API e sem edição.
6. **Verificação manual pelo contrato**: executar os itens de `contrato.md` (incluindo os tempos de 30–45 s do gateway lento) e registrar evidências.

## Riscos e cuidados

- Ordem das mensagens de R10: código inválido vence evento cancelado; testar a combinação, não só cada mensagem isolada.
- Receita contando estornado ou usando o preço atual do evento em vez do preço pago: somar somente `confirmed`, pelo `price_cents` do ingresso.
- Cancelamento em duas etapas visíveis (evento some mas ingressos demoram): uma transação só, dentro dos 10 segundos de R11.
- Check-in duplicado simultâneo liberando duas entradas: atualização condicional em `checked_in_at`.
