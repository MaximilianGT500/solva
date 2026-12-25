#!/usr/bin/env bash
set -Eeuo pipefail

REPO="MaximilianGT500/solva"
IMAGE="ghcr.io/maximiliangt500/solva"
REF="${SOLVA_REF:-main}"
RAW="${SOLVA_RAW:-https://raw.githubusercontent.com/$REPO/$REF}"
BIN="${SOLVA_BIN:-/usr/local/bin/solva}"
LOG="${SOLVA_LOG:-/var/log/solva-install.log}"
DIR="${SOLVA_DIR:-}"
SOURCE=""
MAILCOW=""
DOMAIN=""
PROXY=""
PORT=""
BIND=""
YES=0
MODE="install"
WARNINGS=0

bold=""
dim=""
green=""
yellow=""
red=""
reset=""
if [ -t 1 ]; then
  bold=$'\033[1m'
  dim=$'\033[2m'
  green=$'\033[32m'
  yellow=$'\033[33m'
  red=$'\033[31m'
  reset=$'\033[0m'
fi

log() {
  if [ -w "$LOG" ]; then printf '%s\n' "$@" | sed 's/\x1b\[[0-9;]*m//g' >>"$LOG"; fi
}
say() {
  printf '%s\n' "$*"
  log "$*"
}
step() {
  printf '\n%s%s%s\n' "$bold" "$*" "$reset"
  log "" "== $*"
}
ok() {
  printf '%s✓%s %s\n' "$green" "$reset" "$*"
  log "✓ $*"
}
warn() {
  WARNINGS=$((WARNINGS + 1))
  printf '%s!%s %s\n' "$yellow" "$reset" "$*"
  log "! $*"
}
fail() {
  printf '%sFehler:%s %s\n' "$red" "$reset" "$*" >&2
  log "Fehler: $*"
  exit 1
}

on_error() {
  local code="$1" line="$2"
  trap - ERR
  printf '\n%sDas hat nicht geklappt%s (Zeile %s, Code %s).\n' "$red" "$reset" "$line" "$code" >&2
  if [ -s "$LOG" ]; then
    printf 'Die letzten Zeilen aus %s:\n' "$LOG" >&2
    tail -n 15 "$LOG" | sed 's/^/  /' >&2
  fi
  printf 'Kommst du nicht weiter, melde dich unter https://github.com/%s/issues\n' "$REPO" >&2
  exit "$code"
}
trap 'on_error $? $LINENO' ERR

usage() {
  cat <<EOF
Solva installieren oder aktualisieren

  curl -fsSL ${RAW}/install.sh | sudo bash
  curl -fsSL ${RAW}/install.sh | sudo bash -s -- [Optionen]

Optionen:
  --domain <name>    Domain für HTTPS, zum Beispiel support.example.com
  --proxy <art>      Wer HTTPS übernimmt: caddy, mailcow oder own
                     Ohne Angabe wählt das Skript selbst
  --port <port>      Port auf dem Server (Standard 3000)
  --bind <adresse>   Adresse, an der der Port lauscht (Standard 127.0.0.1)
  --dir <ordner>     Installationsordner (Standard /opt/solva)
  --update           Eine bestehende Installation aktualisieren
  --check            Nur prüfen, ob der Server passt, nichts verändern
  --yes              Keine Rückfragen, Standardwerte nehmen
  --help             Diese Hilfe

Liegt das Skript im Quellcode von Solva, baut es das Image dort selbst.
Das Protokoll steht in ${LOG}.
EOF
}

value_of() {
  [ "$2" -ge 2 ] || fail "Nach $1 fehlt ein Wert."
}

while [ $# -gt 0 ]; do
  case "$1" in
    --domain)
      value_of "$1" $#
      DOMAIN="$2"
      shift
      ;;
    --proxy)
      value_of "$1" $#
      PROXY="$2"
      shift
      ;;
    --port)
      value_of "$1" $#
      PORT="$2"
      shift
      ;;
    --bind)
      value_of "$1" $#
      BIND="$2"
      shift
      ;;
    --dir)
      value_of "$1" $#
      DIR="${2%/}"
      shift
      ;;
    --update) MODE="update" ;;
    --check) MODE="check" ;;
    --yes | -y) YES=1 ;;
    --help | -h)
      usage
      exit 0
      ;;
    *) fail "Die Option $1 gibt es nicht. Alle Optionen zeigt --help." ;;
  esac
  shift
done

