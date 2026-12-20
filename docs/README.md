# Catraca — índice da especificação

Mapa curto dos artefatos de especificação. O README da raiz do repositório traz como rodar, endereços, credenciais e o mapa completo da entrega.

- [PRD.md](PRD.md) — features F1–F5, provê/consome, grafo de dependências, waves, critérios de aceite (incluindo cross-feature), rastreabilidade R01–R13 e fora de escopo.
- [../estado.json](../estado.json) — status de cada feature e caminho do relatório de avaliação mais recente.

## Features

| Feature | Wave | Spec | Plano | Contrato |
| --- | --- | --- | --- | --- |
| F1 — Fundação e harness | W1 | [spec](features/f1-fundacao-e-harness/spec.md) | [plano](features/f1-fundacao-e-harness/plano.md) | [contrato](features/f1-fundacao-e-harness/contrato.md) |
| F2 — Eventos e vitrine | W2 | [spec](features/f2-eventos-e-vitrine/spec.md) | [plano](features/f2-eventos-e-vitrine/plano.md) | [contrato](features/f2-eventos-e-vitrine/contrato.md) |
| F3 — Compra e gateway | W3 | [spec](features/f3-compra-e-gateway/spec.md) | [plano](features/f3-compra-e-gateway/plano.md) | [contrato](features/f3-compra-e-gateway/contrato.md) |
| F4 — API de parceiros | W4 (paralela com F5) | [spec](features/f4-api-de-parceiros/spec.md) | [plano](features/f4-api-de-parceiros/plano.md) | [contrato](features/f4-api-de-parceiros/contrato.md) |
| F5 — Check-in, painel e cancelamento | W4 (paralela com F4) | [spec](features/f5-checkin-painel-e-cancelamento/spec.md) | [plano](features/f5-checkin-painel-e-cancelamento/plano.md) | [contrato](features/f5-checkin-painel-e-cancelamento/contrato.md) |

Os relatórios de avaliação de cada feature ficam na pasta da própria feature, ao lado de spec, plano e contrato; o [estado.json](../estado.json) aponta o mais recente de cada uma.
