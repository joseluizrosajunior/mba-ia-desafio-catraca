# F5 — Check-in, painel e cancelamento: spec

Critérios no PRD: F5-C1 a F5-C5; cross-feature X-F2F5-1 e X-F3F5-1. Regras R10, R11, R12. Consome F2 e F3. Wave W4, em paralelo com a F4 (branch própria, integração por PR).

## Objetivo

Na página de gestão do evento, o organizador faz check-in pelo código com mensagens exatas, vê o painel de vendas dos dois canais e pode cancelar o evento publicado com estorno dos confirmados e cancelamento dos pendentes.

## Decisões técnicas

### Check-in (R10)

Na página de gestão (`/organizador/eventos/{id}`), o organizador informa o código do ingresso. Vale a **primeira** situação verdadeira, nesta ordem, definindo a mensagem exata exibida:

1. código inexistente ou de outro evento → **"Ingresso inválido para este evento"**;
2. evento cancelado → **"Evento cancelado"**;
3. ingresso não confirmado (pendente, recusado, cancelado ou estornado) → **"Ingresso não confirmado"**;
4. ingresso já passou pelo check-in → **"Ingresso já utilizado"**;
5. nenhuma das anteriores → **"Entrada liberada"**, e o check-in é registrado (`checked_in_at`).

Decisões de implementação:

- O campo de check-in continua disponível mesmo em evento cancelado, para a ordem acima ser exercitável por completo (código inválido em evento cancelado responde a mensagem 1, não a 2).
- A busca do código é restrita ao evento da página: código válido de outro evento cai na situação 1, sem revelar dados do outro evento.
- Registrar o check-in é uma atualização condicional (só grava `checked_in_at` se ainda nulo e o ingresso estiver confirmado), para duas leituras simultâneas do mesmo código liberarem uma única entrada; a segunda recebe "Ingresso já utilizado".
- Check-in não muda o `status` do ingresso: confirmado com check-in continua confirmado (e conta em Confirmados e em Check-ins no painel; `checkedIn` na API passa a `true`).

### Cancelamento (R11)

- Só evento publicado pode ser cancelado, pelo organizador dono, na página de gestão. É irreversível: o evento sai da vitrine e da listagem da API, não vende mais (vitrine sem compra; API responde 404 `event_not_available`), não pode ser editado nem republicado — a página de gestão de evento cancelado não oferece edição/publicação e as ações correspondentes são recusadas no servidor.
- Na mesma transação do cancelamento (portanto bem dentro dos 10 segundos exigidos): ingressos `confirmed` viram `refunded` (estornados) e ingressos `pending` viram `cancelled` (cancelados). Ingressos já `declined` não mudam.
- Resposta tardia do gateway não muda nenhum desses status: a transição do gateway (F3) é condicional a ingresso ainda `pending` e evento não cancelado, então um pendente cancelado continua `cancelled` mesmo quando o gateway aprovaria depois, e um estornado continua `refunded`.

### Painel (R12)

Na página de gestão, contando vendas da vitrine e da API juntas, derivados sempre dos ingressos (sem contador denormalizado):

- **Confirmados**: ingressos `confirmed`, inclusive já com check-in;
- **Pendentes**: ingressos `pending`;
- **Check-ins**: confirmados que já passaram pelo check-in (`checked_in_at` não nulo);
- **Vagas disponíveis**: conforme R05 (lotação − pendentes − confirmados; em evento cancelado, 0);
- **Receita**: soma do `price_cents` registrado em cada ingresso confirmado (preço vigente no momento de cada compra, R03), exibida em R$ — estornados e pendentes não contam;
- **Estornados**: ingressos `refunded`.

Exemplo de conferência: evento de lotação 3 vendido a R$ 100,00 (2 ingressos confirmados) e, após subir o preço para R$ 150,00, mais 1 confirmado — painel: Confirmados 3, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 350,00, Estornados 0. Após cancelar um evento com 1 confirmado e 1 pendente: Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00, Estornados 1.

### Acesso

Tudo nesta feature vive atrás do isolamento da F2 (R13): somente o organizador dono vê painel, faz check-in e cancela; a URL direta de outro organizador, participante ou visitante não exibe nome, números nem ingressos do evento.

## Interfaces consumidas

- Da F2: página de gestão com URL própria, status do evento e isolamento por organizador.
- Da F3: ingressos de todos os canais com status, código, preço pago e a transição condicional do gateway.

## Fora desta feature

Cancelar rascunho (R11 trata de evento publicado), desfazer cancelamento, estorno por gateway real e notificações — fora do escopo do produto.
