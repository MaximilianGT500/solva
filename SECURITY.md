# Sicherheit

In Solva liegen die Mails deiner Kunden und die Zugangsdaten deiner Postfächer. Findest du eine Lücke, hilft eine vertrauliche Meldung allen, die Solva betreiben.

## Eine Lücke melden

Melde Sicherheitslücken bitte nicht öffentlich als Issue, sondern vertraulich:

- über **Security › Report a vulnerability** in diesem Repository oder
- über das [Kontaktformular](https://m-s.gg).

Hilfreich sind:

- die Version von Solva, sie steht in `sudo solva status`
- welche Rolle für den Angriff nötig ist: keine, Agent oder Administrator
- die Schritte zum Nachstellen und was jemand damit erreicht

Schick keine echten Passwörter oder Mails anderer Personen mit und teste nur auf deiner eigenen Installation.

## Unterstützte Versionen

Sicherheitsupdates gibt es für die neueste Version. Wie du aktualisierst, steht unter [Betrieb](docs/betrieb.md#aktualisieren).

## So ist Solva gesichert

- Passwörter der Postfächer sind mit AES-256-GCM verschlüsselt. Die Oberfläche zeigt sie nach dem Speichern nicht mehr an.
- Passwörter für die Anmeldung liegen als scrypt-Hash in der Datenbank. Nach mehreren falschen Versuchen sperrt Solva die Anmeldung für eine Weile.
- Es gibt drei Rollen: Inhaber, Administrator und Agent. Wichtige Änderungen stehen im Protokoll.
- Bilder von fremden Servern lädt Solva in Mails erst, wenn du zustimmst.
- Der Container läuft ohne Root-Rechte, mit schreibgeschütztem Dateisystem und ohne zusätzliche Rechte.
- Mit Docker lauscht Solva ohne weitere Einstellung nur auf `127.0.0.1`.

## Sicher betreiben

- Mach Solva im Internet nur über [HTTPS](docs/https.md) erreichbar.
- Leg das erste Konto gleich nach dem Start an.
- Schalte unter Einstellungen, Sicherheit den zweiten Faktor ein.
- Bewahr [Sicherungen](docs/betrieb.md#sichern-und-wiederherstellen) gut auf. Darin steckt der Schlüssel zu deinen Postfächern.

## Bewusste Grenzen

- Der Schlüssel für die gespeicherten Zugangsdaten liegt auf demselben Server wie die Datenbank. Das schützt eine kopierte Datenbank, aber nicht vor jemandem, der den ganzen Server übernimmt.
- Tickets und Anhänge liegen unverschlüsselt auf dem Server. Verschlüssle die Festplatte, wenn du das brauchst.
