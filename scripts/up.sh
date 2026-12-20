#!/usr/bin/env bash
# Sobe tudo de um clone limpo: banco (Docker Compose), dependências,
# migrations, seed idempotente e servidor em background.
# Rodar de novo com tudo no ar não derruba nada: reaplica migrations/seed
# e mantém o servidor que já está respondendo.
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${PORT:-3110}"
HOST="${HOST:-127.0.0.1}"
export CATRACA_DB_PORT="${CATRACA_DB_PORT:-54329}"
export DATABASE_URL="${DATABASE_URL:-postgres://catraca:catraca@127.0.0.1:${CATRACA_DB_PORT}/catraca}"
mkdir -p .catraca

if [ "${CATRACA_SKIP_DOCKER:-}" != "1" ]; then
  docker compose up -d db
  echo "Aguardando o banco ficar saudável..."
  for _ in $(seq 1 60); do
    if docker compose exec -T db pg_isready -U catraca -d catraca >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
  docker compose exec -T db pg_isready -U catraca -d catraca >/dev/null
fi

if [ ! -d node_modules/pg ]; then
  if [ -f package-lock.json ]; then
    npm ci
  else
    npm install
  fi
fi

node src/migrate.js
node src/seed.js

health_ok() {
  node -e "fetch('http://${HOST}:${PORT}/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" 2>/dev/null
}

PID_FILE=".catraca/server.pid"
if [ -f "$PID_FILE" ] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null && health_ok; then
  echo "Servidor já estava no ar (pid $(cat "$PID_FILE"))."
else
  PORT="$PORT" HOST="$HOST" DATABASE_URL="$DATABASE_URL" \
    nohup node src/server.js > .catraca/server.log 2>&1 &
  echo $! > "$PID_FILE"
  for _ in $(seq 1 50); do
    if health_ok; then break; fi
    sleep 0.2
  done
  if ! health_ok; then
    echo "Servidor não respondeu; veja .catraca/server.log" >&2
    tail -n 20 .catraca/server.log >&2 || true
    exit 1
  fi
fi

cat <<EOF

Catraca no ar:
  WEB (produto):        http://${HOST}:${PORT}
  API (parceiros):      http://${HOST}:${PORT}
  Organizador A:        organizadora@catraca.dev / Organiza@123
  Organizador B:        organizadorb@catraca.dev / Organiza@123
  Participante (seed):  participante@catraca.dev / Participa@123
  Chave de parceiro:    catraca-parceiro-dev
EOF
