#!/usr/bin/env bash
# Deploy do La-Doces na tv box, rodado NO NOTEBOOK. Idempotente.
# Uso: scripts/deploy-tvbox.sh [--dry-run]
# Variáveis: BOX (padrão 100.68.94.8), BRANCH (padrão main), APP_URL.
set -euo pipefail

BOX="${BOX:-100.68.94.8}"
BRANCH="${BRANCH:-main}"
APP_URL="${APP_URL:-https://la-truffas.andersonfsantos.com}"
REPO_URL="https://github.com/Blesyng/La-trufa.git"   # público, sem token
DESTINO='$HOME/la-trufa'                              # expandido na box
COMPOSE="docker compose -f docker-compose.yml -f docker-compose.tvbox.yml"
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"

DRY=0
[ "${1:-}" = "--dry-run" ] && DRY=1

# Executa (ou apenas mostra, no dry-run) um comando local.
local_cmd() { if [ "$DRY" = 1 ]; then echo "[dry-run] $*"; else "$@"; fi; }
# Executa (ou mostra) um script na box via ssh.
box() {
  if [ "$DRY" = 1 ]; then echo "[dry-run] ssh $BOX: $1"; else ssh -o BatchMode=yes "$BOX" "$1"; fi
}

echo "==> (a) Build do frontend no notebook (VITE_API_URL=/api)"
if [ "$DRY" = 1 ]; then
  echo "[dry-run] VITE_API_URL=/api npm --prefix frontend ci && npm --prefix frontend run build"
else
  cd "$RAIZ"
  npm --prefix frontend ci
  VITE_API_URL=/api npm --prefix frontend run build
  [ -f frontend/dist/index.html ] || { echo "[erro] dist sem index.html" >&2; exit 1; }
fi

echo "==> (a2) Dependências de produção do backend no notebook (npm ci no ARM morre por falta de RAM)"
if [ "$DRY" = 1 ]; then
  echo "[dry-run] npm ci --omit=dev em cópia temporária -> backend/node_modules.prod"
else
  TMPDEP="$(mktemp -d)"
  cp "$RAIZ/backend/package.json" "$RAIZ/backend/package-lock.json" "$TMPDEP/"
  npm ci --omit=dev --ignore-scripts --prefix "$TMPDEP"
  [ -f "$TMPDEP/node_modules/bcrypt/prebuilds/linux-arm64/bcrypt.musl.node" ] || { echo "[erro] bcrypt sem binário linux-arm64/musl" >&2; exit 1; }
  rm -rf "$RAIZ/backend/node_modules.prod" && mv "$TMPDEP/node_modules" "$RAIZ/backend/node_modules.prod" && rm -rf "$TMPDEP"
fi

echo "==> (b) Clone/atualização do repositório na box (branch $BRANCH)"
box "set -e; if [ ! -d $DESTINO/.git ]; then git clone --branch $BRANCH $REPO_URL $DESTINO; else cd $DESTINO && git fetch origin && git checkout $BRANCH && git merge --ff-only origin/$BRANCH; fi"

echo "==> (c) Envio do dist por rsync"
box "mkdir -p $DESTINO/frontend/dist"
local_cmd rsync -az --delete "$RAIZ/frontend/dist/" "$BOX:la-trufa/frontend/dist/"
box "mkdir -p $DESTINO/backend/node_modules.prod"
local_cmd rsync -az --delete "$RAIZ/backend/node_modules.prod/" "$BOX:la-trufa/backend/node_modules.prod/"

echo "==> (d) .env (só cria se não existir; valores nunca são impressos)"
box "set -e; cd $DESTINO; if [ ! -f .env ]; then umask 077; { echo \"DB_PASSWORD=\$(openssl rand -hex 32)\"; echo \"TOKEN_SECRET=\$(openssl rand -hex 32)\"; echo \"REFRESH_SECRET=\$(openssl rand -hex 32)\"; echo \"ENCRYPTION_KEY=\$(openssl rand -hex 32)\"; echo COOKIE_SECURE=true; echo APP_URL=$APP_URL; } > .env; chmod 600 .env; echo '.env criado (600)'; else echo '.env já existe, mantido'; fi"

echo "==> (e) Subindo containers"
box "cd $DESTINO && $COMPOSE up -d --build"

echo "==> (f) Esperando healthy e testando /api/health"
box "set -e; cd $DESTINO; for i in \$(seq 1 40); do s=\$(docker inspect -f '{{.State.Health.Status}}' ladoces-backend 2>/dev/null || echo none); [ \"\$s\" = healthy ] && break; sleep 5; done; echo backend=\$s; [ \"\$s\" = healthy ]; curl -fsS http://127.0.0.1:3000/api/health; echo"
echo "==> Deploy concluído"