case "$PROXY" in
  "" | caddy | mailcow | own) ;;
  *) fail "Für --proxy gibt es caddy, mailcow und own." ;;
esac

can_ask() { [ "$YES" -eq 0 ] && { : </dev/tty; } 2>/dev/null; }

ask() {
  local prompt="$1" default="$2" answer=""
  if can_ask; then
    printf '%s%s%s ' "$bold" "$prompt" "$reset" >/dev/tty
    if [ -n "$default" ]; then printf '%s[%s]%s ' "$dim" "$default" "$reset" >/dev/tty; fi
    IFS= read -r answer </dev/tty || answer=""
  fi
  printf '%s' "${answer:-$default}"
}

confirm() {
  case "$(ask "$1 (j/n)" "$2")" in
    j | J | ja | Ja | y | Y | yes) return 0 ;;
    *) return 1 ;;
  esac
}

progress() {
  if [ -t 1 ]; then printf '\r\033[K%s … %s s' "$1" "$2"; fi
}
progress_end() {
  if [ -t 1 ]; then printf '\r\033[K'; fi
}

task() {
  local label="$1" pid seconds=0
  shift
  log "" "\$ $*"
  "$@" >>"$LOG" 2>&1 &
  pid=$!
  while kill -0 "$pid" 2>/dev/null; do
    progress "$label" "$seconds"
    sleep 1
    seconds=$((seconds + 1))
  done
  progress_end
  if wait "$pid"; then
    ok "$label"
  else
    printf '%s✗%s %s\n' "$red" "$reset" "$label"
    log "✗ $label"
    return 1
  fi
}

compose() { (cd "$DIR" && docker compose "$@"); }
mailcow_compose() { (cd "$MAILCOW" && docker compose "$@"); }
mailcow_get() { sed -n "s/^$1=//p" "$MAILCOW/mailcow.conf" | tail -n 1; }

env_get() {
  if [ -f "$DIR/.env" ]; then sed -n "s/^$1=//p" "$DIR/.env" | tail -n 1; fi
}

env_set() {
  local key="$1" value="$2" file="$DIR/.env"
  if grep -q "^${key}=" "$file"; then
    sed -i "s|^${key}=.*|${key}=${value}|" "$file"
  elif grep -q "^# ${key}=" "$file"; then
    sed -i "0,/^# ${key}=.*/s|^# ${key}=.*|${key}=${value}|" "$file"
  else
    printf '%s=%s\n' "$key" "$value" >>"$file"
  fi
}

env_unset() { sed -i "s|^$1=|# $1=|" "$DIR/.env"; }

