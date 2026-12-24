# Mitwirken an Solva

Danke, dass du Solva besser machen willst. Fehler, Ideen und Pull Requests sind willkommen. Für alle, die mitmachen, gilt der [Verhaltenskodex](CODE_OF_CONDUCT.md).

## Fehler melden

Schau zuerst in die [Issues](https://github.com/MaximilianGT500/solva/issues), ob es den Fehler schon gibt. Wenn nicht, eröffne ein neues mit der Vorlage „Fehler melden“. Am meisten helfen die Version, die Art der Installation und die passenden Zeilen aus dem Protokoll. Nimm vorher Passwörter und fremde E-Mail-Adressen heraus.

Sicherheitslücken meldest du bitte nicht öffentlich, sondern vertraulich wie in der [SECURITY.md](SECURITY.md) beschrieben.

## Ideen vorschlagen

Für neue Funktionen gibt es die Vorlage „Idee vorschlagen“. Beschreib dort vor allem, was du erreichen möchtest.

### Einen Mailanbieter ergänzen

Findet Solva die Server deines Anbieters nicht selbst, ergänze ihn in `server/mail/providers.ts`.

## Code beitragen

Wie du startest, steht unter [Entwicklung](docs/entwicklung.md). Vor einem Pull Request sollten diese Befehle ohne Fehler durchlaufen:

```sh
npm run format
npm run check
npm test
npm run build
```

## Regeln für den Code

- Keine Kommentare im Code. Namen von Funktionen und Variablen erklären, was passiert.
- Formatiert wird mit Prettier, die Einstellungen stehen in `.prettierrc`.
- Abhängigkeiten immer in der neuesten stabilen Version.
- Beispielnamen in Code, Tests und Beispieldaten sind Emi, Emily, Mia und Lea, Beispieladressen nutzen `example.com` oder `.example`.
- Texte sprechen mit „du“, ohne Ausrufezeichen und ohne Übertreibungen. Kunden werden gesiezt.
- Kommt eine Umgebungsvariable dazu, gehört sie in die `.env.example` und nach [`docs/env.md`](docs/env.md).

## Lizenz

Mit deinem Beitrag bestätigst du, dass du ihn selbst erstellt hast und er unter der [MIT-Lizenz](LICENSE) des Projekts stehen darf.
