#!/usr/bin/env bash
# Gates: checagens sintáticas + testes automatizados contra Postgres real.
# Com Docker, sobe um banco de teste isolado (projeto compose próprio,
# porta CATRACA_TEST_DB_PORT, padrão 54330) e o derruba ao final.
# Sem Docker, usa TEST_DATABASE_URL se ela estiver definida.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== Checagens sintáticas =="
for file in $(find src test -name '*.js' | sort); do
  node --check "$file"
done
for file in scripts/*.sh; do
  bash -n "$file"
done
node -e "JSON.parse(require('fs').readFileSync('package.json', 'utf8'))" 2>/dev/null || \
  node --input-type=module -e "import { readFileSync } from 'node:fs'; JSON.parse(readFileSync('package.json', 'utf8'));"

if [ ! -d node_modules/pg ]; then
  if [ -f package-lock.json ]; then npm ci; else npm install; fi
fi

if [ -n "${TEST_DATABASE_URL:-}" ]; then
  echo "== Testes (banco de TEST_DATABASE_URL) =="
  TEST_DATABASE_URL="$TEST_DATABASE_URL" npm test
elif command -v docker >/dev/null 2>&1; then
  export CATRACA_DB_PORT="${CATRACA_TEST_DB_PORT:-54330}"
  echo "== Subindo banco de teste isolado (porta ${CATRACA_DB_PORT}) =="
  docker compose -p catraca-test up -d --wait db
  cleanup() { docker compose -p catraca-test down -v >/dev/null 2>&1 || true; }
  trap cleanup EXIT
  # pg_isready/healthcheck podem responder durante a inicialização do
  # volume (servidor temporário do initdb), antes do restart final do
  # Postgres — os testes então morrem com "the database system is
  # starting up" (57P03) ou conexão terminada. Por isso a prontidão é
  # confirmada com SELECT 1 real, pelo mesmo caminho dos testes (porta
  # publicada no host), exigindo sucessos consecutivos espaçados.
  export TEST_DATABASE_URL="postgres://catraca:catraca@127.0.0.1:${CATRACA_DB_PORT}/catraca"
  echo "== Aguardando o banco de teste aceitar consultas de forma estável =="
  node --input-type=module -e '
    import pg from "pg";
    const url = process.env.TEST_DATABASE_URL;
    const deadline = Date.now() + 120_000;
    let consecutive = 0;
    while (Date.now() < deadline) {
      const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 2_000 });
      try {
        await client.connect();
        const { rows } = await client.query("SELECT 1 AS ok, pg_is_in_recovery() AS recovering");
        if (rows[0].ok === 1 && rows[0].recovering === false) consecutive += 1;
        else consecutive = 0;
      } catch {
        consecutive = 0;
      } finally {
        await client.end().catch(() => {});
      }
      if (consecutive >= 5) {
        console.log("banco de teste pronto (5 consultas consecutivas OK)");
        process.exit(0);
      }
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    console.error("banco de teste não ficou pronto em 120s");
    process.exit(1);
  '
  echo "== Testes =="
  npm test
else
  echo "Docker não encontrado e TEST_DATABASE_URL não definida:" >&2
  echo "os testes precisam de um Postgres real. Defina TEST_DATABASE_URL ou instale o Docker." >&2
  exit 1
fi

echo "Gates: OK"
