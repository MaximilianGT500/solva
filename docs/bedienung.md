# Suche und Tastatur

## Suche

Tippe einfach los: Solva durchsucht Betreff, Nachrichten, Kunden und Nummern. Genauer wird es mit Kürzeln, die du beliebig kombinierst.

| Eingabe                 | Findet                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| `#1042`                 | Das Ticket mit dieser Nummer                                                                |
| `status:offen`          | Tickets mit diesem Status: `neu`, `offen`, `wartend`, `angehalten`, `gelöst`, `geschlossen` |
| `prio:hoch`             | Tickets mit dieser Priorität: `dringend`, `hoch`, `normal`, `niedrig`                       |
| `zugewiesen:ich`        | Deine Tickets, auch mit `niemand` oder einem Namen                                          |
| `von:mia`               | Tickets eines Kunden, nach Name oder Adresse                                                |
| `tag:"Rückruf erbeten"` | Tickets mit diesem Tag. Anführungszeichen brauchst du nur bei Leerzeichen                   |
| `postfach:support`      | Tickets aus diesem Postfach                                                                 |
| `hat:anhang`            | Tickets mit Dateien                                                                         |

Die Kürzel gehen auch auf Englisch: `priority:`, `assigned:me`, `assigned:nobody`, `from:`, `mailbox:` und `has:attachment`. [Eigene Felder](funktionen.md#eigene-felder) findet die Suche ohne Kürzel.

Zum Beispiel findet `status:offen prio:hoch zugewiesen:niemand` alles, was wichtig ist und noch bei niemandem liegt. Eine Suche, die du oft brauchst, speicherst du als Ansicht. Sie steht dann in der Seitenleiste.

## Tastatur

Alles Wichtige geht ohne Maus. In der App zeigt `?` diese Übersicht. Auf dem Mac nimmst du `Cmd` statt `Strg`.

### Überall

| Taste    | Wirkung                          |
| -------- | -------------------------------- |
| `Strg K` | Suche und Befehle                |
| `/`      | In Tickets suchen                |
| `C`      | Neues Ticket                     |
| `B`      | Benachrichtigungen               |
| `[`      | Seitenleiste ein- und ausblenden |
| `?`      | Alle Kürzel zeigen               |

### Gehe zu

Erst `G` drücken, dann den zweiten Buchstaben.

| Tasten  | Ziel             |
| ------- | ---------------- |
| `G` `M` | Meine Tickets    |
| `G` `U` | Nicht zugewiesen |
| `G` `O` | Offen            |
| `G` `W` | Wartend          |
| `G` `K` | Kunden           |
| `G` `B` | Berichte         |
| `G` `E` | Einstellungen    |

### In der Ticketliste

| Taste       | Wirkung                        |
| ----------- | ------------------------------ |
| `J` und `K` | Nächstes und vorheriges Ticket |
| `Enter`     | Ticket öffnen                  |
| `X`         | Auswählen                      |
| `Strg A`    | Alle auswählen                 |
| `Esc`       | Auswahl aufheben               |

### Im Ticket

| Taste                 | Wirkung                                            |
| --------------------- | -------------------------------------------------- |
| `R`                   | Antworten                                          |
| `N`                   | Interne Notiz                                      |
| `F`                   | Weiterleiten                                       |
| `M`                   | Textbaustein einfügen, beim Schreiben auch mit `/` |
| `Strg Enter`          | Senden                                             |
| `Strg Umschalt Enter` | Senden und lösen                                   |
| `Esc`                 | Zurück zur Liste                                   |

### Ticket bearbeiten

Gilt für das geöffnete Ticket und für alle ausgewählten in der Liste.

| Taste | Wirkung                 |
| ----- | ----------------------- |
| `E`   | Lösen                   |
| `I`   | Mir zuweisen            |
| `A`   | Zuweisen an             |
| `S`   | Status                  |
| `P`   | Priorität               |
| `T`   | Tags                    |
| `Z`   | Zurückstellen           |
| `U`   | Als ungelesen markieren |
| `!`   | Spam                    |
| `#`   | In den Papierkorb       |
