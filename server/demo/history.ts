import type { Priority, TicketType } from '../../shared/domain.ts'

export interface Template {
  subject: string
  box: 0 | 1 | 2
  tag: string
  type: TicketType
  priority?: Priority
  ask: string
  answer: string
  thanks?: string
}

export const templates: Template[] = [
  {
    subject: 'Webseite sehr langsam',
    box: 0,
    tag: 'Technik',
    type: 'problem',
    ask: 'Hallo,\n\nunsere Seite braucht seit gestern fast zehn Sekunden zum Laden. Könnt ihr bitte nachsehen?',
    answer:
      'Der Zwischenspeicher war abgeschaltet, wahrscheinlich seit dem letzten Update. Ich habe ihn wieder eingeschaltet, die Seite lädt jetzt in unter einer Sekunde.',
    thanks: 'Wahnsinn, danke!',
  },
  {
    subject: 'Neues Postfach anlegen',
    box: 0,
    tag: 'E-Mail',
    type: 'question',
    ask: 'Hallo,\n\nwo lege ich ein weiteres Postfach für eine neue Kollegin an?',
    answer: 'Das geht im Kundenkonto unter „E-Mail“, dann „Postfach hinzufügen“. In deinem Tarif sind noch acht frei.',
    thanks: 'Gefunden, vielen Dank.',
  },
  {
    subject: 'Weiterleitung funktioniert nicht',
    box: 0,
    tag: 'E-Mail',
    type: 'problem',
    ask: 'Guten Tag,\n\nMails an info@ kommen nicht bei der hinterlegten Adresse an.',
    answer: 'In der Zieladresse steckte ein Tippfehler. Ich habe ihn korrigiert und eine Testmail geschickt, sie ist angekommen.',
  },
  {
    subject: 'Domain verlängern',
    box: 0,
    tag: 'Domain',
    type: 'question',
    ask: 'Hallo,\n\nmuss ich meine Domain selbst verlängern oder läuft das von allein?',
    answer: 'Sie verlängert sich von allein um ein Jahr. Du bekommst vorher eine Mail und kannst bis dahin kündigen.',
    thanks: 'Super, dann bin ich beruhigt.',
  },
  {
    subject: 'Subdomain einrichten',
    box: 0,
    tag: 'Domain',
    type: 'question',
    ask: 'Hallo zusammen,\n\nich brauche eine Subdomain für unseren neuen Blog. Wie geht das?',
    answer: 'Ich habe sie gleich für dich angelegt. In etwa 15 Minuten ist sie überall erreichbar, das Zertifikat kommt automatisch dazu.',
    thanks: 'Klasse, das ging schnell!',
  },
  {
    subject: 'Rechnung als PDF',
    box: 1,
    tag: 'Rechnung',
    type: 'question',
    ask: 'Guten Tag,\n\nkönnen Sie mir die letzte Rechnung bitte noch einmal als PDF schicken?',
    answer: 'Alle Rechnungen liegen im Kundenkonto unter „Abrechnung“ zum Herunterladen bereit, auch die letzte.',
  },
  {
    subject: 'Zahlungsart ändern',
    box: 1,
    tag: 'Rechnung',
    type: 'question',
    ask: 'Hallo,\n\nich möchte künftig per Lastschrift zahlen statt per Überweisung.',
    answer: 'Ist umgestellt. Die nächste Rechnung wird automatisch eingezogen, du bekommst fünf Tage vorher Bescheid.',
    thanks: 'Danke!',
  },
  {
    subject: 'Mahnung erhalten, obwohl bezahlt',
    box: 1,
    tag: 'Rechnung',
    type: 'problem',
    priority: 'high',
    ask: 'Hallo,\n\nich habe eine Mahnung bekommen, die Rechnung ist aber seit zwei Wochen bezahlt.',
    answer:
      'Deine Zahlung kam ohne Rechnungsnummer an und wurde deshalb nicht zugeordnet. Das ist jetzt erledigt, die Mahnung ist gegenstandslos.',
  },
  {
    subject: 'Tarif wechseln',
    box: 2,
    tag: 'Vertrieb',
    type: 'question',
    ask: 'Hallo,\n\nwelcher Tarif passt zu einem kleinen Shop mit etwa 200 Artikeln?',
    answer: 'Für 200 Artikel reicht „Hafen M“ gut aus. Der Wechsel geht jederzeit und ohne Ausfall, ich kann ihn direkt für dich anstoßen.',
    thanks: 'Ja bitte, gern wechseln.',
  },
  {
    subject: 'Fehler 500 nach Plugin-Update',
    box: 0,
    tag: 'Technik',
    type: 'incident',
    priority: 'high',
    ask: 'Hallo,\n\nnach einem Plugin-Update zeigt unsere Seite nur noch einen Fehler 500.',
    answer:
      'Das Plugin braucht eine neuere PHP-Version. Ich habe die Seite auf PHP 8.4 gestellt, sie läuft wieder. Bitte schau einmal drüber.',
    thanks: 'Läuft alles, vielen Dank für die schnelle Rettung!',
  },
  {
    subject: 'Passwort vergessen',
    box: 0,
    tag: 'Konto',
    type: 'question',
    ask: 'Hallo,\n\nich komme nicht mehr ins Kundenkonto, das Passwort ist weg.',
    answer: 'Auf der Anmeldeseite findest du „Passwort vergessen“. Der Link kommt an deine hinterlegte Adresse und gilt eine Stunde.',
  },
  {
    subject: 'Zugriff für Agentur freigeben',
    box: 0,
    tag: 'Konto',
    type: 'task',
    ask: 'Guten Tag,\n\nunsere Agentur soll Zugriff auf die Webseite bekommen, aber nicht auf die Rechnungen.',
    answer: 'Dafür gibt es Gastzugänge. Ich habe einen mit der Rolle „Technik“ angelegt, die Einladung liegt im Postfach der Agentur.',
    thanks: 'Genau so wollten wir es, danke.',
  },
  {
    subject: 'Sicherung zurückspielen',
    box: 0,
    tag: 'Technik',
    type: 'task',
    ask: 'Hallo,\n\nkönnt ihr die Datenbank auf den Stand von gestern Abend zurücksetzen?',
    answer: 'Ist erledigt, die Datenbank steht auf dem Stand von gestern, 23 Uhr. Die Dateien habe ich nicht angefasst.',
    thanks: 'Ihr seid die Besten.',
  },
  {
    subject: 'Zertifikat für neue Domain',
    box: 0,
    tag: 'Domain',
    type: 'question',
    ask: 'Hallo,\n\nbekommt unsere neue Domain auch ein Zertifikat oder kostet das extra?',
    answer: 'Das ist bei jeder Domain dabei und kostet nichts extra. Es wird automatisch eingerichtet, sobald die Domain auf uns zeigt.',
  },
  {
    subject: 'Kontaktformular verschickt nichts',
    box: 0,
    tag: 'E-Mail',
    type: 'problem',
    ask: 'Hallo,\n\nüber unser Kontaktformular kommen seit Montag keine Anfragen mehr an.',
    answer:
      'Das Formular hat ohne Anmeldung verschickt, das blockieren wir seit Montag zum Schutz vor Spam. Mit dem Versand über dein Postfach klappt es wieder, ich habe es eingetragen und getestet.',
    thanks: 'Danke, kommt wieder alles an.',
  },
  {
    subject: 'Kündigung einer Domain',
    box: 0,
    tag: 'Kündigung',
    type: 'task',
    ask: 'Guten Tag,\n\nbitte kündigen Sie die Domain unseres alten Projekts zum Ende der Laufzeit.',
    answer:
      'Die Domain ist zum Laufzeitende gekündigt, die Bestätigung finden Sie im Anhang Ihrer letzten Mail von uns. Bis dahin bleibt sie erreichbar.',
  },
  {
    subject: 'Angebot für Vereinsseite',
    box: 2,
    tag: 'Vertrieb',
    type: 'question',
    ask: 'Hallo,\n\nwir sind ein gemeinnütziger Verein. Gibt es dafür Sonderpreise?',
    answer:
      'Ja, gemeinnützige Vereine zahlen bei uns die Hälfte. Wir brauchen nur den Freistellungsbescheid, dann stelle ich den Tarif um.',
    thanks: 'Großartig, der Bescheid ist unterwegs.',
  },
  {
    subject: 'Mailprogramm fragt ständig nach dem Passwort',
    box: 0,
    tag: 'E-Mail',
    type: 'problem',
    ask: 'Hallo,\n\nmein Mailprogramm fragt alle paar Minuten nach dem Passwort. Es stimmt aber.',
    answer: 'Im Programm war als Benutzername nur „info“ eingetragen. Trag dort bitte die ganze Mailadresse ein, dann ist Ruhe.',
    thanks: 'Das war es. Danke!',
  },
]

export const comments: Record<'good' | 'bad', string[]> = {
  good: [
    'Schnell, freundlich und verständlich erklärt.',
    'Endlich ein Support, der wirklich zuhört.',
    'Problem in zehn Minuten gelöst, danke!',
    'Sehr nette Hilfe, gern wieder.',
    'Auch für Laien gut erklärt.',
  ],
  bad: [
    'Die Lösung hat gepasst, ich musste aber lange warten.',
    'Ich musste zweimal nachfragen.',
    'Leider erst nach zwei Tagen eine Antwort.',
  ],
}
