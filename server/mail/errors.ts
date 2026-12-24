import { labels, t } from '../../shared/text.ts'
import type { Security } from '../../shared/types.ts'
import { byHost } from './providers.ts'

export interface MailProblem {
  title: string
  hint: string | null
  certificate: boolean
  permanent: boolean
}

export interface ServerInfo {
  kind: 'imap' | 'smtp'
  host: string
  port: number
  security?: Security
}

interface Loose {
  message?: string
  code?: string
  originalCode?: string
  command?: string
  response?: unknown
  responseCode?: number
  responseText?: string
  serverResponseCode?: string
  authenticationFailed?: boolean
  tlsFailed?: boolean
  mailboxMissing?: boolean
  timeoutType?: string
  reason?: string
  path?: string
  recipient?: string
  rejected?: string[]
  cert?: { subjectaltname?: string }
}

export interface ServerReply {
  code: number
  status: string
  text: string
  command?: string
  recipient?: string
}

const problem = (title: string, hint: string | null, permanent = false, certificate = false): MailProblem => ({
  title,
  hint,
  permanent,
  certificate,
})

const quote = (text: string) => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat ? ` ${t('Antwort des Servers: „{text}“', { text: flat.length > 220 ? `${flat.slice(0, 219)}…` : flat })}` : ''
}

export const problemText = ({ title, hint }: MailProblem) => (hint ? `${title}. ${hint}` : `${title}.`)

const PORTS = labels({
  imap: 'Port 993 braucht TLS, Port 143 braucht STARTTLS.',
  smtp: 'Port 465 braucht TLS, Port 587 braucht STARTTLS.',
})

function certificateProblem(code: string, error: Loose, host: string): MailProblem | null {
  switch (code) {
    case 'DEPTH_ZERO_SELF_SIGNED_CERT':
    case 'SELF_SIGNED_CERT_IN_CHAIN':
      return problem(
        t('Zertifikat ist selbst ausgestellt'),
        t('Niemand hat das Zertifikat von {host} bestätigt. Ist das dein eigener Server, erlaube selbstsignierte Zertifikate.', { host }),
        true,
        true,
      )
    case 'CERT_HAS_EXPIRED':
      return problem(t('Zertifikat ist abgelaufen'), t('Der Betreiber von {host} muss das Zertifikat erneuern.', { host }), false, true)
    case 'CERT_NOT_YET_VALID':
      return problem(t('Zertifikat ist noch nicht gültig'), t('Prüfe Datum und Uhrzeit auf dem Rechner, auf dem Solva läuft.'), false, true)
    case 'ERR_TLS_CERT_ALTNAME_INVALID': {
      const names = [...(error.cert?.subjectaltname ?? '').matchAll(/DNS:([^\s,]+)/g)].map((match) => match[1]!)
      const usable = names.filter((name) => !name.startsWith('*')).slice(0, 3)
      const known = names.slice(0, 3).join(', ')
      return problem(
        t('Zertifikat gehört zu einem anderen Servernamen'),
        usable.length
          ? t('Es gilt für {join}, nicht für {host}. Trage diesen Namen als Server ein.', { join: usable.join(', '), host })
          : known
            ? t('Es gilt für {known}, nicht für {host}. Frag deinen Anbieter nach dem richtigen Servernamen.', { known, host })
            : t('Es gilt nicht für {host}. Frag deinen Anbieter nach dem richtigen Servernamen.', { host }),
        true,
        true,
      )
    }
    case 'UNABLE_TO_VERIFY_LEAF_SIGNATURE':
    case 'UNABLE_TO_GET_ISSUER_CERT':
    case 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY':
      return problem(
        t('Zertifikat lässt sich nicht prüfen'),
        t(
          '{host} schickt eine unvollständige Zertifikatskette. Der Betreiber muss das Zwischenzertifikat ergänzen. Vertraust du dem Server, erlaube selbstsignierte Zertifikate.',
          { host },
        ),
        true,
        true,
      )
  }
  if (/^CERT_|HOSTNAME_MISMATCH/.test(code)) {
    return problem(t('Zertifikat ist ungültig'), t('Das Zertifikat von {host} wurde abgelehnt ({code}).', { host, code }), true, true)
  }
  return null
}

