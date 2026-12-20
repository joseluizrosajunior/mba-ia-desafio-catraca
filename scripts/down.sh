#!/usr/bin/env bash
# Derruba tudo que a subida iniciou: servidor e containers do projeto.
set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${PORT:-3110}"
HOST="${HOST:-127.0.0.1}"
PID_FILE=".catraca/server.pid"

if [ -f "$PID_FILE" ]; then
  PID="$(cat "$PID_FILE")"
  if kill -0 "$PID" 2>/dev/null; then
    kill "$PID" 2>/dev/null || true
    for _ in $(seq 1 50); do
      kill -0 "$PID" 2>/dev/null || break
      sleep 0.1
    done
    kill -9 "$PID" 2>/dev/null || true
  fi
  rm -f "$PID_FILE"
fi

if [ "${CATRACA_SKIP_DOCKER:-}" != "1" ] && command -v docker >/dev/null 2>&1; then
  docker compose down
fi

# Confirma que a porta do produto não responde mais.
if node -e "fetch('http://${HOST}:${PORT}/health').then(() => process.exit(0)).catch(() => process.exit(1))" 2>/dev/null; then
  echo "Aviso: algo ainda responde em http://${HOST}:${PORT}" >&2
  exit 1
fi

if [ "${CATRACA_SKIP_DOCKER:-}" = "1" ]; then
  echo "Catraca derrubada: servidor encerrado."
else
  echo "Catraca derrubada: servidor encerrado e containers do projeto parados."
fi
