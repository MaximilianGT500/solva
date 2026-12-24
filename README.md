<div align="center">
  <a href="https://lunoxia-studio.de/solva/"><img src="docs/bilder/banner.webp" alt="Solva, das Ticketsystem für dein Support-Postfach" width="100%"></a>
  <h1>Solva</h1>
  <p>Ticketsystem für dein Support-Postfach</p>

[![Prüfung](https://img.shields.io/github/actions/workflow/status/MaximilianGT500/solva/ci.yml?branch=main&label=Pr%C3%BCfung&style=flat-square&labelColor=000000&color=404040)](https://github.com/MaximilianGT500/solva/actions/workflows/ci.yml)
[![Version](https://img.shields.io/github/v/release/MaximilianGT500/solva?label=Version&style=flat-square&labelColor=000000&color=404040)](CHANGELOG.md)
[![Docker-Image](https://img.shields.io/badge/Docker-ghcr.io-404040?style=flat-square&logo=docker&logoColor=white&labelColor=000000)](https://github.com/MaximilianGT500/solva/pkgs/container/solva)
[![Lizenz](https://img.shields.io/github/license/MaximilianGT500/solva?label=Lizenz&style=flat-square&labelColor=000000&color=404040)](LICENSE)

<a href="https://lunoxia-studio.de/solva/">Website</a> &emsp; <a href="https://lunoxia-studio.de/solva/demo/">Demo</a> &emsp; <a href="#installation">Installation</a> &emsp; <a href="docs/env.md">Die&nbsp;.env&nbsp;erklärt</a> &emsp; <a href="CHANGELOG.md">Changelog</a>

</div>

Solva macht aus jeder Mail an dein Support-Postfach ein Ticket, und dein Team antwortet gemeinsam aus einer Oberfläche. Du brauchst dafür nur ein Postfach mit IMAP und SMTP, zum Beispiel bei GMX, IONOS, Gmail oder auf deinem eigenen Mailserver. Alles läuft in einem Container auf deinem eigenen Server.

<img src="docs/bilder/liste.webp" alt="Ticketliste mit Priorität, Tags, Frist und zuständiger Person" width="100%">

## Was Solva kann

<table>
  <tr>
    <td width="50%"><img src="docs/bilder/ticket.webp" alt="Ein Ticket mit Nachrichten, interner Notiz und Angaben zur Kundin"></td>
    <td width="50%"><img src="docs/bilder/berichte.webp" alt="Berichte mit neuen und gelösten Tickets und Antwortzeiten"></td>
  </tr>
  <tr>
    <td>Der ganze Verlauf mit internen Notizen</td>
    <td>Eingang, Antwortzeiten und Zufriedenheit</td>
  </tr>
  <tr>
    <td><img src="docs/bilder/board.webp" alt="Board mit Tickets in Spalten nach Status"></td>
    <td><img src="docs/bilder/hilfecenter.webp" alt="Öffentliches Hilfecenter mit Suche und Artikeln nach Kategorie"></td>
  </tr>
  <tr>
    <td>Das Board, sortiert nach Status, Person oder Priorität</td>
    <td>Das Hilfecenter für deine Kunden</td>
  </tr>
</table>

- **Schreiben:** Textbausteine mit Platzhaltern, Entwürfe, Anhänge, später senden und zehn Sekunden zum Zurückholen.
- **Ordnen:** Board, eigene Ansichten, eigene Felder, Filter, Tags, Prioritäten, zusammenführen, aufteilen, zurückstellen und Sammelaktionen.
- **Im Team:** Zuweisen, Teams, Zeiterfassung, interne Notizen mit Erwähnungen und ein Hinweis, wenn schon jemand antwortet.
- **Von selbst:** Regeln, Fristen nach Geschäftszeiten, automatische Antworten und eine Zufriedenheitsumfrage.
- **Selbst helfen lassen:** Ein öffentliches Hilfecenter mit Suche. Das Kontaktformular schlägt passende Artikel vor.
- **Auswerten:** Eingang, Antwortzeiten, Zufriedenheit, Auslastung und Arbeitszeit, als CSV zum Mitnehmen.
- **Anbinden:** Kontaktformular zum Einbetten, API und Webhooks, auch für Discord und Slack.
- **Absichern:** Zweiter Faktor, Rollen, Anmeldesperren, Protokoll und verschlüsselte Postfach-Passwörter.

Solva spricht Deutsch und Englisch. Jede Person wählt ihre Sprache selbst, für Mails und Seiten an Kunden legst du eine gemeinsame fest.

Postfächer bei Outlook.com und Microsoft 365 gehen nicht, weil Microsoft dort keine Anmeldung mit Passwort mehr zulässt. Eine Weiterleitung an ein anderes Postfach hilft.

## Installation

Du brauchst einen Linux-Server mit etwa 200 MB freiem Arbeitsspeicher, gern auch einen Raspberry Pi mit 64 Bit. Ein Befehl erledigt den Rest:

```sh
curl -fsSL https://raw.githubusercontent.com/MaximilianGT500/solva/main/install.sh | sudo bash
```

Das Skript prüft deinen Server, richtet Docker ein, falls es fehlt, und startet Solva. Nennst du ihm eine Domain, kümmert es sich auch um HTTPS, mit Caddy oder über das Nginx von Mailcow. Am Ende zeigt es dir die Adresse.

Leg dort gleich das erste Konto an. Es gehört dem Inhaber, und bis dahin kann es jeder anlegen, der die Adresse kennt. Danach führt dich Solva zum [Verbinden des Postfachs](docs/postfach.md).

### Mit Docker Compose

```sh
curl -fsSLO https://raw.githubusercontent.com/MaximilianGT500/solva/main/compose.yaml
docker compose up -d
```

### Nur ansehen

Mit erfundenen Daten, ohne Postfach und ohne echte Mails:

```sh
docker run --rm -p 3000:3000 ghcr.io/maximiliangt500/solva node server/index.ts --demo
```

Alle Wege, auch ohne Docker, stehen in der [Anleitung zur Installation](docs/installation.md).

## Die .env

Nach dem Installationsskript ist sie fertig ausgefüllt, und du änderst sie mit `sudo solva env`. Von Hand reichen für eine eigene Domain vier Zeilen:

```ini
DOMAIN=support.example.com
COMPOSE_PROFILES=caddy
PUBLIC_URL=https://support.example.com
TRUST_PROXY=true
```

Was jede Variable bewirkt, erklärt [Die .env erklärt](docs/env.md) mit fertigen Beispielen, auch für Mailcow auf demselben Server und für deinen eigenen Webserver.

## Anleitungen

| Anleitung                               | Darin steht                                                    |
| --------------------------------------- | -------------------------------------------------------------- |
| [Installation](docs/installation.md)    | Skript, Docker Compose, Quellcode, ohne Docker, erster Start   |
| [Die .env erklärt](docs/env.md)         | Fertige Beispiele, jede Variable, typische Fehler              |
| [Domain und HTTPS](docs/https.md)       | Caddy, neben Mailcow, eigener Webserver, SSH-Tunnel            |
| [Postfach verbinden](docs/postfach.md)  | Was dein Anbieter verlangt und was bei Fehlern hilft           |
| [Betrieb](docs/betrieb.md)              | Aktualisieren, sichern, umziehen, Passwort vergessen           |
| [Funktionen](docs/funktionen.md)        | Board, eigene Felder, Zeiterfassung, Hilfecenter und Sprachen  |
| [Suche und Tastatur](docs/bedienung.md) | Alle Suchkürzel und Tasten                                     |
| [API und Webhooks](docs/api.md)         | Tickets aus eigenen Programmen, Meldungen an Discord und Slack |
| [Entwicklung](docs/entwicklung.md)      | Mitprogrammieren, Tests, neue Version                          |

## Sicherheit und Daten

Tickets, Kunden und Anhänge liegen auf deinem Server, die Passwörter der Postfächer sind verschlüsselt. Mehr dazu, auch wie du eine Lücke vertraulich meldest, steht in der [SECURITY.md](SECURITY.md).

## Mitmachen

Fehler und Ideen sind in den [Issues](https://github.com/MaximilianGT500/solva/issues) willkommen, Pull Requests auch. Wie es geht, steht in der [CONTRIBUTING.md](CONTRIBUTING.md).

## Lizenz

[MIT](LICENSE), © 2026 [Lunoxia-Studios](https://lunoxia-studio.de)