function loginProblem(error: Loose, reply: string, host: string): MailProblem {
  const provider = byHost(host)
  const code = error.serverResponseCode ?? ''
  if (/no password configured|missing credentials|configure the login/i.test(error.message ?? '')) {
    return problem(t('Passwort fehlt'), t('Trage das Passwort für dieses Postfach ein.'), true)
  }
  if (
    /PRIVACYREQUIRED/.test(code) ||
    /login is disabled|starttls|encryption required|must issue|5\.7\.11/i.test(`${error.message} ${reply}`)
  ) {
    return problem(t('Server verlangt Verschlüsselung'), t('Stelle die Verbindung auf TLS oder STARTTLS um.'), true)
  }
  if (/application-specific|app(lication)?[- ]password|5\.7\.9/i.test(reply)) {
    return problem(
      t('App-Passwort nötig'),
      (provider && t(provider.hint)) ?? t('Erstelle beim Anbieter ein App-Passwort und trage es hier ein.'),
      true,
    )
  }
  if (provider?.blocked) return problem(t('Anbieter lehnt Passwörter ab'), t(provider.hint), true)
  const temporary = Boolean(error.responseCode && error.responseCode < 500)
  if (temporary || /UNAVAILABLE|INUSE|LIMIT/.test(code) || /temporar|try again|too many|später/i.test(reply)) {
    return problem(
      t('Anmeldung gerade nicht möglich'),
      t('{host} nimmt im Moment keine Anmeldung an.{reply}', { host, reply: quote(reply) }),
    )
  }
  if (/disabled|not enabled|not allowed|deaktiviert|not permitted/i.test(reply)) {
    return problem(
      t('Zugriff ist abgeschaltet'),
      (provider && t(provider.hint)) ??
        t('Schalte IMAP und SMTP in den Einstellungen deines Anbieters frei.{reply}', { reply: quote(reply) }),
      true,
    )
  }
  return problem(
    t('Anmeldung abgelehnt'),
    (provider && t(provider.hint)) ??
      t(
        'Benutzername oder Passwort stimmt nicht. Manche Anbieter verlangen ein App-Passwort oder eine Freischaltung von IMAP in den Einstellungen.',
      ),
    true,
  )
}

export const statusOf = (text: string) => /\b([245]\.\d{1,3}\.\d{1,3})\b/.exec(text)?.[1] ?? ''

export function replyProblem({ code, status, text, command = '', recipient = '' }: ServerReply): MailProblem {
  const lasting = code ? code >= 500 : status.startsWith('5')
  const has = (pattern: RegExp) => pattern.test(text)
  const is = (...values: string[]) => values.some((value) => status.slice(2) === value)
  const answer = quote(text)
  if (
    is('4.5') ||
    is('7.28') ||
    has(
      /(sending|send|message|rate|hourly|daily|recipient)s? (limit|quota)|limit (exceeded|reached|überschritten)|too many (messages|recipients|connections|e?mails|requests)|throttl|versandlimit/i,
    )
  ) {
    return problem(
      t('Versandlimit erreicht'),
      t('Dein Anbieter nimmt gerade keine weiteren Mails an. Warte etwas oder erhöhe das Limit beim Anbieter.') + answer,
    )
  }
  if (is('3.4', '2.3') || has(/too (large|big)|size (larger|exceeds|limit)|exceeds.{0,30}size|zu gro(ß|ss)/i)) {
    return problem(
      t('Nachricht ist zu groß'),
      t('Der Server nimmt Mails dieser Größe nicht an. Verkleinere die Anhänge oder schicke stattdessen einen Link.') + answer,
      true,
    )
  }
  if (
    is('2.2') ||
    code === 552 ||
    has(/mailbox (is )?full|over ?quota|quota exceeded|insufficient (system )?storage|postfach.{0,20}voll/i)
  ) {
    return problem(
      t('Postfach des Empfängers ist voll'),
      t('{recipient} kann im Moment keine Mails annehmen.', { recipient: recipient || t('Der Empfänger') }) + answer,
      lasting,
    )
  }
  if (has(/relay/i)) {
    return problem(
      t('Server leitet diese Mail nicht weiter'),
      t('Er verschickt nur für angemeldete Benutzer und eigene Adressen. Prüfe SMTP-Benutzer, Port und Absenderadresse.{answer}', {
        answer,
      }),
      true,
    )
  }
  if (
    lasting &&
    (command === 'MAIL FROM' ||
      is('1.7', '1.8') ||
      has(/sender (address )?(rejected|denied|not allowed)|not owned by user|send ?as|sender.{0,30}not (allowed|authorized)/i))
  ) {
    return problem(
      t('Absenderadresse abgelehnt'),
      t('Mit diesem SMTP-Konto darfst du unter dieser Adresse nicht senden. Nutze die Zugangsdaten, die zur Adresse gehören.{answer}', {
        answer,
      }),
      true,
    )
  }
  if (is('1.2')) {
    return problem(
      t('Domain des Empfängers gibt es nicht'),
      (recipient ? t('Prüfe die Schreibweise von {recipient}.', { recipient }) : t('Prüfe die Schreibweise.')) + answer,
      lasting,
    )
  }
  if (
    is('1.0', '1.1', '1.3', '1.6', '1.10') ||
    has(
      /user unknown|unknown user|no such (user|mailbox)|does not exist|doesn't exist|invalid recipient|user not found|mailbox (unavailable|not found)|unbekannter (empfänger|benutzer)/i,
    )
  ) {
    return problem(
      t('Empfänger abgelehnt'),
      t('Die Adresse{value} gibt es laut Server nicht. Prüfe die Schreibweise.{answer}', {
        value: recipient ? ` ${recipient}` : '',
        answer,
      }),
      lasting,
    )
  }
  if (!lasting && has(/greylist|graylist|try again|later|temporar|deferred/i)) {
    return problem(
      t('Server bittet um einen späteren Versuch'),
      t('Das ist oft ein normaler Spamschutz und löst sich von selbst.') + answer,
    )
  }
  if (
    lasting &&
    (is('7.1', '7.23', '7.25', '7.26', '7.27') ||
      has(/spam|blocked|black ?list|block ?list|reputation|policy|dmarc|\bspf\b|dkim|unsolicited/i))
  ) {
    return problem(
      t('Mail wurde als unerwünscht abgelehnt'),
      t('Prüfe SPF, DKIM und DMARC deiner Domain und den Inhalt der Nachricht.') + answer,
      true,
    )
  }
  if (is('4.1', '4.2', '4.3', '4.4', '4.6', '4.7') || has(/timed out|connection (refused|timed)|unreachable|no route/i)) {
    return problem(t('Mailserver des Empfängers ist nicht erreichbar'), t('Die Mail konnte nicht übergeben werden.') + answer, lasting)
  }
  if (command === 'RCPT TO') {
    return problem(
      t('Empfänger abgelehnt'),
      t('Der Server nimmt keine Mails für {recipient} an.', { recipient: recipient || t('diese Adresse') }) + answer,
      lasting,
    )
  }
  return lasting
    ? problem(t('Server lehnt die Mail ab'), answer.trim() || null, true)
    : problem(t('Server nimmt die Mail gerade nicht an'), answer.trim() || null)
}

