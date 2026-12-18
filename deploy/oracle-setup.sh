#!/usr/bin/env bash
# Zone Out: sets up (or updates) the game server on an Oracle Cloud "Always Free" Ubuntu machine.
#
# First time, on the Oracle machine:
#   curl -fsSL https://raw.githubusercontent.com/Braeden8878/Zone-out/main/deploy/oracle-setup.sh -o setup.sh
#   bash setup.sh
#
# To update the game later, run `bash setup.sh` again. It pulls the newest version from GitHub and
# restarts the server. Your dev password is kept.
#
# What it does:
#   1. Installs Node.js 22, git and Caddy (a small web server that gets a free HTTPS certificate).
#   2. Downloads the game from GitHub into ~/zone-out (or updates it).
#   3. Runs the game server as a service that starts by itself when the machine boots.
#   4. Opens ports 80 and 443 in Ubuntu's firewall.
#   5. Gives the game an address like https://129-146-1-2.sslip.io (sslip.io turns any IP into a
#      web address for free, so you don't need to buy a domain).

set -euo pipefail

REPO="${ZONE_OUT_REPO:-https://github.com/Braeden8878/Zone-out.git}"
APP_DIR="$HOME/zone-out"
ENV_FILE="/etc/zone-out.env"
PORT=8080

export DEBIAN_FRONTEND=noninteractive
say() { printf '\n\033[1;33m== %s\033[0m\n' "$*"; }

if [ "$(id -u)" = "0" ]; then
  echo "Run this as your normal user (ubuntu), not with sudo. It asks for sudo itself when needed."
  exit 1
fi

say "Installing Node.js, git and Caddy"
sudo -E apt-get update -y
sudo -E apt-get install -y curl git ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https iptables-persistent
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo -E apt-get install -y nodejs
fi
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --batch --yes --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo -E apt-get update -y
  sudo -E apt-get install -y caddy
fi
echo "Node $(node --version), Caddy $(caddy version | cut -d' ' -f1)"

say "Downloading the game"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch --quiet origin
  git -C "$APP_DIR" reset --quiet --hard origin/main
else
  git clone --quiet "$REPO" "$APP_DIR"
fi
echo "Game version: $(git -C "$APP_DIR" log -1 --format='%h %s')"

say "Server settings"
if [ ! -f "$ENV_FILE" ]; then
  echo "Pick a password for the online dev controls (press Enter for none, which turns them off)."
  echo "Nothing shows while you type."
  read -r -s -p "Dev password: " DEV_PW
  echo
  {
    echo "PORT=$PORT"
    echo "HOST=127.0.0.1"
    # This machine has plenty of CPU, so the server can send 30 updates a second.
    echo "ZONE_OUT_TICK_RATE=30"
    echo "ZONE_OUT_DEV_PASSWORD=$DEV_PW"
  } | sudo tee "$ENV_FILE" >/dev/null
  sudo chmod 600 "$ENV_FILE"
  echo "Saved in $ENV_FILE."
else
  echo "Keeping the settings in $ENV_FILE. To change the dev password: sudo nano $ENV_FILE, then run this script again."
fi

say "Starting the game server"
sudo tee /etc/systemd/system/zone-out.service >/dev/null <<EOF
[Unit]
Description=Zone Out game server
After=network-online.target
Wants=network-online.target

[Service]
User=$(id -un)
WorkingDirectory=$APP_DIR
EnvironmentFile=$ENV_FILE
ExecStart=$(command -v node) server/server.js
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --quiet zone-out
sudo systemctl restart zone-out

say "Opening ports 80 and 443"
# Oracle's Ubuntu images block everything except SSH in their own firewall rules. Add ours just
# before the first REJECT rule (or at the end if there is none), once.
for p in 80 443; do
  if ! sudo iptables -C INPUT -p tcp --dport "$p" -j ACCEPT 2>/dev/null; then
    REJECT_AT="$(sudo iptables -L INPUT --line-numbers -n | awk '$2 == "REJECT" { print $1; exit }')"
    if [ -n "$REJECT_AT" ]; then
      sudo iptables -I INPUT "$REJECT_AT" -p tcp --dport "$p" -j ACCEPT
    else
      sudo iptables -A INPUT -p tcp --dport "$p" -j ACCEPT
    fi
  fi
done
sudo netfilter-persistent save >/dev/null

say "Setting up the web address"
PUBLIC_IP="${ZONE_OUT_IP:-$(curl -fsS https://api.ipify.org || true)}"
if [ -z "$PUBLIC_IP" ]; then
  echo "Couldn't find this machine's public IP. Run again with: ZONE_OUT_IP=1.2.3.4 bash setup.sh"
  exit 1
fi
HOSTNAME_SSLIP="$(echo "$PUBLIC_IP" | tr '.' '-').sslip.io"
sudo tee /etc/caddy/Caddyfile >/dev/null <<EOF
# Zone Out. Caddy gets the HTTPS certificate by itself and passes WebSockets through.
$HOSTNAME_SSLIP {
  reverse_proxy 127.0.0.1:$PORT
}

# The bare IP address works too, without HTTPS.
http://$PUBLIC_IP {
  reverse_proxy 127.0.0.1:$PORT
}
EOF
sudo systemctl enable --quiet caddy
sudo systemctl restart caddy

say "Checking"
sleep 3
if curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null; then
  echo "Game server: running"
else
  echo "Game server: NOT running. See what went wrong with: journalctl -u zone-out -n 50"
fi

cat <<EOF

All done. Send your friends this link:

    https://$HOSTNAME_SSLIP

The first visit can take up to a minute while the HTTPS certificate is fetched. If the https link
doesn't work, check that ports 80 and 443 are open in Oracle's Security List (see the README), or
use http://$PUBLIC_IP in the meantime.

Useful commands:
  bash setup.sh                     update to the newest version from GitHub
  sudo systemctl restart zone-out   restart the game server
  journalctl -u zone-out -f         watch the server's log (Ctrl+C to stop watching)
EOF
