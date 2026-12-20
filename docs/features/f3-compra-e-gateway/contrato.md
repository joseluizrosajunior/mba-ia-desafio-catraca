# F3 — Compra e gateway: contrato

Itens verificáveis por comando ou efeito observável. Quem avalia registra, para cada item, o veredito com evidência (saída de comando, resposta HTTP ou captura de tela).

## Pré-requisitos de ambiente

- Produto no ar com `./scripts/up.sh`, no modo padrão do gateway (sem atraso de teste configurado); `$WEB` = `http://127.0.0.1:3110`.
- Contas da seed: organizador A `organizadora@catraca.dev` / `Organiza@123`; participante `participante@catraca.dev` / `Participa@123`.
- Um evento publicado pelo organizador A, data no mês seguinte; os itens indicam lotação e preço quando importam. Cartões de teste têm 16 dígitos (ex.: `4000000000000001`).

## Itens verificáveis

- **F3-V1** — Como participante da seed, comprar na vitrine um evento publicado (lotação 2, R$ 100,00) com `4000000000000001`: a compra responde sem esperar o gateway e em "Meus ingressos" o ingresso aparece pendente, com evento e código; recarregando em até 5 s, aparece confirmado, com o mesmo código.
- **F3-V2** — Deslogado, tentar comprar na vitrine: a compra não se conclui sem login (direcionamento para entrar/cadastrar). Cadastrar um participante novo, entrar e comprar: funciona como no F3-V1.
- **F3-V3** — Evento em rascunho (não publicado) não aparece na vitrine e não oferece compra; somente após publicar a compra é possível.
- **F3-V4** — Comprar com cartão `123` (sem 16 dígitos): compra rejeitada e nenhum ingresso novo aparece em "Meus ingressos".
- **F3-V5** — Em evento de lotação 1 publicado: comprar com final `0003` (aprovado em 30–40 s) — o ingresso pendente já ocupa a vaga: nova tentativa de compra (outro participante) encontra "Ingressos esgotados" antes da resposta do gateway.
- **F3-V6** — Em evento de lotação 1 publicado: comprar com final `0002` (recusado em 2–5 s) — em até 5 s o ingresso aparece recusado em "Meus ingressos" e a vaga volta a ficar disponível para nova compra.
- **F3-V7** — Em evento de lotação 1 publicado, após uma compra confirmada (final `0001`): a vitrine exibe "Ingressos esgotados" para outro participante e a tentativa de compra não cria ingresso.
- **F3-V8** — Com evento publicado de lotação 2 e 2 ingressos ocupando vagas (confirmados ou pendentes), como organizador A tentar reduzir a lotação para 1: rejeitado. Aumentar para 3: aceito. Mudar o preço após compras feitas não altera o valor já registrado nos ingressos comprados.
- **F3-V9** — Concorrência: criar e publicar evento novo de lotação 5 e disparar 30 compras simultâneas pelo mesmo caminho de compra usado pela vitrine/API (o disparo por `curl` contra a API está no contrato da F4, item F4-V7): exatamente 5 compras são aceitas (nascem pendentes) e 25 são recusadas por esgotado; ocupadas nunca passam de 5. Repetir em outro evento novo de lotação 5, mesmo resultado.

## Mapeamento critério do PRD → item do contrato

| Critério | Itens |
| --- | --- |
| F3-C1 | F3-V1, F3-V5 |
| F3-C2 | F3-V5, F3-V7, F3-V9 |
| F3-C3 | F3-V1, F3-V6 |
| F3-C4 | F3-V1 |
| F3-C5 | F3-V4 |
| F3-C6 | F3-V8 |
| X-F1F3-1 | F3-V1, F3-V2 |
| X-F2F3-1 | F3-V3, F3-V8 |
