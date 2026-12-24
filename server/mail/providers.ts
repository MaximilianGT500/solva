import { msg } from '../../shared/text.ts'
import type { Security } from '../../shared/types.ts'

export interface Endpoint {
  host: string
  port: number
  security: Security
}

interface Provider {
  name: string
  domains: RegExp | null
  mx: RegExp | null
  hosts: RegExp
  imap: Endpoint
  smtp: Endpoint
  shortUser?: 'imap' | 'both'
  savesSent?: boolean
  blocked?: boolean
  hint: string
  link: string | null
}

const tls = (host: string, port: number): Endpoint => ({ host, port, security: 'tls' })
const starttls = (host: string, port: number): Endpoint => ({ host, port, security: 'starttls' })

const PROVIDERS: Provider[] = [
  {
    name: 'Gmail',
    domains: /^(gmail|googlemail)\.com$/,
    mx: null,
    hosts: /^(imap|smtp)\.(gmail|googlemail)\.com$/,
    imap: tls('imap.gmail.com', 993),
    smtp: tls('smtp.gmail.com', 465),
    savesSent: true,
    hint: msg(
      'Dein normales Google-Passwort funktioniert hier nicht. Aktiviere die Bestätigung in zwei Schritten, erstelle ein App-Passwort und trage es als Passwort ein.',
    ),
    link: 'https://support.google.com/accounts/answer/185833?hl=de',
  },
  {
    name: 'Google Workspace',
    domains: null,
    mx: /(^|\.)(google|googlemail)\.com$/,
    hosts: /^(imap|smtp)\.(gmail|googlemail)\.com$/,
    imap: tls('imap.gmail.com', 993),
    smtp: tls('smtp.gmail.com', 465),
    savesSent: true,
    hint: msg(
      'Trage ein App-Passwort ein, nicht dein normales Passwort. Fehlt die Option im Google-Konto, muss dein Administrator die Bestätigung in zwei Schritten und IMAP für dich erlauben.',
    ),
    link: 'https://support.google.com/accounts/answer/185833?hl=de',
  },
  {
    name: 'Outlook.com',
    domains: /^((outlook|hotmail|live)\.(com|co)(\.[a-z]{2})?|(outlook|hotmail|live)\.[a-z]{2}|msn\.com|windowslive\.com|passport\.com)$/,
    mx: /\.olc\.protection\.outlook\.com$/,
    hosts: /^(smtp-mail|imap-mail)\.outlook\.com$/,
    imap: tls('outlook.office365.com', 993),
    smtp: starttls('smtp-mail.outlook.com', 587),
    savesSent: true,
    blocked: true,
    hint: msg(
      'Microsoft lehnt bei Outlook.com, Hotmail und Live seit September 2024 jede Anmeldung mit Passwort über IMAP und SMTP ab. Solva kann dieses Konto deshalb nicht verbinden. Ausweg: Lege ein Postfach bei einem anderen Anbieter an und richte in Outlook.com eine Weiterleitung dorthin ein.',
    ),
    link: 'https://support.microsoft.com/office/c5d65390-9676-4763-b41f-d7986499a90d',
  },
  {
    name: 'Microsoft 365',
    domains: /\.onmicrosoft\.com$/,
    mx: /(\.mail\.protection\.outlook\.com|\.mx\.microsoft)$/,
    hosts: /^(outlook|smtp)\.office365\.com$/,
    imap: tls('outlook.office365.com', 993),
    smtp: starttls('smtp.office365.com', 587),
    savesSent: true,
    blocked: true,
    hint: msg(
      'Microsoft 365 lässt über IMAP keine Anmeldung mit Passwort mehr zu, auch nicht mit App-Passwort. Solva kann dieses Konto deshalb nicht verbinden. Ausweg: Lege für den Support ein Postfach bei einem anderen Anbieter an und leite die Mails dorthin weiter.',
    ),
    link: 'https://learn.microsoft.com/de-de/exchange/clients-and-mobile-in-exchange-online/deprecation-of-basic-authentication-exchange-online',
  },
  {
    name: 'iCloud Mail',
    domains: /^(icloud|me|mac)\.com$/,
    mx: /\.mail\.icloud\.com$/,
    hosts: /^(imap|smtp)\.mail\.me\.com$/,
    imap: tls('imap.mail.me.com', 993),
    smtp: starttls('smtp.mail.me.com', 587),
    shortUser: 'imap',
    hint: msg(
      'Erstelle in deinem Apple Account ein app-spezifisches Passwort und trage es hier ein. Bei einer eigenen Domain ist der Benutzername deine iCloud-Adresse, nicht die Adresse der Domain.',
    ),
    link: 'https://support.apple.com/de-de/102525',
  },
  {
    name: 'AOL Mail',
    domains: /^(aol\.(com|de|at|ch|it|fr|es|se|co\.uk)|aim\.com|netscape\.net|compuserve\.com)$/,
    mx: /^mx-aol\..*\.yahoodns\.net$/,
    hosts: /^(imap|smtp)\.aol\.com$/,
    imap: tls('imap.aol.com', 993),
    smtp: tls('smtp.aol.com', 465),
    hint: msg(
      'Erstelle in den Sicherheitseinstellungen deines AOL-Kontos ein App-Passwort und trage es hier ein. Das normale Passwort wird abgelehnt.',
    ),
    link: 'https://help.aol.com/articles/how-do-i-use-other-email-applications-to-send-and-receive-my-aol-mail',
  },
  {
    name: 'Yahoo Mail',
    domains: /^(yahoo\.[a-z]{2,3}(\.[a-z]{2})?|ymail\.com|rocketmail\.com|myyahoo\.com)$/,
    mx: /\.yahoodns\.net$/,
    hosts: /^(imap|smtp)\.mail\.yahoo\.com$/,
    imap: tls('imap.mail.yahoo.com', 993),
    smtp: tls('smtp.mail.yahoo.com', 465),
    hint: msg(
      'Erstelle in den Sicherheitseinstellungen deines Yahoo-Kontos ein App-Passwort und trage es hier ein. Das normale Passwort wird abgelehnt.',
    ),
    link: 'https://de.hilfe.yahoo.com/kb/IMAP-Internet-Message-Access-Protocol-sln4075.html',
  },
  {
    name: 'GMX',
    domains: /^(gmx\.(net|de|at|ch|eu|biz|org|info|li)|(mein|mail|email)\.gmx)$/,
    mx: /\.gmx\.net$/,
    hosts: /^(imap|mail|smtp)\.gmx\.net$/,
    imap: tls('imap.gmx.net', 993),
    smtp: tls('mail.gmx.net', 465),
    hint: msg(
      'Erlaube in den E-Mail-Einstellungen von GMX unter „POP3/IMAP“ den Zugriff, sonst wird die Anmeldung abgelehnt. Mit Zwei-Faktor-Anmeldung brauchst du zusätzlich ein anwendungsspezifisches Passwort.',
    ),
    link: 'https://hilfe.gmx.net/pop-imap/einschalten.html',
  },
  {
    name: 'GMX International',
    domains: /^gmx\.(com|us|co\.uk|fr|es|it|ie|tm)$/,
    mx: null,
    hosts: /^(imap|mail|smtp)\.gmx\.com$/,
    imap: tls('imap.gmx.com', 993),
    smtp: tls('mail.gmx.com', 465),
    hint: msg('Erlaube in den GMX-Einstellungen unter „POP3 & IMAP“ den Zugriff, sonst wird die Anmeldung abgelehnt.'),
    link: 'https://support.gmx.com/pop-imap/imap/server.html',
  },
  {
    name: 'WEB.DE',
    domains: /^web\.de$/,
    mx: /\.web\.de$/,
    hosts: /^(imap|smtp)\.web\.de$/,
    imap: tls('imap.web.de', 993),
    smtp: tls('smtp.web.de', 465),
    shortUser: 'both',
    hint: msg(
      'Erlaube in den E-Mail-Einstellungen von WEB.DE unter „POP3/IMAP“ den Zugriff, sonst wird die Anmeldung abgelehnt. Mit Zwei-Faktor-Anmeldung brauchst du zusätzlich ein anwendungsspezifisches Passwort.',
    ),
    link: 'https://hilfe.web.de/pop-imap/einschalten.html',
  },
  {
    name: 'T-Online',
    domains: /^(t-online|magenta)\.de$/,
    mx: /\.t-online\.de$/,
    hosts: /^secure(imap|smtp)\.t-online\.de$/,
    imap: tls('secureimap.t-online.de', 993),
    smtp: tls('securesmtp.t-online.de', 465),
    hint: msg(
      'Lege bei der Telekom ein eigenes Passwort für E-Mail-Programme an und trage es hier ein. Das normale Login-Passwort funktioniert nicht.',
    ),
    link: 'https://www.telekom.de/hilfe/apps-dienste/e-mail/programme/passwort-verwalten',
  },
  {
    name: 'freenet Mail',
    domains: /^freenet\.de$/,
    mx: /\.freenet\.de$/,
    hosts: /^mx\.freenet\.de$/,
    imap: tls('mx.freenet.de', 993),
    smtp: tls('mx.freenet.de', 465),
    hint: msg(
      'Nutze das Passwort deines freenet-Postfachs. Wird die Anmeldung oder der Versand abgelehnt, schalte in den freenet-Einstellungen den Zugriff für E-Mail-Programme und SMTP frei.',
    ),
    link: 'https://kundenservice.freenet.de/faq/e-mail-client-mail/einstellungen-serverdaten-fuer-alle-e-mail-programme/',
  },
  {
    name: 'Vodafone Mail',
    domains: /^(vodafone\.de|vodafonemail\.de|arcor\.de|kabelmail\.de|unitybox\.de|ish\.de)$/,
    mx: /\.(vodafonemail|vodafone|arcor-online|arcor)\.(de|net)$/,
    hosts: /^(imap|smtp)\.vodafonemail\.de$/,
    imap: tls('imap.vodafonemail.de', 993),
    smtp: tls('smtp.vodafonemail.de', 465),
    hint: msg(
      'Nutze das E-Mail-Passwort aus den Einstellungen im Vodafone-Webmail („Mein Konto“, „Passwort“). Das MeinVodafone-Passwort funktioniert nicht.',
    ),
    link: 'https://www.vodafone.de/hilfe/email/einrichten.html',
  },
  {
    name: 'IONOS',
    domains: /^(online|onlinehome|sofortstart|sofort-start|sofortsurf|sofort-surf|go4more|kundenserver|schlund)\.de$/,
    mx: /(^|\.)(ionos|kundenserver|schlund|1und1)\.de$/,
    hosts: /^(imap|smtp)\.(ionos|1und1)\.de$/,
    imap: tls('imap.ionos.de', 993),
    smtp: tls('smtp.ionos.de', 465),
    hint: msg('Nutze die volle E-Mail-Adresse und das Passwort genau dieses Postfachs, nicht das Passwort deines IONOS-Kontos.'),
    link: 'https://www.ionos.de/hilfe/e-mail/allgemeine-themen/serverinformationen-fuer-imap-pop3-und-smtp/',
  },
  {
    name: 'STRATO',
    domains: null,
    mx: /(^|\.)rzone\.de$/,
    hosts: /^(imap|smtp)\.strato\.(de|com)$/,
    imap: tls('imap.strato.de', 993),
    smtp: tls('smtp.strato.de', 465),
    hint: msg(
      'Nutze die volle E-Mail-Adresse und das E-Mail-Passwort aus dem STRATO Kunden-Login, nicht das Passwort des Kunden-Logins selbst.',
    ),
    link: 'https://www.strato.de/faq/mail/wie-kann-ich-ein-externes-e-mail-programm-mit-meiner-strato-e-mail-adresse-nutzen/',
  },
  {
    name: 'ALL-INKL.COM',
    domains: null,
    mx: /(^|\.)kasserver\.com$/,
    hosts: /\.kasserver\.com$/,
    imap: tls('{mx}', 993),
    smtp: tls('{mx}', 465),
    hint: msg(
      'Das Passwort legst du im KAS beim Postfach fest. Wird die Adresse als Benutzer abgelehnt, trage den Kontonamen ein, der im KAS beim Postfach steht.',
    ),
    link: 'https://all-inkl.com/en/support/tutorials/kas/email/email-address-autoresponder-forwarding/how-to-create-an-email-account_98.html',
  },
  {
    name: 'Hetzner Webhosting',
    domains: null,
    mx: /(^|\.)your-server\.de$/,
    hosts: /(^|\.)your-server\.de$/,
    imap: tls('mail.your-server.de', 993),
    smtp: starttls('mail.your-server.de', 587),
    hint: msg('Nutze die volle E-Mail-Adresse und das Passwort des Postfachs aus der konsoleH.'),
    link: 'https://docs.hetzner.com/de/konsoleh/account-management/email/setting-up-an-email-account/',
  },
  {
    name: 'netcup Webhosting',
    domains: null,
    mx: /(^|\.)netcup\.net$/,
    hosts: /\.netcup\.net$/,
    imap: tls('{mx}', 993),
    smtp: tls('{mx}', 465),
    hint: msg(
      'Nutze die volle E-Mail-Adresse und das Passwort des Postfachs. Die genauen Serverdaten zeigt das Webhosting Control Panel neben der Adresse an.',
    ),
    link: 'https://www.netcup.com/en/helpcenter/documentation/web-hosting/external-mailclients',
  },
  {
    name: 'mittwald',
    domains: null,
    mx: /(^|\.)agenturserver\.(de|co)$/,
    hosts: /(^|\.)agenturserver\.(de|co)$/,
    imap: tls('mail.agenturserver.de', 993),
    smtp: starttls('mail.agenturserver.de', 587),
    hint: msg('Nutze die volle E-Mail-Adresse und das Passwort, das du im mStudio für dieses Postfach festgelegt hast.'),
    link: null,
  },
  {
    name: 'mailbox.org',
    domains: /^mailbox\.org$/,
    mx: /(^|\.)mailbox\.org$/,
    hosts: /^(imap|smtp)\.mailbox\.org$/,
    imap: tls('imap.mailbox.org', 993),
    smtp: tls('smtp.mailbox.org', 465),
    hint: msg(
      'Ist bei mailbox die Zwei-Faktor-Anmeldung aktiv, erstelle in den Einstellungen unter „Sicherheit“ ein App-Passwort für IMAP und SMTP und trage es hier ein.',
    ),
    link: 'https://kb.mailbox.org/en/private/security-privacy-article/email-app-passwords',
  },
  {
    name: 'Posteo',
    domains: /^posteo\.[a-z]{2,3}(\.[a-z]{2})?$/,
    mx: /(^|\.)posteo\.de$/,
    hosts: /^posteo\.de$/,
    imap: tls('posteo.de', 993),
    smtp: tls('posteo.de', 465),
    hint: msg(
      'Nutze deine Posteo-Adresse und dein Posteo-Passwort. Ist der zusätzliche Postfachschutz aktiv, sperrt er externe Programme und muss dafür in den Einstellungen angepasst werden.',
    ),
    link: 'https://posteo.de/hilfe/wie-richte-ich-posteo-in-einem-mailprogramm-ein-pop3-imap-und-smtp',
  },
  {
    name: 'Zoho Mail',
    domains: /^zoho(mail)?\.(com|eu|in|com\.au|jp|ca)$/,
    mx: null,
    hosts: /^(imap|smtp)\.zoho\.(com|eu|in|com\.au|jp|ca)$/,
    imap: tls('imap.zoho.{tld}', 993),
    smtp: tls('smtp.zoho.{tld}', 465),
    hint: msg(
      'Aktiviere IMAP in Zoho Mail in den Einstellungen unter „E-Mail-Konten“. Mit Zwei-Faktor-Anmeldung brauchst du ein anwendungsspezifisches Passwort.',
    ),
    link: 'https://www.zoho.com/mail/help/imap-access.html',
  },
  {
    name: 'Zoho Mail',
    domains: null,
    mx: /(^|\.)zoho(mail)?\.(com|eu|in|com\.au|jp|ca)$/,
    hosts: /^(imap|smtp)pro\.zoho\.(com|eu|in|com\.au|jp|ca)$/,
    imap: tls('imappro.zoho.{tld}', 993),
    smtp: tls('smtppro.zoho.{tld}', 465),
    hint: msg(
      'Aktiviere IMAP in Zoho Mail in den Einstellungen unter „E-Mail-Konten“. Mit Zwei-Faktor-Anmeldung brauchst du ein anwendungsspezifisches Passwort. Im kostenlosen Tarif gelten imap.zoho und smtp.zoho statt imappro und smtppro.',
    ),
    link: 'https://www.zoho.com/mail/help/imap-access.html',
  },
  {
    name: 'Fastmail',
    domains: /^(fastmail\.(com|fm|de|co\.uk|net|org|us)|sent\.com|messagingengine\.com)$/,
    mx: /(^|\.)messagingengine\.com$/,
    hosts: /^(imap|smtp)\.(fastmail|messagingengine)\.com$/,
    imap: tls('imap.fastmail.com', 993),
    smtp: tls('smtp.fastmail.com', 465),
    hint: msg('Erstelle in den Fastmail-Einstellungen ein App-Passwort für IMAP und SMTP. Im Basic-Tarif ist der Zugriff nicht enthalten.'),
    link: 'https://www.fastmail.com/help/articles/1500000278342/',
  },
  {
    name: 'Proton Mail',
    domains: /^(proton\.me|protonmail\.(com|ch)|pm\.me)$/,
    mx: /(^|\.)protonmail\.ch$/,
    hosts: /^(127\.0\.0\.1|localhost)$/,
    imap: starttls('127.0.0.1', 1143),
    smtp: starttls('127.0.0.1', 1025),
    hint: msg(
      'Proton Mail ist nur über die Proton Mail Bridge erreichbar, dafür brauchst du einen bezahlten Tarif. Starte die Bridge auf demselben Rechner wie Solva, nimm das Passwort aus der Bridge und erlaube selbstsignierte Zertifikate.',
    ),
    link: 'https://proton.me/support/imap-smtp-and-pop3-setup',
  },
]

export interface KnownServers {
  provider: Provider
  imap: Endpoint
  smtp: Endpoint
}

const suffix = (host: string) => /(?:^|\.)zoho(?:mail)?\.(.+)$/.exec(host)?.[1] ?? 'com'

function fill(provider: Provider, host: string): KnownServers {
  const place = (endpoint: Endpoint): Endpoint => ({
    ...endpoint,
    host: endpoint.host.replace('{mx}', host).replace('{tld}', suffix(host)),
  })
  return { provider, imap: place(provider.imap), smtp: place(provider.smtp) }
}

export function byDomain(domain: string): KnownServers | null {
  const provider = PROVIDERS.find((entry) => entry.domains?.test(domain))
  return provider ? fill(provider, domain) : null
}

export function byMx(exchanges: string[]): KnownServers | null {
  for (const exchange of exchanges) {
    const provider = PROVIDERS.find((entry) => entry.mx?.test(exchange))
    if (provider) return fill(provider, exchange)
  }
  return null
}

export const byHost = (host: string) =>
  PROVIDERS.find((entry) => entry.name !== 'Proton Mail' && entry.hosts.test(host.toLowerCase())) ?? null

export const savesSent = (smtpHost: string) => byHost(smtpHost)?.savesSent === true
