import type { Channel, Priority, Status, TicketType } from '../../shared/domain.ts'
import type { DemoFile } from './files.ts'

export type Colleague = 'Emily' | 'Mia' | 'Lea' | 'Emi'

export interface Line {
  by: 'kunde' | Colleague
  ago: number
  text: string
  note?: boolean
  files?: DemoFile[]
  state?: 'failed' | 'bounced' | 'scheduled'
  error?: string
}

export interface Story {
  key?: string
  who: string
  subject: string
  box: 0 | 1 | 2
  status: Status
  priority?: Priority
  type?: TicketType
  channel?: Channel
  assignee?: Colleague
  team?: 'Technik' | 'Kundenservice'
  tags?: string[]
  cc?: string[]
  unread?: boolean
  snooze?: number
  spam?: boolean
  trash?: boolean
  followUpOf?: string
  mergedInto?: string
  score?: 'good' | 'bad'
  comment?: string
  draft?: string
  letter?: boolean
  lines: Line[]
}

export const stories: Story[] = [
  {
    who: 'Winkler',
    subject: 'Shop liefert 502 seit dem Update heute Nacht',
    box: 0,
    status: 'open',
    priority: 'urgent',
    type: 'incident',
    assignee: 'Mia',
    team: 'Technik',
    tags: ['Technik', 'Dringend'],
    unread: true,
    lines: [
      {
        by: 'kunde',
        ago: 3.4,
        text: 'Hallo zusammen,\n\nseit dem Update heute Nacht zeigt der Shop eines unserer größten Kunden nur noch „502 Bad Gateway“. Betroffen ist shop.pixelhof.example, die anderen Seiten auf dem Server laufen.\n\nIch habe euch den Auszug aus dem Fehlerprotokoll und einen Screenshot angehängt. Könnt ihr bitte schnell draufschauen? Heute läuft die letzte Bestellrunde vor Weihnachten.\n\nViele Grüße\nLea Winkler\nStudio Pixelhof',
        files: ['error', 'log'],
      },
      {
        by: 'Mia',
        ago: 3.1,
        text: 'Hallo Lea,\n\ndanke für das Protokoll, das hilft sofort weiter: Nach dem Update sucht der Webserver noch den alten PHP-Dienst. Ich stelle die Verbindung gerade um und melde mich, sobald der Shop wieder antwortet.\n\nViele Grüße\nMia',
      },
      {
        by: 'Mia',
        ago: 2.9,
        note: true,
        text: '@Lea Brandt kannst du bitte prüfen, ob noch andere Agenturserver auf dem alten Socket hängen? Ich habe auf web-14 nur diesen einen Eintrag gefunden.',
      },
      {
        by: 'Lea',
        ago: 2.5,
        note: true,
        text: 'Geprüft: web-11 und web-17 hatten dasselbe Problem, sind umgestellt. Sonst nichts gefunden.',
      },
      {
        by: 'Mia',
        ago: 2.4,
        text: 'Hallo Lea,\n\nder Shop ist wieder erreichbar. Ursache war ein Eintrag, der noch auf PHP 8.4 zeigte. Magst du einmal eine Testbestellung machen?\n\nViele Grüße\nMia',
      },
      {
        by: 'kunde',
        ago: 0.6,
        text: 'Hallo Mia,\n\ndie Startseite geht wieder, vielen Dank! Die Kasse bricht aber beim letzten Schritt ab, da steht kurz „Zeitüberschreitung“. Beim zweiten Versuch klappt es manchmal.\n\nLea',
      },
    ],
  },
  {
    who: 'Krüger',
    subject: 'Rechnung für Dezember fehlt',
    box: 1,
    status: 'new',
    type: 'question',
    tags: ['Rechnung'],
    unread: true,
    lines: [
      {
        by: 'kunde',
        ago: 0.3,
        text: 'Guten Tag,\n\nim Kundenkonto finde ich alle Rechnungen bis November, die für Dezember fehlt noch. Unsere Buchhaltung möchte das Jahr gern abschließen. Können Sie mir die Rechnung bitte schicken?\n\nMit freundlichen Grüßen\nMia Krüger',
      },
    ],
  },
  {
    who: 'Lindner',
    subject: 'Browser warnt vor unserer Seite, Zertifikat abgelaufen?',
    box: 0,
    status: 'new',
    priority: 'high',
    unread: true,
    lines: [
      {
        by: 'kunde',
        ago: 0.9,
        text: 'Hallo Polarhafen-Team,\n\nseit heute Morgen bekommen unsere Kunden eine Warnung, wenn sie moosgruen.example öffnen: „Diese Verbindung ist nicht sicher“. Ich dachte, das Zertifikat verlängert sich von allein?\n\nWir haben am Samstag Weihnachtsbaumverkauf und die Seite ist gerade wichtig.\n\nLiebe Grüße\nLea Lindner',
      },
    ],
  },
  {
    who: 'Schubert',
    subject: 'Nach der Anmeldung bei WordPress nur eine weiße Seite',
    box: 0,
    status: 'new',
    tags: ['Technik'],
    unread: true,
    lines: [
      {
        by: 'kunde',
        ago: 1.7,
        text: 'Hallo,\n\nwenn ich mich bei WordPress anmelde, kommt nur eine weiße Seite. Die Webseite selbst läuft. Ich habe gestern Abend ein neues Plugin für Termine installiert, seitdem ist es so.\n\nWie werde ich das Plugin wieder los, wenn ich nicht mehr ins Backend komme?\n\nDanke und Grüße\nMia Schubert',
      },
    ],
  },
  {
    who: 'Weiß',
    subject: 'Dritte Störung in zwei Wochen',
    box: 0,
    status: 'open',
    priority: 'urgent',
    type: 'problem',
    assignee: 'Emily',
    team: 'Kundenservice',
    tags: ['Dringend', 'Beschwerde'],
    unread: true,
    lines: [
      {
        by: 'kunde',
        ago: 27,
        text: 'Sehr geehrte Damen und Herren,\n\nheute war unsere Kanzleiseite zum dritten Mal in zwei Wochen nicht erreichbar, diesmal von 9:10 bis 9:45 Uhr. Mandanten rufen an, weil das Kontaktformular nicht geht. Das ist für uns nicht länger hinnehmbar.\n\nIch erwarte eine Erklärung der Ursache und eine verbindliche Aussage, wie Sie weitere Ausfälle verhindern. Außerdem bitte ich um eine Gutschrift für den laufenden Monat.\n\nMia Weiß\nKanzlei Dreiklang',
      },
      {
        by: 'Emily',
        ago: 25.5,
        text: 'Guten Tag Frau Weiß,\n\nSie haben recht, drei Ausfälle in zwei Wochen sind zu viel. Ich kümmere mich persönlich darum. Unsere Technik wertet gerade die Protokolle aller drei Störungen aus, morgen bis 12 Uhr bekommen Sie von mir die Ursache und den Plan.\n\nDie Gutschrift für Dezember habe ich veranlasst.\n\nMit freundlichen Grüßen\nEmily Hartmann',
      },
      {
        by: 'Emily',
        ago: 25.3,
        note: true,
        text: 'Gutschrift über 29,90 Euro ist angelegt. @Mia Sommer ich brauche bis morgen Vormittag die Ursache für alle drei Ausfälle. Verdacht: der gemeinsame Speicher, an dem auch web-09 hängt.',
      },
      {
        by: 'kunde',
        ago: 5.2,
        text: 'Guten Tag Frau Hartmann,\n\ndanke für die schnelle Antwort und die Gutschrift. Die angekündigte Erklärung steht noch aus. Können Sie mir bitte bis heute Abend etwas schicken? Um 17 Uhr ist Partnerrunde, da werde ich gefragt.\n\nMia Weiß',
      },
    ],
  },
  {
    who: 'Tanaka',
    subject: 'Unsere Mails landen bei Kunden im Spam',
    box: 0,
    status: 'open',
    type: 'problem',
    assignee: 'Emily',
    team: 'Technik',
    tags: ['E-Mail', 'Technik'],
    lines: [
      {
        by: 'kunde',
        ago: 52,
        text: 'Hallo,\n\nseit etwa einer Woche sagen uns mehrere Kunden, dass unsere Angebote im Spam-Ordner landen, vor allem bei Gmail. Am Text haben wir nichts geändert. Woran kann das liegen?\n\nViele Grüße\nEmi Tanaka',
      },
      {
        by: 'Emily',
        ago: 50,
        text: 'Hallo Emi,\n\nich habe mir die Einträge deiner Domain angesehen. Der SPF-Eintrag ist in Ordnung, aber die DKIM-Signatur fehlt. Große Anbieter stufen Mails ohne Signatur inzwischen oft als verdächtig ein.\n\nIch kann DKIM für dich einschalten. Nutzt ihr noch einen anderen Dienst, der Mails mit eurer Adresse verschickt, zum Beispiel für Newsletter?\n\nViele Grüße\nEmily',
      },
      {
        by: 'kunde',
        ago: 46,
        text: 'Hallo Emily,\n\nja, wir verschicken einmal im Monat einen Newsletter über einen externen Dienst. Muss ich dort auch etwas machen?\n\nEmi',
      },
      {
        by: 'Emily',
        ago: 29,
        text: 'Hallo Emi,\n\ngenau, der Dienst muss auch in deinem SPF-Eintrag stehen, sonst passt es nur zur Hälfte. Schick mir einfach den Namen des Dienstes, dann trage ich beides zusammen ein:\n\n1. DKIM für euer Postfach\n2. SPF um den Newsletter-Dienst ergänzen\n\nDanach dauert es meist ein paar Tage, bis die Bewertung bei Gmail wieder steigt.\n\nViele Grüße\nEmily',
      },
      {
        by: 'kunde',
        ago: 7.5,
        text: 'Hallo Emily,\n\nder Dienst heißt „Postwolke“. In deren Einstellungen steht etwas von „include:spf.postwolke.example“. Reicht dir das?\n\nLiebe Grüße\nEmi',
      },
    ],
  },
  {
    key: 'abbuchung',
    who: 'Nowak',
    subject: 'Doppelte Abbuchung im November',
    box: 1,
    status: 'open',
    priority: 'high',
    type: 'problem',
    assignee: 'Emily',
    team: 'Kundenservice',
    tags: ['Rechnung'],
    lines: [
      {
        by: 'kunde',
        ago: 30,
        text: 'Hallo,\n\nauf meinem Kontoauszug sehe ich, dass im November zweimal 29,90 Euro abgebucht wurden, beide Male mit der Nummer RE-2026-1184. Den Auszug hänge ich an.\n\nBitte überweist mir den doppelten Betrag zurück.\n\nGrüße\nEmily Nowak',
        files: ['statement'],
      },
      {
        by: 'Emily',
        ago: 28.5,
        text: 'Hallo Emily,\n\ndanke für den Auszug, damit konnte ich es gleich nachvollziehen: Die Bank hat die erste Abbuchung als fehlgeschlagen gemeldet, obwohl sie durchging. Deshalb wurde ein zweites Mal eingezogen.\n\nDie 29,90 Euro gehen heute zurück auf dein Konto. In der Regel sind sie in zwei bis drei Werktagen da.\n\nEntschuldige den Ärger und viele Grüße\nEmily Hartmann',
      },
      {
        by: 'kunde',
        ago: 9,
        text: 'Super, danke dir! Kannst du mir kurz bestätigen, dass im Dezember nur einmal abgebucht wird? Dann ist für mich alles erledigt.\n\nEmily',
      },
    ],
  },
  {
    who: 'Nowak',
    subject: 'Rechnung November doppelt',
    box: 1,
    status: 'closed',
    tags: ['Rechnung'],
    mergedInto: 'abbuchung',
    lines: [
      {
        by: 'kunde',
        ago: 29.6,
        text: 'Ich nochmal, das hatte ich vergessen: Es geht um das Konto mit der Kundennummer 40211.\n\nEmily Nowak',
      },
    ],
  },
  {
    who: 'Kowalski',
    subject: 'Handy verloren, komme nicht mehr ins Kundenkonto',
    box: 0,
    status: 'open',
    priority: 'high',
    type: 'question',
    assignee: 'Lea',
    team: 'Kundenservice',
    tags: ['Konto'],
    lines: [
      {
        by: 'kunde',
        ago: 6.4,
        text: 'Hallo,\n\nmir ist am Wochenende das Handy ins Wasser gefallen, und damit ist auch die App für den zweiten Faktor weg. Die Wiederherstellungscodes hatte ich nur auf dem Handy gespeichert, ich weiß, dumm.\n\nWie komme ich wieder an mein Konto? Ich muss diese Woche noch eine Domain verlängern.\n\nLG\nEmi Kowalski',
      },
      {
        by: 'Lea',
        ago: 5.8,
        text: 'Hallo Emi,\n\ndas passiert öfter, als man denkt, und lässt sich lösen. Damit niemand Fremdes an dein Konto kommt, brauche ich einen Nachweis: Bitte lade eine Datei mit dem Namen polarhafen-4821.txt in das Hauptverzeichnis deiner Webseite. Der Inhalt ist egal.\n\nSobald ich sie sehe, setze ich den zweiten Faktor zurück und du richtest ihn mit dem neuen Handy neu ein.\n\nViele Grüße\nLea',
      },
      { by: 'Lea', ago: 5.7, note: true, text: 'Erst nach der Datei zurücksetzen, nicht auf Zuruf. Kontrollcode ist 4821.' },
      { by: 'kunde', ago: 2.2, text: 'Hallo Lea,\n\nDatei ist hochgeladen, neues Handy liegt bereit. Danke dir!\n\nEmi' },
    ],
  },
  {
    who: 'Yılmaz',
    subject: 'Speicherplatz voll, obwohl ich gelöscht habe',
    box: 0,
    status: 'open',
    assignee: 'Mia',
    team: 'Technik',
    tags: ['Technik'],
    lines: [
      {
        by: 'kunde',
        ago: 23,
        text: 'Hallo,\n\nich habe gestern rund 4 GB alte Bilder gelöscht, die Anzeige im Kundenkonto steht aber weiter auf 98 Prozent. Screenshot im Anhang. Was belegt denn da noch so viel Platz?\n\nMia Yılmaz',
        files: ['usage'],
      },
      {
        by: 'Mia',
        ago: 21,
        text: 'Hallo Mia,\n\nder größte Teil sind alte Sicherungen deines Backup-Plugins, zusammen gut 11 GB im Ordner wp-content/backups. Unsere eigenen täglichen Sicherungen zählen nicht zu deinem Speicher, du brauchst die im Ordner also nicht unbedingt.\n\nSoll ich alles löschen, was älter als 30 Tage ist?\n\nViele Grüße\nMia',
      },
      { by: 'kunde', ago: 1.3, text: 'Oh, die hatte ich ganz vergessen. Ja bitte, alles über 30 Tage kann weg.\n\nDanke, Mia' },
    ],
  },
  {
    who: 'Larsen',
    subject: 'Cron job has not been running since Sunday',
    box: 0,
    status: 'open',
    type: 'incident',
    assignee: 'Mia',
    team: 'Technik',
    tags: ['Technik'],
    lines: [
      {
        by: 'kunde',
        ago: 11,
        text: 'Hi there,\n\nour nightly import has not run since Sunday. The cron entry is still visible in the control panel, but there is nothing in the log after December 20. Nothing changed on our side.\n\nThe command is:\nphp /var/www/import/run.php --all\n\nCould you take a look? We need fresh stock numbers by tomorrow morning.\n\nBest regards\nLea Larsen',
      },
      {
        by: 'Mia',
        ago: 9.8,
        text: 'Hi Lea,\n\nthanks for the details. The job fails because the command still points to the old PHP binary, which was removed on Sunday. I have changed the entry to php8.5 and started one run by hand, it finished without errors.\n\nPlease check your stock numbers and let me know if anything is missing.\n\nBest regards\nMia',
      },
      {
        by: 'kunde',
        ago: 0.8,
        text: 'Hi Mia,\n\nnumbers look good, thank you! One question: will the job survive the next update, or do I have to change something?\n\nLea',
      },
    ],
  },
  {
    who: 'Albrecht',
    subject: 'Kündigung zum Jahresende',
    box: 0,
    status: 'open',
    assignee: 'Lea',
    team: 'Kundenservice',
    tags: ['Kündigung'],
    lines: [
      {
        by: 'kunde',
        ago: 26,
        text: 'Sehr geehrte Damen und Herren,\n\nhiermit kündige ich meinen Vertrag „Hafen M“ zum nächstmöglichen Zeitpunkt, spätestens zum 31. Dezember. Bitte bestätigen Sie mir die Kündigung und teilen Sie mir mit, was mit meiner Domain passiert.\n\nMit freundlichen Grüßen\nLea Albrecht',
      },
      {
        by: 'Lea',
        ago: 24.5,
        note: true,
        text: 'Kundin seit 2019, bisher keine Tickets mit Ärger. Ich frage freundlich nach dem Grund, bestätige die Kündigung aber sofort.',
      },
    ],
  },
  {
    who: 'Vogt',
    subject: 'Domain-Umzug: Wo finde ich den Auth-Code?',
    box: 0,
    status: 'pending',
    type: 'question',
    assignee: 'Lea',
    team: 'Kundenservice',
    tags: ['Domain'],
    lines: [
      {
        by: 'kunde',
        ago: 51,
        text: 'Hallo,\n\nwir möchten seitenwind-lesungen.example zu euch umziehen. Unser jetziger Anbieter fragt nach einem Auth-Code, oder müssen wir den euch geben? Ich blicke nicht ganz durch.\n\nHerzliche Grüße\nEmily Vogt\nBuchhandlung Seitenwind',
      },
      {
        by: 'Lea',
        ago: 49.5,
        text: 'Hallo Emily,\n\nfast richtig: Den Auth-Code bekommst du von eurem jetzigen Anbieter und gibst ihn uns. So geht es:\n\n1. Beim jetzigen Anbieter die Domain zum Umzug freigeben\n2. Dort den Auth-Code anfordern, er kommt meist per Mail\n3. Den Code im Kundenkonto unter „Domain umziehen“ eintragen\n\nDer Umzug dauert dann ungefähr einen Tag, eure Seite bleibt erreichbar.\n\nViele Grüße\nLea',
      },
      {
        by: 'kunde',
        ago: 47,
        text: 'Ah, jetzt verstehe ich es. Ich habe den Code angefordert und melde mich, sobald er da ist.\n\nDanke, Emily',
      },
      {
        by: 'Lea',
        ago: 46.6,
        text: 'Perfekt, dann warte ich auf deine Nachricht. Wenn der Anbieter nach fünf Tagen nicht reagiert, sag mir Bescheid, dann hake ich dort nach.\n\nLea',
      },
    ],
  },
  {
    who: 'Berger',
    subject: 'Angebot für 25 Kundenseiten',
    box: 2,
    status: 'pending',
    priority: 'high',
    assignee: 'Emily',
    tags: ['Vertrieb'],
    lines: [
      {
        by: 'kunde',
        ago: 74,
        text: 'Hallo,\n\nwir betreuen neben der Rösterei noch 25 kleine Webseiten für andere Betriebe und möchten alles an einem Ort haben. Wichtig sind uns tägliche Sicherungen, eine Testumgebung und eine Sammelrechnung.\n\nWas würde das bei euch kosten?\n\nViele Grüße\nEmily Berger',
      },
      {
        by: 'Emily',
        ago: 70,
        text: 'Hallo Emily,\n\ndanke für die Anfrage, das passt gut zu unserem Agenturtarif. Das Angebot hängt an: 149 Euro im Monat für 25 Seiten, tägliche Sicherungen und Testumgebungen sind dabei, abgerechnet wird gesammelt.\n\nDen Umzug der bestehenden Seiten übernehmen wir kostenlos. Hast du nächste Woche Zeit für ein kurzes Gespräch?\n\nViele Grüße\nEmily Hartmann',
        files: ['offer'],
      },
    ],
  },
  {
    who: 'Haas',
    subject: 'Serverumzug am Wochenende: Ablauf, Zuständigkeiten und Ansprechpartnerinnen für alle beteiligten Agenturen und Standorte',
    box: 0,
    status: 'pending',
    priority: 'high',
    type: 'task',
    assignee: 'Mia',
    team: 'Technik',
    tags: ['Technik', 'Umzug'],
    cc: ['Winkler', 'Keller', 'Kaya'],
    lines: [
      {
        by: 'kunde',
        ago: 121,
        text: 'Hallo zusammen,\n\nwie besprochen ziehen wir am kommenden Wochenende alle Seiten auf den neuen Server um. Damit nichts untergeht, sammle ich hier Ablauf und Zuständigkeiten. Wer macht von eurer Seite mit?\n\nViele Grüße\nEmi Haas\nStudio Pixelhof',
      },
      {
        by: 'Mia',
        ago: 119,
        text: 'Hallo Emi,\n\nvon uns bin ich durchgehend dabei, am Samstag übernimmt ab 14 Uhr Lea Brandt. Ich schicke dir heute noch einen Ablaufplan.\n\nViele Grüße\nMia',
      },
      {
        by: 'Mia',
        ago: 116,
        text: 'Hier ist der Plan. Am wichtigsten: Ab Freitag 20 Uhr bitte nichts mehr an den Seiten ändern, sonst fehlt es nachher auf dem neuen Server.\n\nMia',
        files: ['plan'],
      },
      {
        by: 'kunde',
        ago: 97,
        text: 'Danke, der Plan ist sehr klar. Zwei Fragen: Was passiert mit Bestellungen, die während des Umzugs eingehen? Und brauchen wir neue FTP-Zugänge?\n\nEmi',
      },
      {
        by: 'Mia',
        ago: 95,
        text: 'Hallo Emi,\n\nBestellungen gehen nicht verloren, der Shop zeigt in der Zeit eine Wartungsseite, das sind höchstens 30 Minuten am Freitagabend. Die FTP-Zugänge bleiben gleich, nur die Serveradresse ändert sich.\n\nMia',
      },
      {
        by: 'Mia',
        ago: 94,
        note: true,
        text: 'TTL der DNS-Einträge schon auf 300 gesetzt, damit die Umstellung am Samstag schnell greift. @Lea Brandt Übergabe Samstag 14 Uhr, Notizen liegen hier im Ticket.',
      },
      {
        by: 'kunde',
        ago: 72,
        text: 'Perfekt. Freigabe von unserer Seite ist da, auch die Praxis und die Rösterei haben zugestimmt.\n\nEmi',
      },
      { by: 'Mia', ago: 70, text: 'Danke, dann steht alles. Ich melde mich am Freitag um 19:45 Uhr kurz vor dem Start.\n\nMia' },
      {
        by: 'kunde',
        ago: 49,
        text: 'Kurze Ergänzung: Bitte auch die Subdomain staging.pixelhof.example mitnehmen, die hatte ich vergessen.\n\nEmi',
      },
      {
        by: 'Mia',
        ago: 48,
        text: 'Ist notiert und im Plan ergänzt. Magst du mir noch bestätigen, dass die alte Testdatenbank wegkann?\n\nMia',
      },
    ],
  },
  {
    who: 'Hansen',
    subject: 'Postfach synchronisiert nicht auf dem Handy',
    box: 0,
    status: 'pending',
    assignee: 'Lea',
    team: 'Kundenservice',
    tags: ['E-Mail'],
    lines: [
      {
        by: 'kunde',
        ago: 33,
        text: 'Hallo,\n\nseit ich ein neues Handy habe, bekomme ich keine Mails mehr. Am Rechner geht alles. Das Handy sagt immer „Konto kann nicht überprüft werden“.\n\nWas muss ich eintragen?\n\nEmi Hansen',
      },
      {
        by: 'Lea',
        ago: 31.5,
        text: 'Hallo Emi,\n\ntrag bitte diese Daten ein, dann sollte es klappen:\n\nPosteingang (IMAP): mail.polarhafen.example, Port 993, SSL/TLS\nPostausgang (SMTP): mail.polarhafen.example, Port 465, SSL/TLS\nBenutzername: deine komplette Mailadresse\n\nMeist fehlt beim Benutzernamen nur der Teil nach dem @. Sag mir gern, ob es damit läuft.\n\nViele Grüße\nLea',
      },
    ],
  },
  {
    who: 'Jansen',
    subject: 'Bewerbung als Werkstudentin im Support',
    box: 0,
    status: 'hold',
    assignee: 'Emily',
    tags: ['Bewerbung'],
    lines: [
      {
        by: 'kunde',
        ago: 98,
        text: 'Liebes Polarhafen-Team,\n\nich studiere im vierten Semester Wirtschaftsinformatik und betreue nebenbei die Webseite unseres Sportvereins. Auf eurer Seite habe ich gelesen, dass ihr Verstärkung im Support sucht.\n\nMir macht es Spaß, Technik so zu erklären, dass man sie danach selbst bedienen kann. Ab Februar hätte ich 15 Stunden pro Woche Zeit. Darf ich euch meine Unterlagen schicken?\n\nHerzliche Grüße\nMia Jansen',
      },
      {
        by: 'Emily',
        ago: 94,
        text: 'Hallo Mia,\n\ndas klingt sehr gut, vielen Dank! Schick mir gern Lebenslauf und Zeugnisse. Wir entscheiden Anfang Januar gemeinsam im Team, du hörst dann direkt von mir.\n\nViele Grüße\nEmily Hartmann',
      },
      { by: 'Emily', ago: 93.8, note: true, text: 'Gespräch in der Teamrunde am 7. Januar. Bis dahin angehalten.' },
    ],
  },
  {
    who: 'Roth',
    subject: 'Auskunft über gespeicherte Daten nach Artikel 15 DSGVO',
    box: 0,
    status: 'hold',
    priority: 'high',
    type: 'task',
    assignee: 'Lea',
    team: 'Kundenservice',
    tags: ['Datenschutz'],
    lines: [
      {
        by: 'kunde',
        ago: 146,
        text: 'Guten Tag,\n\nich bitte um Auskunft, welche personenbezogenen Daten Sie über mich gespeichert haben, zu welchem Zweck und an wen sie weitergegeben wurden. Die gesetzliche Frist beträgt einen Monat.\n\nMit freundlichen Grüßen\nLea Roth',
      },
      {
        by: 'Lea',
        ago: 143,
        text: 'Guten Tag Frau Roth,\n\nIhre Anfrage ist angekommen. Wir stellen die Daten zusammen und schicken Ihnen die vollständige Auskunft innerhalb der Frist, voraussichtlich bis zum 9. Januar.\n\nMit freundlichen Grüßen\nLea Brandt',
      },
      {
        by: 'Lea',
        ago: 142.5,
        note: true,
        text: 'Export aus dem Kundenkonto ist fertig, es fehlt noch die Liste der Auftragsverarbeiter von der Datenschutzbeauftragten.',
      },
    ],
  },
  {
    who: 'Keller',
    subject: 'Preisfrage für Wiederverkäufer',
    box: 2,
    status: 'open',
    assignee: 'Emily',
    tags: ['Vertrieb'],
    snooze: 118,
    lines: [
      {
        by: 'kunde',
        ago: 76,
        text: 'Hallo,\n\ngibt es bei euch Konditionen für Wiederverkäufer? Wir würden Hosting gern unter eigenem Namen anbieten. Eine Antwort nach den Feiertagen reicht völlig.\n\nLea Keller',
      },
      {
        by: 'Emily',
        ago: 73,
        text: 'Hallo Lea,\n\ngibt es. Ich stelle dir nach den Feiertagen etwas Passendes zusammen und melde mich Anfang der Woche.\n\nSchöne Feiertage\nEmily Hartmann',
      },
      { by: 'kunde', ago: 71, text: 'Prima, danke. Euch auch schöne Feiertage!\n\nLea' },
    ],
  },
  {
    who: 'Dietrich',
    subject: 'SSH-Zugang für unsere Entwicklerin',
    box: 0,
    status: 'pending',
    assignee: 'Mia',
    team: 'Technik',
    tags: ['Technik'],
    lines: [
      {
        by: 'kunde',
        ago: 8.2,
        text: 'Hallo,\n\nunsere Entwicklerin braucht SSH-Zugang zum Server. Könnt ihr ihren Schlüssel hinterlegen? Sie heißt Emi Dietrich, der Schlüssel folgt in einer eigenen Mail.\n\nLea Dietrich',
      },
      {
        by: 'Mia',
        ago: 7.6,
        text: 'Hallo Lea,\n\ngern. Bitte nur den öffentlichen Schlüssel schicken, also die Datei mit der Endung .pub. Den privaten Schlüssel solltet ihr nie verschicken, auch nicht an uns.\n\nViele Grüße\nMia',
        state: 'failed',
        error: 'Der Mailserver hat die Verbindung abgebrochen (421 Too many connections). Versuch es in ein paar Minuten noch einmal.',
      },
    ],
  },
  {
    who: 'Ziegler',
    subject: 'Passwort für FTP zurücksetzen',
    box: 0,
    status: 'open',
    assignee: 'Lea',
    team: 'Kundenservice',
    tags: ['Konto'],
    lines: [
      { by: 'kunde', ago: 30, text: 'Hallo,\n\nich habe das FTP-Passwort verlegt. Könnt ihr mir bitte ein neues schicken?\n\nMia Ziegler' },
      {
        by: 'Lea',
        ago: 28.7,
        text: 'Hallo Mia,\n\nPasswörter verschicken wir nicht per Mail, du kannst dir aber selbst eines setzen: Kundenkonto, dann „FTP-Zugänge“, dann „Neues Passwort“. Es gilt sofort.\n\nViele Grüße\nLea',
        state: 'bounced',
        error: 'Das Postfach des Empfängers ist voll (552 5.2.2 Mailbox full).',
      },
    ],
  },
  {
    who: 'Arslan',
    subject: 'Sicherung vom 14. Dezember wiederherstellen',
    box: 0,
    status: 'open',
    type: 'task',
    assignee: 'Emily',
    team: 'Technik',
    tags: ['Technik'],
    lines: [
      {
        by: 'kunde',
        ago: 12.5,
        text: 'Hallo,\n\nbeim Aufräumen habe ich leider die ganze Galerie gelöscht. Könnt ihr die Seite auf den Stand vom 14. Dezember zurücksetzen? Danach habe ich nur noch zwei Texte geändert, die mache ich neu.\n\nViele Grüße\nEmily Arslan',
      },
      {
        by: 'Emily',
        ago: 11.4,
        text: 'Hallo Emily,\n\nkein Problem, die Sicherung ist vollständig. Ich spiele sie heute Nacht zurück, damit tagsüber nichts ausfällt. Morgen früh bekommst du eine Nachricht von mir.\n\nViele Grüße\nEmily Hartmann',
      },
      {
        by: 'Emily',
        ago: -14,
        text: 'Guten Morgen Emily,\n\ndie Galerie ist wieder da, die Seite steht auf dem Stand vom 14. Dezember. Schau bitte einmal drüber, ob alles passt.\n\nViele Grüße\nEmily Hartmann',
        state: 'scheduled',
      },
    ],
  },
  {
    who: 'Fuchs',
    subject: 'Frage zum neuen Tarif „Hafen L“',
    box: 2,
    status: 'open',
    assignee: 'Emily',
    tags: ['Vertrieb'],
    draft:
      '<p>Hallo Mia,</p><p>der Wechsel geht jederzeit und ohne Ausfall. Bezahlt wird nur die Differenz bis zum Ende deiner Laufzeit, das wären in deinem Fall </p>',
    lines: [
      {
        by: 'kunde',
        ago: 4.1,
        text: 'Hallo,\n\nwir überlegen, von „Hafen M“ auf „Hafen L“ zu wechseln, weil unsere Produktfotos immer mehr werden. Geht das mitten in der Laufzeit, und was kostet uns das bis zum Vertragsende?\n\nViele Grüße\nMia Fuchs\nTischlerei Astwerk',
      },
    ],
  },
  {
    who: 'Conrad',
    subject: 'Nameserver ändern, ohne dass die Mails ausfallen',
    box: 0,
    status: 'new',
    type: 'question',
    tags: ['Domain', 'E-Mail'],
    unread: true,
    lines: [
      {
        by: 'kunde',
        ago: 2.6,
        text: 'Hallo zusammen,\n\nwir wollen unsere Webseite zu euch holen, die Mails sollen aber erst einmal beim alten Anbieter bleiben. Wenn ich die Nameserver ändere, fallen dann die Mails aus? Welche Einträge muss ich vorher übernehmen?\n\nDanke für eure Hilfe\nEmily Conrad',
      },
    ],
  },
  {
    who: 'Busch',
    subject: 'Rückruf erbeten: Webseite für Verein',
    box: 2,
    status: 'new',
    channel: 'form',
    tags: ['Vertrieb'],
    unread: true,
    lines: [
      {
        by: 'kunde',
        ago: 3.8,
        text: 'Guten Tag, wir sind ein kleiner Tierschutzverein und brauchen eine einfache Webseite mit Spendenformular. Haben Sie Sonderpreise für gemeinnützige Vereine? Am besten erreichen Sie mich vormittags unter 0221 555 0142.',
      },
    ],
  },
  {
    who: 'Petersen',
    subject: 'Umzug der Praxisseite im Januar',
    box: 0,
    status: 'open',
    type: 'task',
    channel: 'agent',
    assignee: 'Lea',
    team: 'Technik',
    tags: ['Umzug'],
    lines: [
      {
        by: 'Lea',
        ago: 54,
        note: true,
        text: 'Telefonat mit Lea Petersen: Die Praxis möchte die Seite in der zweiten Januarwoche umziehen, abends nach 19 Uhr. Terminbuchung muss am nächsten Morgen um 7 Uhr laufen. Zugangsdaten zum alten Server kommen per Post.',
      },
      { by: 'Mia', ago: 52, note: true, text: '12. Januar ab 19 Uhr passt bei mir. Ich trage es in den Kalender ein.' },
    ],
  },
  {
    key: 'login-alt',
    who: 'Ito',
    subject: 'Login im Webmail klappt nicht',
    box: 0,
    status: 'closed',
    assignee: 'Lea',
    tags: ['E-Mail'],
    lines: [
      { by: 'kunde', ago: 640, text: 'Hallo,\n\ndas Webmail nimmt mein Passwort nicht mehr an.\n\nEmi Ito' },
      {
        by: 'Lea',
        ago: 638,
        text: 'Hallo Emi,\n\ndein Zugang war nach zu vielen Fehlversuchen gesperrt. Ich habe ihn freigegeben, bitte probiere es noch einmal.\n\nViele Grüße\nLea',
      },
      { by: 'kunde', ago: 636, text: 'Geht wieder, danke!' },
    ],
  },
  {
    who: 'Ito',
    subject: 'Login im Webmail klappt wieder nicht',
    box: 0,
    status: 'open',
    assignee: 'Lea',
    team: 'Kundenservice',
    tags: ['E-Mail'],
    followUpOf: 'login-alt',
    lines: [
      {
        by: 'kunde',
        ago: 5.5,
        text: 'Hallo Lea,\n\nleider bin ich schon wieder ausgesperrt, obwohl ich das Passwort sicher richtig eingebe. Kann es sein, dass noch ein altes Gerät mit dem alten Passwort im Hintergrund abruft?\n\nEmi Ito',
      },
    ],
  },
  {
    who: 'Engel',
    subject: 'Unser Winterprogramm ist da',
    box: 0,
    status: 'new',
    letter: true,
    lines: [{ by: 'kunde', ago: 20, text: '' }],
  },
  {
    who: 'Böhm',
    subject: 'Gibt es PHP 8.5 schon bei euch?',
    box: 0,
    status: 'solved',
    type: 'question',
    assignee: 'Mia',
    team: 'Technik',
    tags: ['Technik'],
    score: 'good',
    comment: 'Antwort nach zwölf Minuten, besser geht es nicht.',
    lines: [
      { by: 'kunde', ago: 31, text: 'Hallo,\n\nkann ich bei euch schon PHP 8.5 nutzen?\n\nEmi Böhm' },
      {
        by: 'Mia',
        ago: 30.8,
        text: 'Hallo Emi,\n\nja, seit November. Du findest die Auswahl im Kundenkonto unter „Webseite“, dann „PHP-Version“. Mein Tipp: erst in der Testumgebung umstellen und kurz durchklicken.\n\nViele Grüße\nMia',
      },
      { by: 'kunde', ago: 29, text: 'Perfekt, läuft. Danke!' },
    ],
  },
  {
    who: 'Kaya',
    subject: 'Neue Rechnungsadresse',
    box: 1,
    status: 'solved',
    assignee: 'Lea',
    tags: ['Rechnung'],
    score: 'good',
    lines: [
      {
        by: 'kunde',
        ago: 28,
        text: 'Hallo,\n\nwir sind umgezogen. Bitte schreibt ab Januar diese Adresse auf die Rechnung:\n\nRösterei Nachtschicht\nHafenstraße 12\n20459 Hamburg\n\nEmily Kaya',
      },
      {
        by: 'Lea',
        ago: 26.9,
        text: 'Hallo Emily,\n\ndie neue Adresse ist hinterlegt und gilt ab der Januarrechnung. Viel Freude am neuen Standort!\n\nViele Grüße\nLea',
      },
    ],
  },
  {
    who: 'Moreau',
    subject: 'Danke für die schnelle Hilfe!',
    box: 0,
    status: 'solved',
    assignee: 'Emily',
    tags: ['Lob'],
    lines: [
      {
        by: 'kunde',
        ago: 44,
        text: 'Hallo Emily,\n\nich wollte nur kurz Danke sagen. Der Umzug lief genau so, wie du es beschrieben hast, und unsere Seite ist jetzt spürbar schneller. Ihr habt einen Kunden fürs Leben.\n\nHerzliche Grüße\nLea Moreau',
      },
      {
        by: 'Emily',
        ago: 42,
        text: 'Hallo Lea,\n\ndas freut uns riesig, danke für deine Nachricht! Ich gebe sie gleich ans Team weiter.\n\nViele Grüße\nEmily Hartmann',
      },
    ],
  },
  {
    who: 'Adler',
    subject: 'Platz 1 bei Google garantiert!!!',
    box: 0,
    status: 'new',
    spam: true,
    lines: [
      {
        by: 'kunde',
        ago: 15,
        text: 'Sehr geehrter Webseitenbetreiber,\n\nwir bringen Ihre Webseite in 7 Tagen auf Platz 1. Nur heute 90 % Rabatt. Antworten Sie jetzt mit JA.',
      },
    ],
  },
  {
    who: 'Decker',
    subject: 'Sie haben eine Sendung verpasst',
    box: 1,
    status: 'new',
    spam: true,
    lines: [
      { by: 'kunde', ago: 38, text: 'Ihr Paket konnte nicht zugestellt werden. Bestätigen Sie Ihre Daten innerhalb von 24 Stunden.' },
    ],
  },
  {
    who: 'Pohl',
    subject: 'Test',
    box: 0,
    status: 'open',
    trash: true,
    lines: [{ by: 'kunde', ago: 60, text: 'Nur ein Test, bitte ignorieren.' }],
  },
]