older() { [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | sed -n 1p)" = "$1" ]; }

existing_dir() {
  local path="$1"
  while [ ! -d "$path" ]; do path="$(dirname "$path")"; done
  printf '%s' "$path"
}

port_busy() {
  if command -v ss >/dev/null 2>&1; then
    ss -ltnH 2>/dev/null | awk -v port="$1" '{ n = split($4, part, ":"); if (part[n] == port) found = 1 } END { exit !found }'
  else
    (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null
  fi
}

free_port() {
  local port="$1"
  while port_busy "$port"; do
    port=$((port + 1))
    [ "$port" -lt "$(($1 + 100))" ] || return 1
  done
  printf '%s' "$port"
}

normalize_domain() {
  DOMAIN="${DOMAIN#https://}"
  DOMAIN="${DOMAIN#http://}"
  DOMAIN="${DOMAIN%%/*}"
  DOMAIN="$(printf '%s' "$DOMAIN" | tr '[:upper:]' '[:lower:]')"
  if [ -n "$DOMAIN" ] && ! [[ $DOMAIN =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]]; then
    fail "Die Domain $DOMAIN ist ungültig. Umlaute trägst du in der Schreibweise xn-- ein."
  fi
}

find_source() {
  local script="${BASH_SOURCE[0]:-}" dir
  [ -n "$script" ] && [ -f "$script" ] || return 0
  dir="$(cd "$(dirname "$script")" && pwd)"
  if [ -f "$dir/Dockerfile" ] && [ -f "$dir/compose.yaml" ] && [ -d "$dir/server" ]; then SOURCE="$dir"; fi
}

find_mailcow() {
  local dir
  command -v docker >/dev/null 2>&1 || return 0
  dir="$(docker ps --filter label=com.docker.compose.service=nginx-mailcow --format '{{.Label "com.docker.compose.project.working_dir"}}' 2>/dev/null | head -n 1 || true)"
  if [ -n "$dir" ] && [ -f "$dir/mailcow.conf" ] && [ -d "$dir/data/conf/nginx" ]; then MAILCOW="$dir"; fi
}

init_log() {
  mkdir -p "$(dirname "$LOG")"
  touch "$LOG"
  chmod 600 "$LOG"
  log "" "==== $(date '+%Y-%m-%d %H:%M:%S') install.sh ${MODE} ===="
}

check_system() {
  step "Server prüfen"
  [ "$(uname -s)" = "Linux" ] || fail "Dieses Skript läuft nur unter Linux. Für Windows und macOS steht in der Anleitung, wie es mit Docker Desktop geht."
  local arch os memory target free
  arch="$(uname -m)"
  case "$arch" in
    x86_64 | amd64 | aarch64 | arm64) ok "Architektur $arch" ;;
    *) fail "Für $arch gibt es kein Image, nur für amd64 und arm64." ;;
  esac
  os="$(sed -n 's/^PRETTY_NAME=//p' /etc/os-release 2>/dev/null | tr -d '"' || true)"
  if [ -n "$os" ]; then ok "System $os"; fi
  memory="$(awk '/MemAvailable/ { printf "%d", $2 / 1024 }' /proc/meminfo 2>/dev/null || echo 0)"
  if [ "${memory:-0}" -lt 300 ]; then
    warn "Nur ${memory:-0} MB Arbeitsspeicher sind frei. Solva braucht etwa 200 MB."
  else
    ok "$memory MB Arbeitsspeicher frei"
  fi
  target="$(existing_dir "$DIR")"
  free="$(df -Pm "$target" 2>/dev/null | awk 'NR == 2 { print $4 }' || echo 0)"
  if [ "${free:-0}" -lt 2048 ]; then
    warn "Unter $target sind nur ${free:-0} MB frei. Das Image braucht etwa 400 MB, dazu kommen Datenbank und Anhänge."
  else
    ok "$((free / 1024)) GB Speicherplatz frei"
  fi
}

ensure_docker() {
  if ! command -v docker >/dev/null 2>&1; then
    if [ "$MODE" = "check" ]; then
      warn "Docker fehlt, das Skript würde es über get.docker.com einrichten"
      return 0
    fi
    say "Docker fehlt auf diesem Server. Das offizielle Skript von get.docker.com richtet es ein."
    if [ "$YES" -eq 1 ] || confirm "Docker jetzt installieren?" "j"; then
      task "Docker installieren" sh -c 'curl -fsSL https://get.docker.com | sh' || fail "Docker ließ sich nicht installieren. Mehr steht in $LOG."
    else
      fail "Ohne Docker geht es hier nicht weiter. Wie Solva direkt mit Node.js läuft, steht in der Anleitung."
    fi
  fi
  if ! docker info >/dev/null 2>&1; then
    if [ "$MODE" = "check" ]; then
      warn "Docker ist installiert, läuft aber gerade nicht"
      return 0
    fi
    systemctl enable --now docker >/dev/null 2>&1 || service docker start >/dev/null 2>&1 || true
    sleep 2
    docker info >/dev/null 2>&1 || fail "Docker ist installiert, läuft aber nicht. Prüf es mit: systemctl status docker"
  fi
  local version
  version="$(docker compose version --short 2>/dev/null | sed 's/^v//; s/[-+].*//' || true)"
  [ -n "$version" ] || fail "Docker Compose fehlt. Installiere das Paket docker-compose-plugin, unter Ubuntu heißt es auch docker-compose-v2."
  if older "$version" "2.24.0"; then fail "Docker Compose $version ist zu alt, Solva braucht mindestens 2.24. Aktualisiere das Paket docker-compose-plugin."; fi
  ok "Docker $(docker version --format '{{.Server.Version}}' 2>/dev/null || echo '?') mit Compose $version"
}

check_registry() {
  [ -z "$SOURCE" ] || return 0
  case "$(curl -sS -o /dev/null -w '%{http_code}' --max-time 15 https://ghcr.io/v2/ 2>/dev/null || true)" in
    200 | 401) ok "Die GitHub Container Registry ist erreichbar" ;;
    *) warn "ghcr.io ist gerade nicht erreichbar. Ohne Verbindung dorthin lässt sich das Image nicht laden." ;;
  esac
}

