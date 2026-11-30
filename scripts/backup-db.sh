#!/usr/bin/env bash
set -euo pipefail

# Backup seguro do PostgreSQL do ladoces-saas.
# Uso: ./scripts/backup-db.sh [diretorio_destino]
# Variáveis opcionais: CONTAINER_NAME (padrão: ladoces-db), DB_USER (ladoces_user), DB_NAME (ladoces), RETENTION_DAYS (7)

BACKUP_DIR="${1:-./backups-db}"
CONTAINER_NAME="${CONTAINER_NAME:-ladoces-db}"
DB_USER="${DB_USER:-ladoces_user}"
DB_NAME="${DB_NAME:-ladoces}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ARQUIVO_TMP="${BACKUP_DIR}/.tmp_${DB_NAME}_${TIMESTAMP}.sql.gz"
ARQUIVO_FINAL="${BACKUP_DIR}/backup_${DB_NAME}_${TIMESTAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"

if ! docker inspect -f '{{.State.Running}}' "${CONTAINER_NAME}" 2>/dev/null | grep -q '^true$'; then
  echo "[erro] Container '${CONTAINER_NAME}' não está em execução." >&2
  exit 1
fi

trap 'rm -f "${ARQUIVO_TMP}"' EXIT

docker exec "${CONTAINER_NAME}" pg_dump -U "${DB_USER}" -d "${DB_NAME}" --no-owner --no-acl | gzip -c > "${ARQUIVO_TMP}"

if [ ! -s "${ARQUIVO_TMP}" ]; then
  echo "[erro] Dump gerado está vazio (0 bytes). Rotação abortada." >&2
  exit 1
fi

mv "${ARQUIVO_TMP}" "${ARQUIVO_FINAL}"
echo "[ok] Backup criado: ${ARQUIVO_FINAL} ($(du -h "${ARQUIVO_FINAL}" | cut -f1))"

find "${BACKUP_DIR}" -maxdepth 1 -type f -name "backup_${DB_NAME}_*.sql.gz" -mtime +"${RETENTION_DAYS}" -delete
