#!/bin/sh
set -eu

PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

umask 002

mkdir -p /data /mnt/apps/inbox /mnt/apps/Z /mnt/apps/.appmanager

# 数据目录需要完全可写；受管目录只调整根目录，避免大目录启动时长时间递归 chown
chown -R "$PUID:$PGID" /data
chown "$PUID:$PGID" /mnt/apps/inbox /mnt/apps/Z /mnt/apps/.appmanager 2>/dev/null || true

exec gosu "$PUID:$PGID" "$@"
