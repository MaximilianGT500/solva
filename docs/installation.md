# Installation

Solva läuft als ein einzelner Container auf deinem Server. Du richtest es in etwa fünf Minuten ein, am einfachsten mit dem Skript.

- [Was du brauchst](#was-du-brauchst)
- [Mit dem Installationsskript](#mit-dem-installationsskript)
- [Mit Docker Compose](#mit-docker-compose)
- [Aus dem Quellcode](#aus-dem-quellcode)
- [Ohne Docker](#ohne-docker)
- [Unter Windows und macOS](#unter-windows-und-macos)
- [Nur ansehen](#nur-ansehen)
- [Der erste Start](#der-erste-start)
- [Wenn etwas nicht klappt](#wenn-etwas-nicht-klappt)

## Was du brauchst

| Was             | Wie viel                                                                                      |
| --------------- | --------------------------------------------------------------------------------------------- |
| Server          | Linux mit `amd64` oder `arm64`. Das kann derselbe Server sein, auf dem dein Mailserver läuft. |
| Arbeitsspeicher | Etwa 200 MB                                                                                   |
| Speicherplatz   | Etwa 400 MB für das Image, dazu Datenbank und Anhänge                                         |
| Docker          | Compose ab Version 2.24. Fehlt Docker, richtet das Skript es ein.                             |
| Postfach        | Eins mit IMAP und SMTP, siehe [Postfach verbinden](postfach.md)                               |
| Domain          | Freiwillig. Ohne Domain erreichst du Solva über einen [SSH-Tunnel](https.md#ssh-tunnel).      |

## Mit dem Installationsskript

```sh
curl -fsSL https://raw.githubusercontent.com/MaximilianGT500/solva/main/install.sh | sudo bash
```

Das Skript geht so vor:

1. Es prüft Architektur, Arbeitsspeicher, Speicherplatz und Docker. Fehlt Docker, fragt es, ob es das offizielle Skript von get.docker.com ausführen soll.
2. Es fragt nach einer Domain. Sind die Ports 80 und 443 frei, startet es Caddy mit und holt das Zertifikat. Belegt Mailcow die Ports, bietet es an, Solva über dessen Nginx auszuliefern. Mehr dazu unter [Domain und HTTPS](https.md).
3. Es legt die Dateien in `/opt/solva` ab, lädt das Image, startet Solva und wartet, bis es antwortet.
4. Es zeigt dir die Adresse.

Was es tut, steht in `/var/log/solva-install.log`. Willst du das Skript vorher lesen, lade es herunter und starte es dann:

```sh
curl -fsSLO https://raw.githubusercontent.com/MaximilianGT500/solva/main/install.sh
less install.sh
sudo bash install.sh
```

### Optionen

Ohne Rückfragen geht es mit Optionen:

```sh
curl -fsSL https://raw.githubusercontent.com/MaximilianGT500/solva/main/install.sh | sudo bash -s -- --domain support.example.com --yes
```

| Option           | Bedeutung                                                                                                |
| ---------------- | -------------------------------------------------------------------------------------------------------- |
| `--domain NAME`  | Domain für HTTPS                                                                                         |
| `--proxy ART`    | Wer HTTPS übernimmt: `caddy`, `mailcow` oder `own` für deinen eigenen Webserver. Sonst wählt das Skript. |
| `--port ZAHL`    | Port auf dem Server, Standard `3000`                                                                     |
| `--bind ADRESSE` | Adresse, an der der Port lauscht, Standard `127.0.0.1`                                                   |
| `--dir ORDNER`   | Installationsordner, Standard `/opt/solva`                                                               |
| `--update`       | Eine bestehende Installation aktualisieren                                                               |
| `--check`        | Nur prüfen, ob der Server passt, ohne etwas zu verändern                                                 |
| `--yes`          | Keine Rückfragen. An Mailcow ändert das Skript dann nur etwas, wenn du auch `--proxy mailcow` angibst.   |

Ein zweiter Aufruf aktualisiert Solva. Mit Optionen ändert er dabei die Einstellungen, zum Beispiel wenn du später eine Domain dazunimmst:

```sh
sudo bash /opt/solva/install.sh --domain support.example.com
```

### Der Befehl `solva`

Das Skript richtet außerdem den Befehl `solva` ein. Damit siehst du den Zustand, änderst die `.env`, spielst Updates ein und sicherst deine Daten. Alle Befehle stehen unter [Betrieb](betrieb.md#der-befehl-solva).

## Mit Docker Compose

Das Image liegt in der GitHub Container Registry unter `ghcr.io/maximiliangt500/solva`.

```sh
mkdir solva && cd solva
curl -fsSLO https://raw.githubusercontent.com/MaximilianGT500/solva/main/compose.yaml
curl -fsSL -o .env https://raw.githubusercontent.com/MaximilianGT500/solva/main/.env.example
docker compose up -d
```

Solva lauscht zuerst nur auf `127.0.0.1:3000`. Wie du es unter einer Domain erreichbar machst, steht unter [Domain und HTTPS](https.md), alle Einstellungen unter [Die .env erklärt](env.md).

| Tag      | Was du bekommst                             |
| -------- | ------------------------------------------- |
| `latest` | Den neuesten Stand                          |
| `1.3`    | Version 1.3 mit allen Fehlerbehebungen dazu |
| `1.3.0`  | Genau diese Version                         |
| `sha-…`  | Das Image zu einem bestimmten Commit        |

Das Image läuft auf `amd64` und `arm64`. Solva arbeitet ohne Root-Rechte, und das Dateisystem des Containers ist schreibgeschützt. Schreiben kann Solva nur in den Ordner `data` neben der `compose.yaml`, dort liegen Datenbank, Anhänge und Schlüssel. Er gehört dem Benutzer 1000, andere Benutzer des Servers können ihn nicht lesen. Die Rechte setzt der Container beim Start selbst. Nimmst du Caddy dazu, legt es seine Zertifikate in den Ordner `caddy`. Docker-Volumes gibt es nicht.

Eigene Anpassungen schreibst du in eine `compose.override.yaml` daneben. Docker nimmt sie von selbst dazu, und ein Update lässt sie in Ruhe. Steht in deiner `.env` ein `COMPOSE_FILE`, hängst du die Datei dort an: `COMPOSE_FILE=compose.yaml:docker/mailcow.yml:compose.override.yaml`.

## Aus dem Quellcode

Hast du das Repository geklont oder als ZIP geladen, baut das Skript das Image an Ort und Stelle:

```sh
git clone https://github.com/MaximilianGT500/solva.git
cd solva
sudo bash install.sh
```

Von Hand geht dasselbe so:

```sh
cp .env.example .env
docker compose up -d --build
```

## Ohne Docker

Du brauchst Node.js 22.18 oder neuer.

```sh
git clone https://github.com/MaximilianGT500/solva.git
cd solva
npm ci
npm run build
cp .env.example .env
npm start
```

Datenbank, Anhänge und Schlüssel liegen dann im Ordner `data`. Die Variablen `SOLVA_PORT` und `SOLVA_BIND` gelten nur für Docker, hier nimmst du [`PORT` und `HOST`](env.md#ohne-docker).

Damit Solva nach einem Neustart des Servers wieder läuft, legst du einen Dienst an, zum Beispiel `/etc/systemd/system/solva.service`. Der Ordner muss dem Benutzer gehören, der dort steht:

```ini
[Unit]
Description=Solva
After=network-online.target
Wants=network-online.target

[Service]
User=solva
WorkingDirectory=/opt/solva
ExecStart=/usr/bin/env npm start
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

```sh
sudo systemctl enable --now solva
```

## Unter Windows und macOS

Mit Docker Desktop läuft Solva auch auf deinem Rechner. Das Installationsskript ist nur für Linux, nimm stattdessen [Docker Compose](#mit-docker-compose) oder den Quellcode. In der PowerShell heißt der Befehl zum Herunterladen `curl.exe` statt `curl`.

Solva holt nur Mails ab, solange dein Rechner läuft. Für den Alltag gehört es auf einen Server.

## Nur ansehen

Die Demo läuft mit erfundenen Daten, ohne Postfach und ohne echte Mails:

```sh
docker run --rm -p 3000:3000 ghcr.io/maximiliangt500/solva node server/index.ts --demo
```

Danach öffnest du `http://localhost:3000`. Mit Strg+C ist alles wieder weg.

## Der erste Start

1. **Konto anlegen.** Öffne die Adresse, die dir das Skript zeigt. Das erste Konto gehört dem Inhaber. Erledige das gleich nach dem Start: Bis dahin kann es jeder anlegen, der die Adresse kennt.
2. **Postfach verbinden.** Adresse und Passwort genügen meistens. Was dein Anbieter verlangt, steht unter [Postfach verbinden](postfach.md).
3. **Team einladen.** Unter Einstellungen, Team verschickst du Einladungen und vergibst Rollen.
4. **Zweiten Faktor einschalten.** Unter Einstellungen, Sicherheit. Bei einem Ticketsystem im Internet lohnt sich das für alle.

## Wenn etwas nicht klappt

| Was passiert                             | Was hilft                                                                                                                                       |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Der Browser zeigt „Verbindung abgelehnt“ | Solva ist nur auf dem Server selbst offen. Öffne einen [SSH-Tunnel](https.md#ssh-tunnel) oder richte eine [Domain](https.md) ein.               |
| Das Postfach lässt sich nicht verbinden  | Die häufigsten Meldungen erklärt [Postfach verbinden](postfach.md#wenn-es-nicht-klappt).                                                        |
| Port 3000 ist belegt                     | Setz `SOLVA_PORT` in der [`.env`](env.md) auf einen anderen Port.                                                                               |
| Änderungen in der `.env` wirken nicht    | `restart` liest die Datei nicht neu. Nimm `sudo solva env` oder `docker compose up -d`.                                                         |
| Solva startet nicht                      | Den Grund zeigt `sudo solva logs` oder `docker compose logs solva`.                                                                             |
| Du kommst nicht weiter                   | Eröffne ein [Issue](https://github.com/MaximilianGT500/solva/issues) mit den passenden Zeilen aus dem Protokoll, ohne Passwörter und Schlüssel. |
