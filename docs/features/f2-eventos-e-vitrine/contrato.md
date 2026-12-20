# F2 — Eventos e vitrine: contrato

Itens verificáveis por comando ou efeito observável. Quem avalia registra, para cada item, o veredito com evidência (saída de comando, resposta HTTP ou captura de tela).

## Pré-requisitos de ambiente

- Produto no ar com `./scripts/up.sh`; `$WEB` = `http://127.0.0.1:3110`.
- Contas da seed: organizador A `organizadora@catraca.dev` / `Organiza@123`; organizador B `organizadorb@catraca.dev` / `Organiza@123`; participante `participante@catraca.dev` / `Participa@123`.
- Datas de evento sempre com pelo menos um dia de folga (ex.: mês seguinte), exceto nos itens que testam data passada.

## Itens verificáveis

- **F2-V1** — Como organizador A, criar evento E1 (lotação 2, R$ 100,00, data no mês seguinte, com nome e local) sem publicar: o evento aparece na lista do A como rascunho; deslogado, a vitrine em `$WEB/` não mostra E1.
- **F2-V2** — Como A, tentar criar evento com data de ontem: criação rejeitada com mensagem clara e nenhum evento novo aparece na lista. Repetir com lotação 0 e com preço R$ 0,00: ambos rejeitados.
- **F2-V3** — Como A, publicar E1: E1 passa a aparecer na vitrine pública com nome, data, local e preço R$ 100,00.
- **F2-V4** — Como A, abrir a página de gestão de E1 e guardar a URL: a URL é própria do evento; nela é possível editar os dados e (antes de publicar) publicar. Editar a data para ontem é rejeitado e o evento mantém a data anterior.
- **F2-V5** — Como organizador B: a lista de eventos não mostra E1; abrir a URL de gestão guardada no F2-V4 não exibe nome, números nem ingressos de E1 (o id na URL não conta como dado exibido).
- **F2-V6** — Como participante da seed e depois deslogado, abrir a URL de gestão de E1 e a área de organizador: nenhum dado de E1 é exibido e a área de organizador não é acessível.
- **F2-V7** — Como A, editar E1 aumentando a lotação (ex.: de 2 para 3) e mudando o preço: edição aceita e a vitrine passa a mostrar o novo preço. (A rejeição de lotação abaixo das ocupadas é exercitada com compras reais no contrato da F3, item F3-V8, que cobre X-F2F3-1.)

## Mapeamento critério do PRD → item do contrato

| Critério | Itens |
| --- | --- |
| F2-C1 | F2-V1, F2-V2, F2-V4 |
| F2-C2 | F2-V1, F2-V3 |
| F2-C3 | F2-V7 (aumento e preço) e F3-V8 no contrato da F3 (redução abaixo das ocupadas rejeitada) |
| F2-C4 | F2-V4 |
| F2-C5 | F2-V5, F2-V6 |
| X-F1F2-1 | F2-V1, F2-V5, F2-V6 |
