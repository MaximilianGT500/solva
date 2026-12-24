# API und Webhooks

Mit der API legen eigene Programme Tickets an, lesen und ändern sie. Webhooks gehen den umgekehrten Weg: Solva meldet sich bei dir, sobald etwas passiert.

## Schlüssel anlegen

Unter Einstellungen, API-Schlüssel legst du für jedes Programm einen eigenen an. Er darf alles, was die Person darf, die ihn erstellt hat, und wird nur einmal angezeigt. Schick ihn bei jedem Aufruf mit:

```bash
curl "https://support.example.com/api/tickets?view=open" \
  -H "Authorization: Bearer sk_dein_schluessel"
```

Alle Antworten kommen als JSON, Zeitpunkte als Millisekunden seit 1970.

## Tickets lesen

```bash
curl "https://support.example.com/api/tickets?status=new,open&assignee=none&limit=20" \
  -H "Authorization: Bearer sk_dein_schluessel"
```

Die Antwort enthält `items`, `total` und `nextOffset`. Gibt es weitere Tickets, steht in `nextOffset` der Wert für den nächsten Aufruf, sonst `null`.

Mehrere Werte trennst du mit einem Komma. Verschiedene Filter gelten zusammen.

| Filter                                      | Werte                                                                                        |
| ------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `view`                                      | `mine`, `unassigned`, `open`, `pending`, `hold`, `snoozed`, `solved`, `all`, `spam`, `trash` |
| `status`                                    | `new`, `open`, `pending`, `hold`, `solved`, `closed`                                         |
| `priority`                                  | `urgent`, `high`, `normal`, `low`                                                            |
| `type`                                      | `question`, `incident`, `problem`, `task`                                                    |
| `channel`                                   | `email`, `form`, `api`, `agent`                                                              |
| `assignee`                                  | Nummer einer Person, `me` oder `none`                                                        |
| `team`                                      | Nummer eines Teams oder `none`                                                               |
| `tag`, `mailbox`, `contact`, `organization` | Nummer                                                                                       |
| `sla`                                       | `breached` für verpasste Fristen, `soon` für bald ablaufende                                 |
| `unread`                                    | `1`                                                                                          |
| `q`                                         | Suchtext, auch mit [Kürzeln](bedienung.md#suche)                                             |
| `sort`                                      | `recent`, `oldest`, `created`, `priority`, `sla`                                             |
| `limit`, `offset`                           | Höchstens 100 pro Aufruf, sonst 50                                                           |

Ein einzelnes Ticket mit allen Nachrichten:

```bash
curl https://support.example.com/api/tickets/1042 \
  -H "Authorization: Bearer sk_dein_schluessel"
```

Die Nummern von Personen, Teams, Tags und Postfächern stehen in der Antwort von `GET /api/bootstrap`.

## Ticket anlegen

```bash
curl https://support.example.com/api/tickets \
  -H "Authorization: Bearer sk_dein_schluessel" \
  -H "Content-Type: application/json" \
  -d '{
    "mailboxId": 1,
    "to": { "name": "Mia", "email": "mia@example.com" },
    "subject": "Ihre Bestellung ist unterwegs",
    "html": "<p>Hallo Mia, das Paket ist heute rausgegangen.</p>"
  }'
```

Die Nachricht geht als Mail raus, und du bekommst `id` und `messageId` zurück. Mit `"send": false` entsteht nur ein Ticket mit interner Notiz, und niemand bekommt eine Mail.

| Feld                         | Bedeutung                                                                                      |
| ---------------------------- | ---------------------------------------------------------------------------------------------- |
| `to`, `subject`, `html`      | Empfänger, Betreff und Nachricht, alle drei sind Pflicht                                       |
| `mailboxId`                  | Postfach, aus dem die Mail rausgeht. Fehlt es, nimmt Solva das erste verbundene                |
| `cc`, `bcc`                  | Listen mit `name` und `email`                                                                  |
| `attachments`                | Liste mit `id` hochgeladener Dateien                                                           |
| `status`, `priority`, `type` | Wie bei den Filtern                                                                            |
| `assigneeId`                 | Nummer der zuständigen Person. Fehlt sie, bist du es selbst, mit `null` bleibt das Ticket frei |
| `teamId`, `tags`             | Nummer des Teams, Liste mit Nummern der Tags                                                   |
| `send`                       | `false` legt nur das Ticket an                                                                 |
| `fields`                     | Eigene Felder, siehe [unten](#eigene-felder)                                                   |
| `sendAt`                     | Zeitpunkt für späteres Senden                                                                  |

## Antworten und Notizen

```bash
curl https://support.example.com/api/tickets/1042/reply \
  -H "Authorization: Bearer sk_dein_schluessel" \
  -H "Content-Type: application/json" \
  -d '{
    "to": [{ "name": "Mia", "email": "mia@example.com" }],
    "html": "<p>Hallo Mia, das ist erledigt.</p>",
    "status": "solved"
  }'
```

Eine interne Notiz geht an `POST /api/tickets/1042/note` und braucht nur `html`. Mit `mentions` benachrichtigst du Personen nach ihrer Nummer.

## Tickets ändern

Ein Aufruf ändert beliebig viele Tickets:

```bash
curl -X PATCH https://support.example.com/api/tickets \
  -H "Authorization: Bearer sk_dein_schluessel" \
  -H "Content-Type: application/json" \
  -d '{ "ids": [1042, 1043], "patch": { "priority": "high", "assignee": "me" } }'
```

In `patch` stehen nur die Felder, die sich ändern: `status`, `priority`, `type`, `assignee`, `team`, `tags`, `addTags`, `removeTags`, `subject`, `contactId`, `cc`, `snoozedUntil`, `spam`, `trashed` und `fields`.

## Eigene Felder

`GET /api/fields` liefert alle Felder mit Nummer, Art und Auswahl. Werte sind immer Text und stehen unter der Nummer des Felds, `null` leert es:

```json
{ "ids": [1042], "patch": { "fields": { "1": "V-20417", "2": "Webhosting", "3": null } } }
```

Ein Datum schreibst du als `2026-12-24`, eine Zahl als `12.5` und ein angekreuztes Feld als `1`.

## Zeiten

| Aufruf                            | Wirkung                                             |
| --------------------------------- | --------------------------------------------------- |
| `POST /api/tickets/1042/time`     | Eintragen: `{ "minutes": 25, "note": "Telefonat" }` |
| `DELETE /api/tickets/1042/time/7` | Löschen, nur eigene Zeiten oder als Administrator   |

Die Zeiten eines Tickets stehen in seiner Antwort unter `time`.

## Artikel im Hilfecenter

| Aufruf                   | Wirkung                                                                |
| ------------------------ | ---------------------------------------------------------------------- |
| `GET /api/articles`      | Alle Artikel, auch Entwürfe                                            |
| `GET /api/articles/3`    | Ein Artikel mit Text                                                   |
| `POST /api/articles`     | Anlegen: `title`, `category`, `html`, `published`. Pflicht ist `title` |
| `PATCH /api/articles/3`  | Ändern                                                                 |
| `DELETE /api/articles/3` | Löschen                                                                |

## Dateien hochladen

```bash
curl https://support.example.com/api/attachments \
  -H "Authorization: Bearer sk_dein_schluessel" \
  -F file=@rechnung.pdf
```

Zurück kommt eine Liste mit einer `id` je Datei. Die gibst du beim Anlegen oder Antworten in `attachments` mit. Wie groß eine Datei sein darf, legt [`MAX_UPLOAD_MB`](env.md#betrieb) fest.

## Kunden

| Aufruf                      | Wirkung                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| `GET /api/contacts?q=mia`   | Kunden suchen                                                                              |
| `GET /api/contacts/12`      | Einen Kunden lesen                                                                         |
| `POST /api/contacts`        | Anlegen, Pflicht ist `email`                                                               |
| `PATCH /api/contacts/12`    | Ändern: `name`, `email`, `phone`, `title`, `notes`, `organizationId`, `blocked`, `aliases` |
| `POST /api/contacts/import` | Bis zu 10.000 auf einmal: `{ "rows": [{ "email": "mia@example.com", "name": "Mia" }] }`    |

## Fehler

Geht etwas schief, steht der Grund in `error`, auf Englisch mit dem Kopf `Accept-Language: en`, auf Deutsch mit `de`. Ohne den Kopf gilt die Sprache für Kunden. Bei falschen Eingaben zeigt `fields`, welches Feld gemeint ist.

```json
{ "error": "Gib eine gültige E-Mail-Adresse ein.", "fields": { "to.email": "Gib eine gültige E-Mail-Adresse ein." } }
```

| Code | Bedeutung                             |
| ---- | ------------------------------------- |
| 401  | Der Schlüssel fehlt oder ist ungültig |
| 403  | Dafür fehlen die Rechte               |
| 404  | Gibt es nicht                         |
| 413  | Datei oder Anfrage ist zu groß        |
| 422  | Eine Angabe passt nicht               |

## Webhooks

Unter Einstellungen, Webhooks trägst du eine Adresse ein und wählst die Ereignisse. Eine Adresse von Discord oder Slack erkennt Solva und schickt dorthin fertige Nachrichten für den Kanal. Alles andere bekommt JSON.

| Ereignis           | Wann               |
| ------------------ | ------------------ |
| `ticket.created`   | Neues Ticket       |
| `message.received` | Antwort vom Kunden |
| `message.sent`     | Antwort vom Team   |
| `ticket.assigned`  | Ticket zugewiesen  |
| `ticket.solved`    | Ticket gelöst      |
| `sla.breached`     | Frist verpasst     |
| `survey.answered`  | Bewertung erhalten |

So sieht eine Meldung aus:

```json
{
  "event": "ticket.created",
  "at": "2026-12-23T08:14:09.000Z",
  "ticket": {
    "id": 1042,
    "url": "https://support.example.com/tickets/1042",
    "subject": "Rechnung für Dezember fehlt",
    "status": "new",
    "priority": "normal",
    "type": null,
    "channel": "email",
    "contact": { "name": "Mia Krüger", "email": "mia@example.com" },
    "assignee": null,
    "team": null,
    "mailbox": { "name": "Support", "email": "support@example.com" },
    "tags": ["Rechnung"],
    "createdAt": "2026-12-23T08:14:09.000Z"
  },
  "data": {}
}
```

Dein Programm hat 10 Sekunden Zeit und antwortet mit einem Code zwischen 200 und 299. Bei Fehlern versucht Solva es noch zweimal.

### Echtheit prüfen

Jeder Webhook hat ein Geheimnis. Daraus berechnet Solva eine Signatur über den Inhalt und schickt sie im Kopf `x-solva-signature` mit. So prüfst du sie in Node.js:

```js
import { createHmac, timingSafeEqual } from 'node:crypto'

export function isGenuine(body, signature, secret) {
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(body).digest('hex')}`)
  const received = Buffer.from(signature ?? '')
  return expected.length === received.length && timingSafeEqual(expected, received)
}
```

`body` ist der Text der Anfrage, genau wie er ankommt, also vor dem Umwandeln aus JSON.
