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
  docker compose -p catraca-test up -d db
  cleanup() { docker compose -p catraca-test down -v >/dev/null 2>&1 || true; }
  trap cleanup EXIT
  for _ in $(seq 1 60); do
    if docker compose -p catraca-test exec -T db pg_isready -U catraca -d catraca >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
  echo "== Testes =="
  TEST_DATABASE_URL="postgres://catraca:catraca@127.0.0.1:${CATRACA_DB_PORT}/catraca" npm test
else
  echo "Docker não encontrado e TEST_DATABASE_URL não definida:" >&2
  echo "os testes precisam de um Postgres real. Defina TEST_DATABASE_URL ou instale o Docker." >&2
  exit 1
fi

echo "Gates: OK"
