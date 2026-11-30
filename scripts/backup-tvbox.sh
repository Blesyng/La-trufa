#!/usr/bin/env bash
# Backup diário do Postgres do La-Doces na tv box.
# Reaproveita scripts/backup-db.sh (dump do container ladoces-db, gzip, valida
# > 0 bytes, retenção). Destino fixo: /mnt/backup-doces, retenção 7 dias.
# Crontab sugerido (substitui o do legado):
#   0 3 * * * /home/anderson/la-trufa/scripts/backup-tvbox.sh >> /home/anderson/la-trufa/backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")"
export RETENTION_DAYS=7
exec ./backup-db.sh /mnt/backup-doces
