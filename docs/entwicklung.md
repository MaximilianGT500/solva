# Entwicklung

- [Loslegen](#loslegen)
- [Befehle](#befehle)
- [Aufbau](#aufbau)
- [Tests](#tests)
- [Texte und Sprachen](#texte-und-sprachen)
- [Demo für den Browser](#demo-für-den-browser)
- [Neue Version veröffentlichen](#neue-version-veröffentlichen)
- [Das Repository einrichten](#das-repository-einrichten)

## Loslegen

Du brauchst Node.js 22.18 oder neuer.

```sh
git clone https://github.com/MaximilianGT500/solva.git
cd solva
npm ci
npm run dev -- --demo
```

Danach läuft die Oberfläche unter `http://localhost:5173` mit erfundenen Daten und lädt bei jeder Änderung neu. Ohne `--demo` startest du ohne Beispieldaten und verbindest dein eigenes Postfach.

## Befehle

| Befehl                  | Wirkung                                                      |
| ----------------------- | ------------------------------------------------------------ |
| `npm run dev`           | Server und Oberfläche mit Neuladen, Oberfläche auf Port 5173 |
| `npm run dev -- --demo` | Dasselbe mit Demo-Daten                                      |
| `npm run build`         | Oberfläche nach `dist` bauen                                 |
| `npm start`             | Server starten, liefert die gebaute Oberfläche aus           |
| `npm run demo`          | Server mit Demo-Daten starten                                |
| `npm run demo:build`    | [Demo für den Browser](#demo-für-den-browser) bauen          |
| `npm run cli -- help`   | Kommandozeile für Konten und Sicherungen                     |
| `npm test`              | Tests                                                        |
| `npm run check`         | Typen prüfen                                                 |
| `npm run format`        | Code formatieren                                             |

## Aufbau

```
server/    Node-Server: Schnittstelle, Fachlogik, IMAP und SMTP
shared/    Typen und Regeln für Server und Oberfläche
web/       Oberfläche mit React und Tailwind CSS
demo/      Demo, die ganz im Browser läuft
docker/    Caddy, Mailcow-Anbindung und der Befehl „solva“
docs/      Anleitungen
test/      Tests
```

Der Server läuft direkt aus den TypeScript-Dateien, Node.js entfernt die Typen beim Laden. Einen Build braucht nur die Oberfläche. Daten liegen in SQLite über das eingebaute `node:sqlite`, es gibt keine nativen Abhängigkeiten.

## Tests

`npm test` läuft ohne Netz und ohne Docker. Ein eigener Test achtet darauf, dass Anleitungen, `.env.example` und Code zusammenpassen, dass Verweise stimmen und die Version überall dieselbe ist.

Änderst du `install.sh` oder etwas in `docker/`, prüf es mit `shellcheck install.sh docker/solva docker/solva-host docker/entrypoint.sh`.

## Texte und Sprachen

Texte stehen auf Deutsch direkt im Code, in `t('…')`. Für andere Sprachen ist der deutsche Text der Schlüssel, die Übersetzung steht in `shared/languages/`. Änderst du einen Text, meldet `npm test`, welche Übersetzung fehlt oder übrig ist.

```ts
t('An {name}', { name })
plural(n, 'Ticket gelöst', '{n} Tickets gelöst')
count(n, 'Ticket', 'Tickets')
```

Texte, die schon beim Laden des Servers entstehen, markierst du mit `msg('…')` und übersetzt sie erst bei der Ausgabe mit `t()`. Heißt ein deutsches Wort in der anderen Sprache je nach Stelle anders, hängst du mit `|` einen Hinweis an, zum Beispiel `t('Antworten|Anzahl')`.

So kommt eine Sprache dazu:

1. Kopier `shared/languages/en.ts` und übersetz die rechte Seite.
2. Trag die Sprache in `LANGUAGES` in `shared/text.ts` ein.
3. Lad den neuen Katalog in `server/lib/language.ts`, `web/lib/language.ts` und `demo/language.ts`.
4. Ergänz ihn in `test/languages.test.ts`.

## Demo für den Browser

```sh
npm run demo:build
```

In der Demo laufen Server und Datenbank im Browser, mit dem echten Code von Solva. Änderungen bleiben also auf dem eigenen Rechner. Das Ergebnis liegt in `demo/dist`, besteht nur aus Dateien und läuft auf jedem Webserver.

Die Website von Solva gehört zu [lunoxia-studio.de](https://lunoxia-studio.de/solva/) und liegt nicht in diesem Repository. Nach einer neuen Version übernimmst du dort `docs`, `CHANGELOG.md` und die Dateien aus `demo/dist`.

## Neue Version veröffentlichen

1. Setz die Version mit `npm version 1.3.0 --no-git-tag-version`.
2. Schreib den Eintrag oben in den [Changelog](../CHANGELOG.md), mit der Überschrift `## 1.3.0 (JJJJ-MM-TT)`.
3. Bring beides auf `main`.

Den Rest erledigt GitHub. Der Workflow **Docker-Image** baut das Image für `amd64` und `arm64`, startet es zur Probe und legt es als `latest`, `1.3.0`, `1.3` und `1` in die Registry. Danach entsteht das Release mit dem Text aus dem Changelog. Ohne neue Versionsnummer bekommt nur `latest` den neuen Stand.

## Das Repository einrichten

Diese Schritte sind nur einmal nötig. Den ersten brauchst du nur, wenn dein Repository anders heißt.

1. Ersetz `MaximilianGT500/solva` und `ghcr.io/maximiliangt500/solva` im ganzen Projekt durch deinen Namen. Docker erlaubt im Namen des Images nur Kleinbuchstaben.
2. Lad das Projekt auf GitHub hoch. Der erste Lauf von **Docker-Image** legt das Paket an.
3. Öffne auf der Seite des Pakets die Einstellungen und prüf, ob es öffentlich ist. Sonst kann es niemand ohne Anmeldung laden.
4. Schalte unter **Settings › Security** die Meldung von Sicherheitslücken ein.
5. Lad unter **Settings › General** bei **Social preview** das Bild `docs/bilder/social-preview.png` hoch. Es erscheint, wenn jemand den Link teilt.
6. Trag auf der Startseite des Repositorys unter **About** Beschreibung, Website und Themen ein, zum Beispiel `helpdesk`, `ticket-system`, `customer-support`, `imap`, `smtp` und `self-hosted`.