check_dns() {
  [ -n "$DOMAIN" ] && command -v getent >/dev/null 2>&1 || return 0
  local resolved addresses ip
  resolved="$(getent ahosts "$DOMAIN" 2>/dev/null | awk '{ print $1 }' | sort -u | tr '\n' ' ' || true)"
  if [ -z "$resolved" ]; then
    warn "$DOMAIN zeigt noch auf keinen Server. Leg einen A- oder AAAA-Eintrag an, sonst gibt es kein Zertifikat."
    return 0
  fi
  addresses=" $(hostname -I 2>/dev/null || true) "
  for ip in $resolved; do
    case "$addresses" in
      *" $ip "*)
        ok "$DOMAIN zeigt auf diesen Server ($ip)"
        return 0
        ;;
    esac
  done
  warn "$DOMAIN zeigt auf ${resolved% }. Steht der Server hinter NAT oder einer Cloud-Firewall, ist das normal, sonst prüf den DNS-Eintrag."
}

choose_proxy() {
  local wanted busy=""
  if [ -z "$DOMAIN" ]; then
    [ -z "$PROXY" ] || fail "Zu --proxy gehört eine Domain, zum Beispiel --domain support.example.com."
    PROXY="none"
    return 0
  fi
  if [ -z "$PROXY" ]; then
    case "$(env_get COMPOSE_PROFILES) $(env_get COMPOSE_FILE)" in
      caddy*) PROXY="caddy" ;;
      *docker/mailcow.yml*) if [ -n "$MAILCOW" ]; then PROXY="mailcow"; fi ;;
    esac
  fi
  wanted="$PROXY"
  if [ "$(env_get COMPOSE_PROFILES)" != "caddy" ]; then
    if port_busy 80; then busy="Port 80 ist"; fi
    if port_busy 443; then if [ -n "$busy" ]; then busy="Die Ports 80 und 443 sind"; else busy="Port 443 ist"; fi; fi
  fi
  case "$wanted" in
    caddy)
      [ -z "$busy" ] || fail "$busy schon belegt. Caddy braucht beide, stopp den anderen Webserver oder nimm --proxy own."
      ;;
    mailcow)
      [ -n "$MAILCOW" ] || fail "Auf diesem Server läuft kein Mailcow, das Solva ausliefern könnte."
      ;;
    "")
      if [ -z "$busy" ]; then
        PROXY="caddy"
      elif [ -n "$MAILCOW" ] && can_ask; then
        say "Mailcow belegt auf diesem Server die Ports 80 und 443. Sein Nginx kann $DOMAIN mit ausliefern."
        say "Dafür legt das Skript $MAILCOW/data/conf/nginx/solva.conf an, trägt die Domain"
        say "für das Zertifikat in die mailcow.conf ein und lädt Nginx neu. Vorher sichert es die mailcow.conf."
        if confirm "So einrichten?" "j"; then PROXY="mailcow"; else PROXY="own"; fi
      else
        PROXY="own"
      fi
      ;;
  esac
  case "$PROXY" in
    caddy) ok "Caddy übernimmt HTTPS für $DOMAIN" ;;
    mailcow) ok "Mailcow übernimmt HTTPS für $DOMAIN" ;;
    own) ok "Dein eigener Webserver übernimmt HTTPS für $DOMAIN" ;;
  esac
}

choose_port() {
  local wanted="${PORT:-3000}"
  case "$wanted" in *[!0-9]*) fail "Der Port muss eine Zahl sein." ;; esac
  if [ "$wanted" -lt 1 ] || [ "$wanted" -gt 65535 ]; then fail "Der Port muss zwischen 1 und 65535 liegen."; fi
  if [ -n "$PORT" ]; then
    if port_busy "$PORT"; then fail "Port $PORT ist schon belegt. Nimm einen anderen mit --port."; fi
    return 0
  fi
  PORT="$(free_port "$wanted")" || fail "Zwischen $wanted und $((wanted + 99)) ist kein Port frei."
  [ "$PORT" = "$wanted" ] || ok "Solva nimmt Port $PORT, weil $wanted belegt ist"
}

settings() {
  step "Einstellungen"
  if [ -n "$MAILCOW" ]; then ok "Mailcow läuft auf diesem Server als $(mailcow_get MAILCOW_HOSTNAME)"; fi
  if [ -z "$DOMAIN" ] && can_ask; then
    say "Mit einer Domain erreichst du Solva von überall über HTTPS. Ohne ist es nur auf dem Server selbst offen."
    DOMAIN="$(ask "Domain, oder leer lassen:" "")"
  fi
  normalize_domain
  choose_proxy
  choose_port
  BIND="${BIND:-127.0.0.1}"
  [[ $BIND =~ ^[0-9a-fA-F.:]+$ ]] || fail "Mit --bind gibst du eine IP-Adresse an, zum Beispiel 0.0.0.0."
}

