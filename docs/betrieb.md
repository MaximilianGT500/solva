# Betrieb

- [Der Befehl `solva`](#der-befehl-solva)
- [Aktualisieren](#aktualisieren)
- [Sichern und wiederherstellen](#sichern-und-wiederherstellen)
- [Auf einen anderen Server umziehen](#auf-einen-anderen-server-umziehen)
- [Passwort vergessen](#passwort-vergessen)
- [Was Solva speichert](#was-solva-speichert)
- [Protokoll](#protokoll)
- [Entfernen](#entfernen)

## Der Befehl `solva`

Das [Installationsskript](installation.md#mit-dem-installationsskript) richtet ihn ein. Alle Befehle brauchen `sudo`.

| Befehl                  | Was er tut                                                     |
| ----------------------- | -------------------------------------------------------------- |
| `solva status`          | Zustand, Version und Adresse zeigen, auch ob ein Update da ist |
| `solva logs`            | Protokoll mitlesen, beenden mit Strg+C                         |
| `solva start`           | Solva starten                                                  |
| `solva stop`            | Solva anhalten                                                 |
| `solva restart`         | Solva neu starten                                              |
| `solva env`             | Die [`.env`](env.md) öffnen, prüfen und übernehmen             |
| `solva update`          | Daten sichern und auf die neueste Version aktualisieren        |
| `solva backup [ordner]` | Daten sichern, Solva läuft dabei weiter                        |
| `solva restore <datei>` | Eine Sicherung einspielen                                      |
| `solva users`           | Alle Konten zeigen                                             |
| `solva password <mail>` | Ein vergessenes Passwort zurücksetzen                          |
| `solva uninstall`       | Solva entfernen, die Daten bleiben                             |

## Aktualisieren

```sh
sudo solva update
```

Der Befehl sichert zuerst deine Daten nach `/opt/solva/backups` und behält die letzten drei Sicherungen. Danach lädt er das neue Image und startet Solva neu. Deine `.env` bleibt, wie sie ist.

Mit Docker Compose allein sind es zwei Befehle:

```sh
docker compose pull
docker compose up -d
```

Baust du das Image aus dem Quellcode, holst du die neuen Dateien und startest `docker compose up -d --build`.

Die Datenbank passt sich beim Start an. Zurück auf eine ältere Version geht es danach nicht mehr, dafür spielst du eine Sicherung ein. Was sich geändert hat, steht im [Changelog](../CHANGELOG.md).

## Sichern und wiederherstellen

```sh
sudo solva backup
sudo solva restore /opt/solva/backups/solva-2026-12-23-120000.tar.gz
```

Die Sicherung enthält die Datenbank, alle Anhänge, den Schlüssel für die gespeicherten Zugangsdaten und deine `.env`. Wer sie hat, kommt an deine Zugangsdaten. Bewahr sie so sicher auf wie den Server selbst.

Ohne den Befehl `solva` geht es genauso:

```sh
docker compose exec -T solva solva backup > solva.tar.gz
```

```sh
docker compose stop solva
docker compose run --rm --no-deps -T solva solva restore < solva.tar.gz
docker compose start solva
```

Deine `.env` kopierst du dann selbst dazu. Hast du dort ein `APP_SECRET` eingetragen, brauchst du es beim Wiederherstellen.

Jede Nacht sichern, zum Beispiel mit `sudo crontab -e`:

```
15 4 * * * /usr/local/bin/solva backup /srv/backups/solva
```

Alte Sicherungen löscht Solva dabei nicht von selbst.

## Auf einen anderen Server umziehen

1. Sichere die Daten auf dem alten Server mit `sudo solva backup`, halte Solva dort mit `sudo solva stop` an und kopier die Datei auf den neuen.
2. Richte Solva dort mit dem [Installationsskript](installation.md#mit-dem-installationsskript) ein. Ein Konto legst du nicht an.
3. Spiel die Sicherung mit `sudo solva restore <datei>` ein und melde dich mit deinem bisherigen Konto an.

Hol nie von zwei Servern gleichzeitig dieselben Mails ab. Sonst bekommen deine Kunden automatische Antworten doppelt.

## Passwort vergessen

```sh
sudo solva password emily@example.com
```

Solva setzt ein neues Passwort und zeigt es an. Dabei beendet es alle Sitzungen dieses Kontos und schaltet seinen zweiten Faktor aus. Andere im Team bekommen einen neuen Link auch unter Einstellungen, Team. Ohne den Befehl `solva`:

```sh
docker compose exec solva solva password emily@example.com
```

## Was Solva speichert

Alles liegt im Ordner `data` neben der `compose.yaml`, mit dem Installationsskript also in `/opt/solva/data`. Solva schickt keine Nutzungsdaten an uns oder andere.

| Datei        | Inhalt                                      |
| ------------ | ------------------------------------------- |
| `solva.db`   | Tickets, Kunden und Einstellungen           |
| `files`      | Anhänge                                     |
| `secret.key` | Schlüssel für die Passwörter der Postfächer |

Tickets im Papierkorb löscht Solva nach 30 Tagen. Alte gelöste Tickets löscht es nur, wenn du das unter Einstellungen, Daten einschaltest.

## Protokoll

```sh
sudo solva logs
docker compose logs -f solva
```

Docker hält höchstens 30 MB vor. Was mit einem einzelnen Postfach los ist, steht unter Einstellungen, Postfächer.

## Entfernen

```sh
sudo solva uninstall
```

Das entfernt Container und Befehl. Hat Mailcow Solva mit ausgeliefert, nimmt es auch die Datei aus dessen Nginx heraus. Deine Daten und Einstellungen bleiben, bis du sie selbst löschst. Die Befehle dafür zeigt es am Ende an.
