# F1 — Fundação e harness: plano

Wave W1 (sequencial, base das demais). Critérios: F1-C1 a F1-C7 no [PRD](../../PRD.md).

## Etapas

1. **Esqueleto do projeto**: `package.json` ESM, dependência `pg`, estrutura de pastas da aplicação e dos testes, servidor `node:http` mínimo respondendo em `127.0.0.1:3110`.
2. **Banco em container**: `docker-compose.yml` só com Postgres (volume e porta locais do projeto), espera ativa por conexão no script de subida.
3. **Migrations**: runner mínimo com tabela de controle; migration inicial com a tabela `users` (e-mail único, papel, hash de senha).
4. **Seed idempotente**: upsert dos dois organizadores e do participante com as credenciais do PRD; chave de parceiro como configuração de desenvolvimento local documentada.
5. **Autenticação**: hash `scrypt`, cookie de sessão assinado, rotas de cadastro de participante, login e logout; papel disponível para as rotas seguintes.
6. **Scripts do harness**: `scripts/up.sh` (compose + migrations + seed + servidor), `scripts/down.sh` (encerra servidor e container) e `scripts/gates.sh` (testes automatizados com banco de teste isolado + checagens).
7. **Testes automatizados da fundação**: seed idempotente, cadastro/login/logout, senha incorreta rejeitada, e-mail duplicado rejeitado, sessão adulterada rejeitada.
8. **Documentação de entrada**: `AGENTS.md` com comandos, regras e mapa dos artefatos; `CLAUDE.md` apontando para ele; README com como rodar, endereços, credenciais e mapa.
9. **Verificação de clone limpo**: em pasta vazia, subir com um comando, entrar com as três contas da seed, derrubar, confirmar porta fechada e nenhum container do projeto, subir de novo e rodar os gates.

## Riscos e cuidados

- Porta 3110 ou porta do Postgres ocupadas na máquina de avaliação: mensagens de erro claras no script de subida, sem derrubar processos alheios.
- Subida repetida e seed repetida precisam ser no-op seguro (F1-C2, F1-C4).
- `down.sh` não pode deixar servidor órfão respondendo na 3110 (F1-C2).