download() {
  curl -fsSL --retry 3 --max-time 60 "$RAW/$1" -o "$2.neu" || fail "$1 ließ sich nicht von GitHub laden."
  mv "$2.neu" "$2"
}

keep_own_compose() {
  local file="$DIR/compose.yaml" seen="$DIR/.compose.sha256"
  [ -f "$file" ] && [ -f "$seen" ] || return 0
  if ! (cd "$DIR" && sha256sum --status -c .compose.sha256); then
    cp "$file" "$DIR/compose.yaml.eigene"
    warn "Du hast die compose.yaml geändert. Deine Fassung liegt jetzt in compose.yaml.eigene. Eigene Anpassungen gehören in die compose.override.yaml, die fasst das Skript nicht an."
  fi
}

fetch_files() {
  if [ -n "$SOURCE" ]; then
    install -m 755 "$SOURCE/docker/solva-host" "$BIN"
  else
    mkdir -p "$DIR/docker"
    keep_own_compose
    download compose.yaml "$DIR/compose.yaml"
    sed -i '/^    build: \.$/d' "$DIR/compose.yaml"
    (cd "$DIR" && sha256sum compose.yaml >.compose.sha256)
    if [ -d "$DIR/docker/Caddyfile" ]; then rmdir "$DIR/docker/Caddyfile" 2>/dev/null || true; fi
    download docker/Caddyfile "$DIR/docker/Caddyfile"
    download docker/mailcow.yml "$DIR/docker/mailcow.yml"
    download docker/mailcow-nginx.conf "$DIR/docker/mailcow-nginx.conf"
    download .env.example "$DIR/.env.example"
    download install.sh "$DIR/install.sh"
    chmod 755 "$DIR/install.sh"
    download docker/solva-host "$BIN"
  fi
  sed -i "s|^DIR=.*|DIR=\"\${SOLVA_DIR:-$DIR}\"|" "$BIN"
  chmod 755 "$BIN"
}

write_env() {
  if [ ! -f "$DIR/.env" ]; then cp "$DIR/.env.example" "$DIR/.env"; fi
  chmod 600 "$DIR/.env"
  env_set SOLVA_PORT "$PORT"
  env_set SOLVA_BIND "$BIND"
  if [ -n "$DOMAIN" ]; then
    env_set DOMAIN "$DOMAIN"
    env_set PUBLIC_URL "https://$DOMAIN"
    env_set TRUST_PROXY true
  fi
  case "$PROXY" in
    caddy)
      env_set COMPOSE_PROFILES caddy
      env_unset COMPOSE_FILE
      ;;
    own)
      env_unset COMPOSE_PROFILES
      env_unset COMPOSE_FILE
      ;;
    mailcow)
      env_unset COMPOSE_PROFILES
      local files="compose.yaml:docker/mailcow.yml"
      if [ -f "$DIR/compose.override.yaml" ]; then files="$files:compose.override.yaml"; fi
      env_set COMPOSE_FILE "$files"
      env_set MAILCOW_NETWORK "$(mailcow_network)"
      ;;
  esac
  ok "Einstellungen in $DIR/.env"
}

mailcow_network() {
  local id
  id="$(mailcow_compose ps -q nginx-mailcow | head -n 1)"
  docker inspect -f '{{range $name, $_ := .NetworkSettings.Networks}}{{$name}}{{"\n"}}{{end}}' "$id" | grep mailcow-network | head -n 1
}

get_image() {
  local tag
  if [ -n "$SOURCE" ]; then
    task "Image bauen" compose build solva || fail "Das Image ließ sich nicht bauen. Mehr steht in $LOG."
  elif ! task "Image von ghcr.io laden" compose pull solva; then
    tail -n 5 "$LOG" 2>/dev/null | sed 's/^/  /' >&2 || true
    tag="$(env_get SOLVA_TAG)"
    if [ -n "$tag" ] && [ "$tag" != "latest" ]; then fail "Das Image mit dem Tag $tag ließ sich nicht laden. Prüf SOLVA_TAG in $DIR/.env."; fi
    fail "Das Image $IMAGE ließ sich nicht laden. Prüf die Verbindung zu ghcr.io und versuch es noch einmal."
  fi
  if [ "$(env_get COMPOSE_PROFILES)" = "caddy" ] && ! task "Caddy laden" compose pull caddy; then
    docker image inspect caddy:2-alpine >/dev/null 2>&1 || fail "Caddy ließ sich nicht von Docker Hub laden. Mehr steht in $LOG."
    warn "Caddy ließ sich nicht aktualisieren und läuft in der vorhandenen Fassung weiter."
  fi
}

