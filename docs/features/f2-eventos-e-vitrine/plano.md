# F2 — Eventos e vitrine: plano

Wave W2 (consome F1). Critérios: F2-C1 a F2-C5 e X-F1F2-1 no [PRD](../../PRD.md).

## Etapas

1. **Migration de eventos**: tabela `events` com checks de lotação ≥ 1 e preço > 0, status `draft`/`published`/`cancelled` e FK para o organizador.
2. **Criação e edição**: formulários com validação de R01 (campos obrigatórios, lotação inteira ≥ 1, preço > 0, data futura ao criar e ao editar) e conversão reais → centavos.
3. **Publicação e vitrine**: ação de publicar; vitrine pública listando somente publicados e não cancelados (R02).
4. **Página de gestão**: URL própria por evento com edição e publicação (R04), preparada para receber painel/check-in/cancelamento na F5.
5. **Isolamento (R13)**: filtro por organizador em lista, gestão e ações; URL direta de evento alheio sem exibir dados; participante/visitante fora da área.
6. **Regra de lotação/preço (R03)**: edição transacional com trava na linha do evento; rejeitar lotação abaixo das ocupadas (contagem R05, que a F3 passa a alimentar) e aceitar aumento; preço novo só para compras futuras.
7. **Testes automatizados**: data passada rejeitada na criação e na edição, rascunho fora da vitrine, publicado dentro, isolamento entre os dois organizadores da seed, participante/visitante sem acesso à área.
8. **Verificação manual pelo contrato**: executar os itens de `contrato.md` com as contas da seed e registrar evidências para a avaliação.

## Riscos e cuidados

- Vazar dados de evento alheio por mensagem de erro ou por listagem: respostas genéricas e filtro por dono em todas as rotas (R13).
- Edição de lotação correndo com compra simultânea: mesma trava de linha da compra (ver spec).
- Conversão de preço com casas decimais: aceitar vírgula/ponto na entrada e gravar centavos inteiros.
