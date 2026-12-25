# Changelog

Alle wichtigen Änderungen an Solva stehen in dieser Datei. Die Versionsnummern folgen [Semantic Versioning](https://semver.org/lang/de/).

## 1.3.0 (2026-12-25)

Deine Daten liegen jetzt in normalen Ordnern neben der `compose.yaml` statt in Docker-Volumes.

### Geändert

- **Ordner statt Volumes**: Datenbank, Anhänge und Schlüssel in `data`, die Zertifikate von Caddy in `caddy`. Mit dem Installationsskript findest du alles unter `/opt/solva`. Der Container setzt beim Start die Rechte: Lesen kann den Ordner `data` nur root und der Benutzer 1000

### Update

Mit dem Installationsskript genügt `sudo solva update`, deine Daten ziehen dabei um. Die alten Volumes bleiben liegen, bis du sie löschst.

Mit Docker Compose allein nimmst du sie über eine Sicherung mit:

```sh
docker compose exec -T solva solva backup >solva.tar.gz
docker compose down
curl -fsSLO https://raw.githubusercontent.com/MaximilianGT500/solva/main/compose.yaml
docker compose pull
docker compose run --rm --no-deps -T solva solva restore <solva.tar.gz
docker compose up -d
```

## 1.2.0 (2026-12-24)

Solva spricht jetzt auch Englisch. Dazu kommen ein Hilfecenter für deine Kunden, ein Board, Zeiterfassung und eigene Felder. Beim Aktualisieren bleiben alle Daten erhalten.

### Neu

- **Englisch**: Jede Person wählt ihre Sprache im Profil oder bei der Anmeldung. Für Mails, Kontaktformular und Umfrage legst du unter Allgemein eine Sprache für Kunden fest
- **Hilfecenter**: Artikel schreiben, nach Kategorie ordnen und unter `/hilfe` veröffentlichen. Kunden suchen selbst und bewerten, ob es geholfen hat
- Das Kontaktformular schlägt passende Artikel vor, und beim Antworten fügst du sie als Link ein
- **Board**: Tickets in Spalten nach Status, Person oder Priorität, mit der Maus oder über das Menü verschieben
- **Zeiterfassung**: Uhr starten oder Zeit eintragen, mit Summe am Ticket und je Person in den Berichten
- **Eigene Felder** für Text, Zahl, Auswahl, Datum oder Ja und Nein. Auf Wunsch fragt das Kontaktformular danach, die Suche findet die Angaben
- Eigene Felder, Zeiten und Artikel gibt es auch über die [API](docs/api.md)
- Die Suchkürzel gehen auch auf Englisch, zum Beispiel `from:mia`
- `DEFAULT_LANGUAGE` in der `.env`

### Verbessert

- Der CSV-Export enthält die erfasste Zeit und alle eigenen Felder

## 1.1.0 (2026-12-23)

Solva lässt sich jetzt mit einem Befehl installieren und kommt als fertiges Image aus der GitHub Container Registry. Dazu gibt es Anleitungen für alles, was du beim Einrichten und im Alltag brauchst.

### Neu

- **Installationsskript**: Es prüft den Server, richtet Docker ein, falls es fehlt, und startet Solva. Mit einer Domain kümmert es sich auch um HTTPS, über Caddy oder über das Nginx von Mailcow
- **Befehl `solva`** auf dem Server: Zustand ansehen, `.env` ändern, aktualisieren, sichern, wiederherstellen und ein vergessenes Passwort zurücksetzen
- **Fertiges Docker-Image** unter `ghcr.io/maximiliangt500/solva` für `amd64` und `arm64`, läuft ohne Root-Rechte
- **Kommandozeile im Container** mit `users`, `password`, `backup` und `restore`
- **Demo im Browser**: Alles mit erfundenen Daten ausprobieren, ohne etwas zu installieren
- **Vorlage für die `.env`**, die jede Zeile erklärt, dazu [eine Seite mit fertigen Beispielen](docs/env.md)
- Der Quellcode steht unter der MIT-Lizenz
- Die laufende Version steht unten links in den Einstellungen

### Verbessert

- Fehlen im Datenordner Schreibrechte, sagt Solva das beim Start
- Leere Werte in der `.env` zählen als nicht gesetzt, es gilt dann der Standard

## 1.0.1 (2026-12-23)

### Behoben

- Tastenfolgen mit `G`, zum Beispiel `G` `K` für Kunden
- Einblenden der Seitenleiste
- Eingabefelder auf dem Handy

## 1.0.0 (2026-12-23)

Die erste Version. Solva macht aus den Mails in deinem Postfach Tickets, die ein Team gemeinsam beantwortet.

### Neu

- Mehrere Postfächer über IMAP und SMTP verbinden, die Serverdaten vieler Anbieter erkennt Solva selbst
- Antworten mit Textbausteinen, Anhängen, Entwürfen und späterem Versand, zehn Sekunden lang zurückholbar
- Interne Notizen mit Erwähnungen, Teams, Rollen und Anzeige, wer gerade dasselbe Ticket bearbeitet
- Eigene Ansichten, Filter, Sammelaktionen, Zusammenführen, Aufteilen und Zurückstellen
- Regeln, Fristen nach Geschäftszeiten, Kontaktformular, Zufriedenheitsumfrage und Berichte
- Suche mit Kürzeln wie `status:offen prio:hoch` und Bedienung ganz ohne Maus
- API und Webhooks, mit fertigen Nachrichten für Discord und Slack
- Zweiter Faktor, Anmeldesperren und Protokoll
- Demo mit erfundenen Kunden, die kein Postfach braucht