container_state() {
  docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$(compose ps -q solva 2>/dev/null | head -n 1)" 2>/dev/null || printf 'gestoppt'
}

wait_healthy() {
  local state="" seconds
  for seconds in $(seq 0 90); do
    state="$(container_state)"
    case "$state" in
      healthy)
        progress_end
        ok "Solva antwortet"
        return 0
        ;;
      unhealthy | exited | dead) break ;;
    esac
    progress "Solva startet" "$seconds"
    sleep 1
  done
  progress_end
  compose logs --tail=20 solva 2>&1 | sed 's/^/  /' || true
  fail "Solva ist nicht hochgekommen (Zustand: $state). Mehr zeigt: sudo solva logs"
}

connect_mailcow() {
  local site="$MAILCOW/data/conf/nginx/solva.conf" names
  step "Mailcow verbinden"
  if [ -f "$site" ]; then cp "$site" "$DIR/docker/mailcow-nginx.vorher"; fi
  sed "s/support\.example\.com/$DOMAIN/g" "$DIR/docker/mailcow-nginx.conf" >"$site"
  if mailcow_compose exec -T nginx-mailcow nginx -t >>"$LOG" 2>&1 </dev/null; then
    mailcow_compose exec -T nginx-mailcow nginx -s reload >>"$LOG" 2>&1 </dev/null
    ok "Mailcows Nginx liefert $DOMAIN aus"
  else
    if [ -f "$DIR/docker/mailcow-nginx.vorher" ]; then mv "$DIR/docker/mailcow-nginx.vorher" "$site"; else rm -f "$site"; fi
    warn "Mailcows Nginx nimmt die Konfiguration nicht an, sie ist wieder entfernt. Der Grund steht in $LOG, Mailcow läuft unverändert weiter."
    return 0
  fi
  rm -f "$DIR/docker/mailcow-nginx.vorher"
  if [ "$(mailcow_get SKIP_LETS_ENCRYPT)" = "y" ]; then
    warn "Mailcow holt keine Zertifikate selbst. Sorg dafür, dass dein Zertifikat auch für $DOMAIN gilt."
    return 0
  fi
  names="$(mailcow_get ADDITIONAL_SAN)"
  case ",$names," in
    *",$DOMAIN,"*) ok "$DOMAIN steht schon in der mailcow.conf" ;;
    *)
      cp -p "$MAILCOW/mailcow.conf" "$MAILCOW/mailcow.conf.vor-solva"
      if grep -q '^ADDITIONAL_SAN=' "$MAILCOW/mailcow.conf"; then
        sed -i "s|^ADDITIONAL_SAN=.*|ADDITIONAL_SAN=${names:+$names,}$DOMAIN|" "$MAILCOW/mailcow.conf"
      else
        printf 'ADDITIONAL_SAN=%s\n' "$DOMAIN" >>"$MAILCOW/mailcow.conf"
      fi
      if mailcow_compose up -d --no-deps acme-mailcow >>"$LOG" 2>&1; then
        ok "Mailcow holt ein Zertifikat für $DOMAIN, das dauert ein paar Minuten"
      else
        warn "Der Dienst acme-mailcow ließ sich nicht neu starten. Hol es nach mit: cd $MAILCOW && docker compose up -d acme-mailcow"
      fi
      ;;
  esac
}

fresh() { compose exec -T solva solva users 2>/dev/null </dev/null | grep -q '^Es gibt noch kein Konto'; }

running_version() { compose exec -T solva solva version 2>/dev/null </dev/null | tr -d '\r' || true; }

