#!/usr/bin/env bash
# AlpinRent auf Linux (Debian/Ubuntu) als Dienst installieren. Als root ausführen.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/../.." && pwd)"
command -v node >/dev/null || { echo "Bitte zuerst Node.js 22+ installieren (z.B. via NodeSource)"; exit 1; }
id alpinrent >/dev/null 2>&1 || useradd --system --home /var/lib/alpinrent --shell /usr/sbin/nologin alpinrent
mkdir -p /opt/alpinrent /var/lib/alpinrent
[ "$SRC" != /opt/alpinrent ] && cp -a "$SRC/." /opt/alpinrent/
cd /opt/alpinrent && npm run setup
chown -R alpinrent:alpinrent /opt/alpinrent /var/lib/alpinrent
cp install/linux/alpinrent.service /etc/systemd/system/alpinrent.service
systemctl daemon-reload
systemctl enable --now alpinrent
echo "Fertig: http://$(hostname -I | awk '{print $1}'):8080  (admin / admin)"
