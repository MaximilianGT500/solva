# Die `.env` erklärt

Die `.env` ist eine kleine Textdatei, die neben der `compose.yaml` liegt. Darin steht, was Solva schon beim Start wissen muss, vor allem unter welcher Adresse du es erreichst. Postfächer, Team, Regeln und alles andere stellst du im Browser unter **Einstellungen** ein.

- [Brauche ich die überhaupt?](#brauche-ich-die-überhaupt)
- [So änderst du sie](#so-änderst-du-sie)
- [Fertige Beispiele](#fertige-beispiele)
- [Alle Variablen](#alle-variablen)
- [Typische Fehler](#typische-fehler)
- [Ohne Docker](#ohne-docker)

## Brauche ich die überhaupt?

- **Du hast das Installationsskript benutzt:** Dann gibt es sie schon, fertig ausgefüllt unter `/opt/solva/.env`. Du musst nichts tun.
- **Du öffnest Solva nur über einen SSH-Tunnel:** Dann läuft es auch ohne diese Datei.
- **Du willst eine eigene Domain, einen anderen Port oder größere Anhänge:** Dann brauchst du ein paar Zeilen. Such dir unten das passende [Beispiel](#fertige-beispiele) aus.

## So änderst du sie

Mit dem Installationsskript ist es ein Befehl. Er öffnet die Datei, prüft sie nach dem Speichern und startet Solva mit den neuen Werten:

```sh
sudo solva env
```

Von Hand sind es drei Schritte:

```sh
cp .env.example .env
nano .env
docker compose up -d
```

`docker compose restart` reicht nicht. Der Befehl startet Solva neu, liest die `.env` aber nicht noch einmal ein.

Die Vorlage [`.env.example`](../.env.example) erklärt jede Zeile direkt an Ort und Stelle. Zeilen mit `#` am Anfang sind Erklärungen oder ausgeschaltete Einstellungen.

## Fertige Beispiele

Kopier das passende Beispiel in deine `.env` und tausch die Domain aus. Was du nicht angibst, bleibt auf dem Standard.

### Eigene Domain, Solva holt das Zertifikat

Für einen Server, auf dem noch kein Webserver läuft. Die Ports 80 und 443 müssen frei und die Domain auf den Server gerichtet sein.

```ini
DOMAIN=support.example.com
COMPOSE_PROFILES=caddy
PUBLIC_URL=https://support.example.com
TRUST_PROXY=true
```

Neben der `compose.yaml` muss dafür auch [`docker/Caddyfile`](../docker/Caddyfile) liegen.

### Neben Mailcow auf demselben Server

Mailcow belegt die Ports 80 und 443 schon. Sein Nginx liefert Solva mit aus.

```ini
PUBLIC_URL=https://support.example.com
TRUST_PROXY=true
COMPOSE_FILE=compose.yaml:docker/mailcow.yml
MAILCOW_NETWORK=mailcowdockerized_mailcow-network
```

In Mailcow gehört noch eine kleine Datei dazu. Die Schritte stehen unter [Domain und HTTPS](https.md#neben-mailcow), das Installationsskript erledigt sie auf Wunsch selbst.

### Hinter deinem eigenen Webserver

Du hast schon Nginx, Caddy, Apache oder Traefik und leitest die Domain dort auf `127.0.0.1:3000` weiter.

```ini
PUBLIC_URL=https://support.example.com
TRUST_PROXY=true
```

### Im Heimnetz, ohne HTTPS

```ini
SOLVA_BIND=0.0.0.0
```

Solva ist dann für jedes Gerät erreichbar, das deinen Server erreicht. Dein Passwort geht dabei unverschlüsselt durchs Netz. Für einen Server im Internet ist das nichts.

## Alle Variablen

Alle sind freiwillig.

### Adresse und Port

| Variable      | Was sie bewirkt                                                                                                                                                                                   | Standard    |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `SOLVA_PORT`  | Der Port auf deinem Server. Ändere ihn, wenn 3000 schon belegt ist.                                                                                                                               | `3000`      |
| `SOLVA_BIND`  | Wer den Port erreicht. `127.0.0.1` heißt nur der Server selbst, `0.0.0.0` heißt alle.                                                                                                             | `127.0.0.1` |
| `PUBLIC_URL`  | Die Adresse, die du im Browser eingibst, mit `https://`. Daraus entstehen die Links in Einladungen, Umfragen und Meldungen. Steht sie hier, hat sie Vorrang vor der Adresse in den Einstellungen. | leer        |
| `TRUST_PROXY` | `true`, wenn ein Webserver vor Solva steht. Nur dann sieht Solva die echte Adresse deiner Besucher und merkt, dass die Verbindung verschlüsselt ist.                                              | `false`     |

Bei `TRUST_PROXY` lohnt sich ein genauer Blick. Steht es hinter einem Webserver auf `false`, hält Solva alle Besucher für ein und denselben. Rät dann jemand mehrmals ein falsches Passwort, musst auch du warten. Steht es ohne Webserver davor auf `true`, kann jeder eine beliebige Adresse vortäuschen und die Sperre umgehen.

### HTTPS

| Variable           | Was sie bewirkt                                                                                                  | Standard                            |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `DOMAIN`           | Die Domain für das mitgelieferte Caddy, ohne `https://`                                                          | leer                                |
| `COMPOSE_PROFILES` | `caddy` startet Caddy mit                                                                                        | leer                                |
| `COMPOSE_FILE`     | Welche Dateien Docker liest, mit Doppelpunkt getrennt. Für Mailcow kommt `docker/mailcow.yml` dazu.              | `compose.yaml`                      |
| `MAILCOW_NETWORK`  | Das Docker-Netz von Mailcow. Es weicht nur ab, wenn du in der `mailcow.conf` den `COMPOSE_PROJECT_NAME` änderst. | `mailcowdockerized_mailcow-network` |

### Betrieb

| Variable           | Was sie bewirkt                                                                                                     | Standard                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `MAX_UPLOAD_MB`    | Größte erlaubte Datei in Megabyte. Viele Mailserver nehmen höchstens 25 MB an.                                      | `25`                         |
| `SOLVA_TAG`        | Welches Image läuft: `latest`, eine Reihe wie `1.2` oder eine genaue Version wie `1.2.0`                            | `latest`                     |
| `DEFAULT_LANGUAGE` | `de` oder `en`. Gilt beim Einrichten, wenn der Browser keine der beiden verlangt.                                   | `de`                         |
| `APP_SECRET`       | Eigener Schlüssel für die Passwörter der Postfächer. Änderst du ihn später, musst du alle Postfächer neu verbinden. | wird erzeugt und gespeichert |

## Typische Fehler

| Was passiert                          | Woran es liegt                                                                                                                                               |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Nach dem Speichern ändert sich nichts | Übernimm die Datei mit `sudo solva env` oder `docker compose up -d`. Ein `restart` reicht nicht.                                                             |
| Ein Wert kommt verstümmelt an         | `$`, `#` und Leerzeichen haben eine Bedeutung. Setz den Wert in einfache Anführungszeichen: `APP_SECRET='pa$$wort #1'`                                       |
| Docker meldet `invalid hostPort`      | Bei `SOLVA_PORT` steht etwas anderes als eine Zahl, oft ein Leerzeichen neben dem `=`.                                                                       |
| Die Datei wird nicht gefunden         | Sie heißt genau `.env`, mit Punkt am Anfang und ohne Endung. Der Editor von Windows hängt gern `.txt` an. Sie liegt im selben Ordner wie die `compose.yaml`. |
| Du findest die Datei nicht im Ordner  | Namen mit Punkt am Anfang sind versteckt. `ls -a` zeigt sie.                                                                                                 |

## Ohne Docker

Startest du Solva direkt mit Node.js, liest `npm start` dieselbe Datei. Statt `SOLVA_PORT`, `SOLVA_BIND` und der Variablen für HTTPS gelten dann diese:

| Variable   | Was sie bewirkt                                                                   | Standard  |
| ---------- | --------------------------------------------------------------------------------- | --------- |
| `PORT`     | Der Port der Oberfläche                                                           | `3000`    |
| `HOST`     | Die Adresse, auf der Solva lauscht. Hinter einem Webserver nimmst du `127.0.0.1`. | `0.0.0.0` |
| `DATA_DIR` | Der Ordner für Datenbank, Anhänge und Schlüssel                                   | `./data`  |
| `DEMO`     | `true` zeigt erfundene Daten statt deiner Tickets, wie `npm run demo`             | `false`   |