report() {
  local address tunnel="" ip
  DOMAIN="${DOMAIN:-$(env_get DOMAIN)}"
  ip="$(hostname -I 2>/dev/null | awk '{ print $1 }' || true)"
  if [ -n "$DOMAIN" ]; then
    address="https://$DOMAIN"
  elif [ "$BIND" = "127.0.0.1" ] || [ "$BIND" = "::1" ]; then
    address="http://127.0.0.1:$PORT"
    tunnel="ssh -L $PORT:127.0.0.1:$PORT ${SUDO_USER:-root}@${ip:-dein-server}"
  else
    address="http://${ip:-localhost}:$PORT"
  fi
  step "Fertig"
  if [ -n "$tunnel" ]; then
    say "Solva ist nur auf diesem Server selbst erreichbar. Von deinem Rechner aus öffnest du zuerst einen Tunnel:"
    say ""
    say "  $tunnel"
    say ""
  fi
  if [ "$PROXY" = "own" ]; then
    say "Leite $DOMAIN in deinem Webserver auf http://127.0.0.1:$PORT weiter. Beispiele stehen in der Anleitung:"
    say "https://github.com/$REPO/blob/main/docs/https.md"
    say ""
  fi
  if fresh; then
    say "Öffne Solva und leg gleich das erste Konto an. Bis dahin kann das jeder, der die Adresse kennt."
  else
    say "Solva ist schon eingerichtet, melde dich mit deinem Konto an."
  fi
  say ""
  say "  ${bold}${address}${reset}"
  say ""
  say "Nützliche Befehle:"
  say "  sudo solva status    Zustand, Version und Adresse"
  say "  sudo solva env       Einstellungen in der .env ändern"
  say "  sudo solva update    Auf die neueste Version aktualisieren"
  say "  sudo solva backup    Daten sichern"
  say "  sudo solva help      Alle Befehle"
}