export function describeError(error: unknown, server?: ServerInfo): MailProblem {
  const loose = (typeof error === 'object' && error !== null ? error : { message: String(error) }) as Loose
  const code = loose.originalCode ?? loose.code ?? ''
  const kind = server?.kind ?? 'imap'
  const host = server?.host || t('der Server')
  const port = server?.port ?? 0
  const message = loose.message ?? ''
  const reply = loose.responseText ?? (typeof loose.response === 'string' ? loose.response : '')
  const phase = loose.timeoutType ?? code

  if (code === 'SECRET_LOST') {
    return problem(
      t('Gespeichertes Passwort ist unlesbar'),
      t('Der Schlüssel des Servers hat sich geändert. Gib das Passwort in den Zugangsdaten neu ein.'),
      true,
    )
  }
  if (/^(ENOSPC|EDQUOT)$/.test(code) || /database or disk is full/i.test(message)) {
    return problem(t('Kein Speicherplatz mehr'), t('Schaffe Platz auf dem Rechner, auf dem Solva läuft. Danach geht es von selbst weiter.'))
  }
  const certificate = certificateProblem(code, loose, host)
  if (certificate) return certificate
  if (loose.authenticationFailed || loose.code === 'EAUTH') return loginProblem(loose, reply, host)

  if (/WRONG_VERSION_NUMBER|PACKET_LENGTH_TOO_LONG|RECORD_LAYER|HTTP_REQUEST/.test(code)) {
    return problem(
      t('Verschlüsselung passt nicht zum Port'),
      t('Port {port} spricht kein direktes TLS. {kind}', { port, kind: PORTS[kind] }),
      true,
    )
  }
  if (/UNSUPPORTED_PROTOCOL|PROTOCOL_VERSION|NO_PROTOCOLS|HANDSHAKE_FAILURE|KEY_TOO_SMALL|LEGACY_/.test(code)) {
    return problem(
      t('Server nutzt veraltete Verschlüsselung'),
      t('{host} beherrscht kein aktuelles TLS (mindestens 1.2). Der Betreiber muss den Server aktualisieren.', { host }),
      true,
    )
  }
  if (/does not support STARTTLS|not support required STARTTLS/i.test(message) || loose.command === 'STARTTLS') {
    return problem(t('Server bietet kein STARTTLS an'), t('Wähle TLS. {kind}', { kind: PORTS[kind] }), true)
  }
  if (phase === 'GREETING_TIMEOUT') {
    return server?.security === 'tls'
      ? problem(t('Server meldet sich nicht'), t('{host} nimmt die Verbindung an, antwortet aber nicht. Prüfe den Port.', { host }))
      : problem(t('Server meldet sich nicht'), t('Vermutlich passt die Verschlüsselung nicht zum Port. {kind}', { kind: PORTS[kind] }))
  }
  if (loose.code === 'EPROTOCOL' && /^(\* |SSH-|HTTP\/|\+OK)/.test(reply)) {
    return problem(
      t('Falscher Dienst auf diesem Port'),
      t('Auf Port {port} von {host} läuft kein {service}.', { port, host, service: kind.toUpperCase() }) + ` ${PORTS[kind]}`,
      true,
    )
  }

  if (/^(ENOTFOUND|ENODATA|ENONAME)$/.test(code)) {
    return problem(t('Server nicht gefunden'), t('Unter dem Namen {host} gibt es keinen Server. Prüfe die Schreibweise.', { host }))
  }
  if (/^(EAI_|ESERVFAIL|EREFUSED|EDNS|ETIMEOUT_DNS)/.test(code)) {
    return problem(
      t('Namensauflösung klappt gerade nicht'),
      t('Der Rechner, auf dem Solva läuft, kann {host} nicht nachschlagen. Prüfe seine Internetverbindung.', { host }),
    )
  }
  if (code === 'ECONNREFUSED') {
    return problem(
      t('Port {port} ist geschlossen', { port }),
      t('{host} nimmt dort keine Verbindung an. {kind}', { host, kind: PORTS[kind] }),
    )
  }
  if (/^(ETIMEDOUT|CONNECT_TIMEOUT)$/.test(phase)) {
    return problem(
      t('Zeitüberschreitung beim Verbinden'),
      t('{host} antwortet auf Port {port} nicht. Prüfe Server, Port und Firewall. Manche Hoster sperren ausgehende Mail-Ports.', {
        host,
        port,
      }),
    )
  }
  if (/^(EHOSTUNREACH|ENETUNREACH|ENETDOWN|EHOSTDOWN|EADDRNOTAVAIL)$/.test(code)) {
    return problem(
      t('Server nicht erreichbar'),
      t('Es gibt gerade keinen Weg zu {host}. Prüfe die Internetverbindung des Rechners, auf dem Solva läuft.', { host }),
    )
  }

  if (loose.mailboxMissing || /NONEXISTENT|TRYCREATE/.test(loose.serverResponseCode ?? '')) {
    return problem(
      t('Ordner nicht gefunden'),
      loose.path
        ? t('Den Ordner „{path}“ gibt es in diesem Postfach nicht. Wähle in den Einstellungen einen anderen.', { path: loose.path })
        : t('Den Ordner gibt es in diesem Postfach nicht. Wähle in den Einstellungen einen anderen.'),
      true,
    )
  }
  if (loose.serverResponseCode === 'OVERQUOTA') {
    return problem(t('Dein Postfach ist voll'), t('Lösche alte Mails oder vergrößere den Speicher beim Anbieter.'))
  }
  if (/APPENDLIMIT|TOOBIG/.test(loose.serverResponseCode ?? '')) {
    return problem(t('Nachricht ist zu groß'), t('Der Server nimmt Mails dieser Größe nicht an.'), true)
  }
  if (code === 'ETHROTTLE') {
    return problem(t('Anbieter drosselt die Verbindung'), t('Solva wartet etwas und versucht es dann erneut.'))
  }

  if (/size larger than allowed/i.test(message)) return replyProblem({ code: 552, status: '5.3.4', text: '' })
  if (loose.responseCode) {
    return replyProblem({
      code: loose.responseCode,
      status: statusOf(reply),
      text: reply,
      command: loose.command,
      recipient: loose.recipient ?? loose.rejected?.join(', '),
    })
  }
  if (loose.code === 'EENVELOPE') {
    return problem(t('Empfänger fehlt oder ist ungültig'), t('Prüfe die Adressen in An, CC und BCC.'), true)
  }
  if (loose.reason && !loose.reason.includes('SSL')) {
    return problem(t('Server hat die Verbindung beendet'), quote(loose.reason).trim())
  }
  if (
    /^(ECONNRESET|EPIPE|ECONNECTION|ECONNABORTED|ESOCKET|ETIMEOUT|SOCKET_TIMEOUT|UPGRADE_TIMEOUT|ERR_STREAM|NoConnection|EConnectionClosed|StateLogout|ClosedAfterConnect)/.test(
      phase,
    )
  ) {
    return problem(t('Verbindung abgebrochen'), t('{host} hat die Verbindung unerwartet beendet.', { host }))
  }
  if (reply) return problem(t('Server meldet einen Fehler'), quote(reply).trim())
  return problem(t('Unerwarteter Fehler'), message ? message.replace(/\s+/g, ' ').slice(0, 300) : null)
}
