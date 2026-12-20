# F1 — Fundação e harness: spec

Critérios no PRD: F1-C1 a F1-C7. Dependências: nenhuma (base das demais). Wave W1.

## Objetivo

Deixar o produto executável de clone limpo com um comando, com seed, autenticação e sessões prontas para as features seguintes, e o harness mínimo (subir, derrubar, gates) documentado para quem avalia e para quem implementa.

## Decisões técnicas

### Stack

- Node.js LTS puro, ESM (`"type": "module"`), sem framework web: servidor `node:http` com roteamento próprio mínimo e HTML renderizado no servidor com formulários.
- Postgres em Docker Compose, somente o banco em container; a aplicação roda no Node da máquina de quem avalia (a máquina de avaliação tem Linux ou macOS, Docker, Git e Node.js LTS; qualquer runtime além do Node rodaria em container).
- Driver `pg` como única dependência de runtime relevante. Testes com o runner nativo do Node (`node --test`), sem dependência extra.
- `$WEB` e `$API` na mesma origem: `http://127.0.0.1:3110`.

### Harness (um comando para cada operação)

- `scripts/up.sh`: sobe o Postgres via Docker Compose, aguarda o banco aceitar conexões, aplica as migrations pendentes, roda a seed idempotente, instala dependências se necessário e inicia o servidor em `http://127.0.0.1:3110`. De clone limpo, nenhum outro passo é necessário. Rodar de novo com tudo já no ar não pode quebrar (seed e migrations idempotentes).
- `scripts/down.sh`: encerra o servidor iniciado pela subida e derruba o container do Postgres do projeto; ao final, nenhuma porta aberta pela subida responde e nenhum container do projeto aparece em `docker ps`.
- `scripts/gates.sh`: roda os testes automatizados (`node --test`) e as checagens do projeto; sai com código 0 somente se tudo passar. Os gates sobem o ambiente de teste de forma isolada (banco próprio de teste) para não depender de estado manual.
- Os três comandos são os mesmos documentados no README e no `AGENTS.md`.

### Banco e migrations

- Migrations versionadas em SQL, aplicadas em ordem por um runner próprio mínimo, com tabela de controle das já aplicadas; reaplicar é no-op.
- Tabelas base desta feature: `users` (id, nome, e-mail único normalizado em minúsculas, `password_hash`, papel `organizer`/`participant`, timestamps). As tabelas de eventos e ingressos são criadas pelas migrations das features donas (F2/F3), sem alterar o harness.
- Preço, quando existir, em centavos inteiros (`price_cents`); exibição em R$ nas telas.

### Seed

Idempotente (upsert por e-mail): rodar de novo não duplica contas nem apaga dados criados pelo uso.

| Papel | E-mail | Senha |
| --- | --- | --- |
| Organizador A | `organizadora@catraca.dev` | `Organiza@123` |
| Organizador B | `organizadorb@catraca.dev` | `Organiza@123` |
| Participante | `participante@catraca.dev` | `Participa@123` |

Chave de parceiro: `catraca-parceiro-dev` — chave de desenvolvimento local, documentada no README, sem valor fora deste ambiente. Organizador não se cadastra pelo produto: o cadastro público cria somente participante.

### Autenticação e sessões

- Senhas com hash `scrypt` (sal aleatório por usuário, parâmetros registrados junto ao hash); verificação em tempo constante.
- Sessão por cookie assinado (HMAC) contendo id do usuário, papel e expiração; cookie `HttpOnly`, `SameSite=Lax`, caminho `/`. Segredo de assinatura com valor padrão de desenvolvimento local, sobrescrevível por variável de ambiente.
- Rotas: cadastro de participante (nome, e-mail, senha), login, logout. E-mail duplicado no cadastro é rejeitado com mensagem clara, sem criar conta.
- A identidade e o papel da sessão ficam disponíveis para as rotas das demais features; rota de organizador sem sessão de organizador não exibe dados (detalhe de isolamento é da F2/R13).

### Gateway simulado (modo padrão)

O modo padrão não usa chave real de pagamento: o gateway é simulado em processo (implementação na F3, tabela de finais/prazos no PRD). Nesta feature, garante-se apenas que a subida não exige nenhuma credencial de pagamento e que nenhuma variável de ambiente de gateway real é necessária.

### Documentação de entrada

- `AGENTS.md` na raiz: comandos de subir/derrubar/gates, regras do projeto e mapa dos artefatos (PRD, pasta de cada feature com spec/plano/contrato/relatórios, arquivo de estado).
- `CLAUDE.md` na raiz apenas aponta para o `AGENTS.md`, sem duplicar conteúdo.

## Fora desta feature

Eventos, vitrine, compra, API de parceiros, check-in, painel e cancelamento (F2–F5). Deploy, gateway real e notificações estão fora do escopo do produto (ver PRD).
