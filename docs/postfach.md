# Postfach verbinden

Solva braucht kein eigenes Mailsystem. Es nutzt ein Postfach, das du schon hast: Über IMAP holt es Mails ab, über SMTP verschickt es deine Antworten.

## So geht's

1. Öffne Einstellungen, Postfächer und wähle „Postfach verbinden“.
2. Gib die Adresse ein, an die deine Kunden schreiben. Solva sucht die passenden Server selbst.
3. Trag das Passwort ein. Solva prüft Empfang und Versand, bevor es etwas speichert.
4. Entscheide, ob vorhandene Mails übernommen werden: keine, oder die der letzten 7, 30 oder 90 Tage.

Du kannst mehrere Postfächer verbinden, zum Beispiel eins für Support und eins für Rechnungen. Eine Antwort geht immer aus dem Postfach raus, in dem die Mail ankam.

## Was dein Anbieter verlangt

Viele Anbieter lehnen dein normales Passwort in anderen Programmen ab. Du brauchst dann ein App-Passwort, das du in deinem Konto beim Anbieter erzeugst.

| Anbieter                                                                                                         | Was du brauchst                                                                           |
| ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| [Gmail, Google Workspace](https://support.google.com/accounts/answer/185833?hl=de)                               | App-Passwort, dafür muss die Bestätigung in zwei Schritten an sein                        |
| [iCloud](https://support.apple.com/de-de/102525)                                                                 | App-spezifisches Passwort aus deinem Apple Account                                        |
| [GMX](https://hilfe.gmx.net/pop-imap/einschalten.html), [WEB.DE](https://hilfe.web.de/pop-imap/einschalten.html) | IMAP in den Einstellungen erlauben, mit Zwei-Faktor-Anmeldung zusätzlich ein App-Passwort |
| [T-Online](https://www.telekom.de/hilfe/apps-dienste/e-mail/programme/passwort-verwalten)                        | Das eigene Passwort für E-Mail-Programme                                                  |
| Yahoo, AOL, Fastmail                                                                                             | App-Passwort                                                                              |
| mailbox.org                                                                                                      | Normales Passwort, mit Zwei-Faktor-Anmeldung ein App-Passwort                             |
| IONOS, STRATO, ALL-INKL, Hetzner, netcup, mittwald                                                               | Volle Adresse und das Passwort dieses Postfachs, nicht das vom Kundenkonto                |
| Eigener Mailserver                                                                                               | Volle Adresse und Passwort. Selbstsignierte Zertifikate kannst du erlauben                |
| Outlook.com, Hotmail, Microsoft 365                                                                              | Geht nicht                                                                                |

Microsoft lässt über IMAP keine Anmeldung mit Passwort mehr zu. Der Ausweg: Leg für den Support ein Postfach bei einem anderen Anbieter an und richte bei Microsoft eine Weiterleitung dorthin ein.

Findet Solva die Server nicht selbst, trägst du sie von Hand ein. Üblich sind diese Ports:

| Richtung       | Port | Verschlüsselung |
| -------------- | ---- | --------------- |
| Empfang (IMAP) | 993  | TLS             |
| Empfang (IMAP) | 143  | STARTTLS        |
| Versand (SMTP) | 465  | TLS             |
| Versand (SMTP) | 587  | STARTTLS        |

## Was mit deinen Mails passiert

- Solva liest das Postfach nur mit. Es löscht und verschiebt keine Mails.
- Gesendete Antworten legt es zusätzlich im Gesendet-Ordner ab. So siehst du sie auch in deinem Mailprogramm.
- Antwortest du von dort aus, erscheint die Antwort im Ticket.
- Standardmäßig wird nur der Posteingang überwacht. Einen anderen Ordner wählst du beim Postfach unter Verhalten.
- Dein Passwort liegt verschlüsselt auf deinem Server (AES-256-GCM).

Entfernst du ein Postfach wieder, löscht Solva die Verbindung und die Zugangsdaten. Tickets und Mails bleiben.

## Wenn es nicht klappt

| Meldung                              | Was hilft                                                                                                                                              |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| App-Passwort nötig                   | Beim Anbieter ein App-Passwort erzeugen und statt des normalen eintragen                                                                               |
| Zugriff ist abgeschaltet             | IMAP in den Einstellungen deines Postfachs beim Anbieter erlauben                                                                                      |
| Anmeldung abgelehnt                  | Benutzername und Passwort prüfen. Manche Anbieter wollen die volle Adresse, andere nur den Teil vor dem @                                              |
| Verschlüsselung passt nicht zum Port | Die Tabelle mit den Ports oben hilft                                                                                                                   |
| Zeitüberschreitung beim Verbinden    | Servername und Port prüfen. Auf gemieteten Servern ist der Mailversand anfangs oft gesperrt: Frag dort nach, ob Port 465 und 587 nach außen offen sind |
| Zertifikat ist selbst ausgestellt    | Nur bei deinem eigenen Server: selbstsignierte Zertifikate erlauben                                                                                    |

Jedes Postfach hat in den Einstellungen ein Protokoll mit den letzten 100 Ereignissen. Dort steht auch, was der Mailserver geantwortet hat.
