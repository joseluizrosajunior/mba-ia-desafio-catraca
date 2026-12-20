# F1 — Fundação e harness: contrato

Itens verificáveis por comando ou efeito observável. Quem avalia registra, para cada item, o veredito com evidência (saída de comando, resposta HTTP ou captura de tela).

## Pré-requisitos de ambiente

- Linux ou macOS com Docker, Git e Node.js LTS instalados; repositório clonado em pasta vazia.
- Variáveis: `$WEB` e `$API` = `http://127.0.0.1:3110`; `$KEY` = `catraca-parceiro-dev`.
- Contas da seed: organizador A `organizadora@catraca.dev` / `Organiza@123`; organizador B `organizadorb@catraca.dev` / `Organiza@123`; participante `participante@catraca.dev` / `Participa@123`.

## Itens verificáveis

- **F1-V1** — Em clone limpo, rodar somente `./scripts/up.sh`: o comando conclui sem pedir outro passo e `curl -s -o /dev/null -w "%{http_code}" "$WEB/"` responde 200.
- **F1-V2** — Com o produto no ar, entrar pela interface com cada uma das três contas da seed (organizador A, organizador B, participante): os três logins funcionam com as credenciais acima.
- **F1-V3** — Rodar `./scripts/up.sh` de novo (ou a seed de novo) com o produto já no ar: nenhum erro, contas da seed continuam entrando e nenhuma conta duplicada aparece.
- **F1-V4** — Cadastrar um participante novo pela interface (nome, e-mail, senha), sair e entrar de novo com ele: cadastro, logout e login funcionam. Cadastrar de novo com o mesmo e-mail é rejeitado. Não existe cadastro de organizador na interface.
- **F1-V5** — Tentar entrar com senha errada de uma conta da seed: login rejeitado, sem sessão criada.
- **F1-V6** — Rodar `./scripts/gates.sh`: sai com código 0 e a saída mostra os testes automatizados executados (não apenas checagens de arquivo).
- **F1-V7** — Rodar `./scripts/down.sh`: em seguida `curl -s --max-time 2 "$WEB/"` falha (nenhuma porta da subida responde) e `docker ps` não lista container do projeto.
- **F1-V8** — Após o F1-V7, rodar `./scripts/up.sh` novamente: sobe sem erro e as credenciais da seed continuam funcionando.
- **F1-V9** — Ler `AGENTS.md` na raiz: contém os comandos de subir, derrubar e gates, as regras do projeto e o mapa dos artefatos; `CLAUDE.md`, se existir, apenas aponta para o `AGENTS.md`.
- **F1-V10** — Conferir a subida sem nenhuma chave de pagamento configurada no ambiente: o produto sobe e nenhuma etapa pede credencial de gateway real (modo simulado é o padrão).

## Mapeamento critério do PRD → item do contrato

| Critério | Itens |
| --- | --- |
| F1-C1 | F1-V1, F1-V2 |
| F1-C2 | F1-V7, F1-V8 |
| F1-C3 | F1-V6 |
| F1-C4 | F1-V2, F1-V3, F1-V4 |
| F1-C5 | F1-V4, F1-V5 |
| F1-C6 | F1-V9 |
| F1-C7 | F1-V10 |