prepare_data() {
  local project pair target volume source moved="" targets=()
  project="$(compose config --format json | tr -d '\n' | sed -n 's/^{ *"name": *"\([^"]*\)".*/\1/p')"
  for pair in data:data caddy-data:caddy/data caddy-config:caddy/config; do
    target="$DIR/${pair#*:}"
    if [ -n "$(ls -A "$target" 2>/dev/null)" ]; then continue; fi
    volume="$(docker volume ls -q --filter "label=com.docker.compose.project=${project:-solva}" --filter "label=com.docker.compose.volume=${pair%%:*}" | head -n 1)"
    if [ -z "$volume" ]; then continue; fi
    source="$(docker volume inspect -f '{{.Mountpoint}}' "$volume")"
    if [ -z "$(ls -A "$source" 2>/dev/null)" ]; then continue; fi
    if [ -z "$moved" ]; then compose --profile caddy stop >>"$LOG" 2>&1 || true; fi
    targets+=("$target")
    mkdir -p "$(dirname "$target")"
    rm -rf "${target:?}.neu"
    if ! cp -a "$source" "$target.neu" 2>>"$LOG"; then
      for target in "${targets[@]}"; do rm -rf "${target:?}.neu"; done
      if [ -f "$DIR/.compose.vorher" ]; then
        mv "$DIR/.compose.vorher" "$DIR/compose.yaml"
        (cd "$DIR" && sha256sum compose.yaml >.compose.sha256)
      fi
      compose start >>"$LOG" 2>&1 || true
      fail "Das Volume $volume ließ sich nicht nach $DIR kopieren. Es ist unverändert, Solva läuft damit weiter. Mehr steht in $LOG."
    fi
    moved="$moved $volume"
  done
  for target in "${targets[@]}"; do
    if [ -d "$target" ]; then rmdir "$target"; fi
    mv "$target.neu" "$target"
  done
  if [ ! -d "$DIR/data" ]; then install -d -m 700 -o 1000 -g 1000 "$DIR/data"; fi
  rm -f "$DIR/.compose.vorher"
  if [ -n "$moved" ]; then
    ok "Deine Daten liegen jetzt in Ordnern unter $DIR"
    say "Die alten Volumes bleiben als Reserve. Läuft alles, löschst du sie mit: sudo docker volume rm$moved"
  fi
}

install_solva() {
  check_system
  ensure_docker
  find_mailcow
  check_registry
  settings
  check_dns
  step "Solva einrichten"
  mkdir -p "$DIR"
  fetch_files
  write_env
  get_image
  prepare_data
  task "Container starten" compose up -d || fail "Der Container ließ sich nicht starten. Mehr steht in $LOG."
  wait_healthy
  if [ "$PROXY" = "mailcow" ]; then connect_mailcow; fi
  report
}

save_before_update() {
  local dir="$DIR/backups" file
  [ "$(container_state)" = "healthy" ] || return 0
  mkdir -p "$dir"
  chmod 700 "$dir"
  file="$dir/vor-update-$(date +%Y-%m-%d-%H%M%S).tar.gz"
  if (umask 077 && compose exec -T solva solva backup >"$file" 2>>"$LOG" </dev/null) && gzip -t "$file" 2>/dev/null; then
    ok "Daten gesichert in $file"
    find "$dir" -maxdepth 1 -name 'vor-update-*.tar.gz' | sort | head -n -3 | xargs -r rm -f
  else
    rm -f "$file"
    log "Keine Sicherung vor dem Update"
  fi
}

reconfigure() {
  local port
  port="$(env_get SOLVA_PORT)"
  step "Einstellungen"
  find_mailcow
  normalize_domain
  if [ -n "$DOMAIN" ]; then
    choose_proxy
    check_dns
  elif [ -n "$PROXY" ]; then
    fail "Zu --proxy gehört eine Domain, zum Beispiel --domain support.example.com."
  fi
  if [ -n "$PORT" ] && [ "$PORT" != "${port:-3000}" ]; then choose_port; fi
  PORT="${PORT:-${port:-3000}}"
  BIND="${BIND:-$(env_get SOLVA_BIND)}"
  BIND="${BIND:-127.0.0.1}"
  write_env
}

update_solva() {
  local before after changed=""
  if [ -n "$DOMAIN$PROXY$PORT$BIND" ]; then changed=1; fi
  [ -f "$DIR/compose.yaml" ] || fail "In $DIR liegt keine Installation. Ohne --update richtest du Solva neu ein."
  step "Solva aktualisieren"
  ensure_docker
  before="$(running_version)"
  save_before_update
  if [ -z "$SOURCE" ]; then cp -p "$DIR/compose.yaml" "$DIR/.compose.vorher"; fi
  fetch_files
  if [ ! -f "$DIR/.env" ]; then
    cp "$DIR/.env.example" "$DIR/.env"
    chmod 600 "$DIR/.env"
  fi
  if [ -n "$changed" ]; then reconfigure; fi
  get_image
  prepare_data
  task "Container neu starten" compose up -d --remove-orphans || fail "Der Container ließ sich nicht starten. Mehr steht in $LOG."
  wait_healthy
  docker image prune -f --filter "label=org.opencontainers.image.title=Solva" >>"$LOG" 2>&1 || true
  after="$(running_version)"
  if [ -n "$before" ] && [ "$before" != "$after" ]; then
    ok "Solva ist jetzt auf $after, vorher $before"
  else
    ok "Solva $after ist aktuell"
  fi
  if [ "$PROXY" = "mailcow" ]; then connect_mailcow; fi
  if [ -n "$changed" ]; then report; fi
}

check_only() {
  normalize_domain
  check_system
  ensure_docker
  find_mailcow
  check_registry
  if [ -n "$MAILCOW" ]; then ok "Mailcow läuft auf diesem Server als $(mailcow_get MAILCOW_HOSTNAME)"; fi
  if installed; then
    ok "In $DIR liegt schon eine Installation, ein erneuter Aufruf aktualisiert sie"
  else
    choose_port
    ok "Port $PORT ist frei"
  fi
  check_dns
  step "Ergebnis"
  if [ "$WARNINGS" -eq 0 ]; then ok "Der Server passt."; else say "Schau dir die Hinweise mit einem ! oben an."; fi
}

installed() { [ -f "$DIR/compose.yaml" ] && [ -f "$DIR/.env" ]; }

find_source
DIR="${DIR:-${SOURCE:-/opt/solva}}"
[[ $DIR =~ ^/[A-Za-z0-9._/-]+$ ]] || fail "Der Installationsordner muss ein absoluter Pfad ohne Leerzeichen und Sonderzeichen sein, zum Beispiel /opt/solva."
if [ -n "$SOURCE" ] && [ "$DIR" != "$SOURCE" ]; then SOURCE=""; fi

[ "$(id -u)" -eq 0 ] || fail "Starte das Skript mit sudo, es richtet Docker, den Ordner $DIR und den Befehl solva ein."
command -v curl >/dev/null 2>&1 || fail "curl fehlt. Installiere es zuerst, zum Beispiel mit: apt install curl"
init_log

say "${bold}Solva${reset}, das Ticketsystem für dein Postfach"
say "${dim}Ordner $DIR, Protokoll $LOG${reset}"

case "$MODE" in
  check) check_only ;;
  update) update_solva ;;
  *)
    if installed; then
      say "In $DIR gibt es schon eine Installation. Sie wird aktualisiert, deine Daten bleiben."
      update_solva
    else
      install_solva
    fi
    ;;
esac
