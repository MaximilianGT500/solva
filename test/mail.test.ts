import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { simpleParser } from 'mailparser'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../server/db/index.ts'
import type { MailboxRow, MessageRow } from '../server/db/rows.ts'
import { sqlite } from '../server/db/sqlite.ts'
import { storage } from '../server/lib/storage.ts'
import { composeMessage, composeSystem } from '../server/mail/compose.ts'
import { discover, readAutoconfig, type Network } from '../server/mail/discover.ts'
import { describeError, replyProblem, type ServerInfo } from '../server/mail/errors.ts'
import { cleanIncoming, cleanOutgoing, cleanText, htmlToText } from '../server/mail/html.ts'
import { parseMail, UNKNOWN_SENDER } from '../server/mail/parse.ts'
import { byDomain, byMx, savesSent } from '../server/mail/providers.ts'
import { forgetSettings, saveSettings } from '../server/services/settings.ts'

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const crlf = (text: string) => Buffer.from(text.replace(/\r?\n/g, '\r\n'))
const directory = mkdtempSync(join(tmpdir(), 'solva-mail-'))

beforeAll(() => storage.use(directory))
afterAll(() => rmSync(directory, { recursive: true, force: true }))

const HEAD = `From: Mia Sommer <mia@example.com>
To: Support <support@example.com>
Subject: Re: Termin [#1042]
Date: Tue, 22 Dec 2026 15:00:00 +0100
Message-ID: <antwort@example.com>
In-Reply-To: <solva.1042.abc@example.com>
References: <anfang@example.com> <solva.1042.abc@example.com>
MIME-Version: 1.0`

const htmlMail = (html: string, head = HEAD) => crlf(`${head}\nContent-Type: text/html; charset=utf-8\n\n${html}`)
const textMail = (text: string, head = HEAD) => crlf(`${head}\nContent-Type: text/plain; charset=utf-8\n\n${text}`)
const read = async (source: Buffer) => (await parseMail(source)).mail

const CLIENTS: Record<string, string> = {
  Gmail: `<div dir="ltr">Das klappt.</div><br><div class="gmail_quote gmail_quote_container"><div dir="ltr" class="gmail_attr">Am Di., 22. Dez. 2026 um 14:05&nbsp;Uhr schrieb Emily Hartmann &lt;<a href="mailto:support@example.com">support@example.com</a>&gt;:<br></div><blockquote class="gmail_quote"><div>Passt morgen?</div></blockquote></div>`,
  Outlook: `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style><!-- p.MsoNormal {margin:0cm;} --></style><!--[if gte mso 9]><xml><o:x/></xml><![endif]--></head><body lang=DE><div class=WordSection1><p class=MsoNormal>Das klappt.<o:p></o:p></p><p class=MsoNormal><o:p>&nbsp;</o:p></p><div><div style='border:none;border-top:solid #E1E1E1 1.0pt;padding:3.0pt 0cm 0cm 0cm'><p class=MsoNormal><b>Von:</b> Emily Hartmann &lt;support@example.com&gt;<br><b>Gesendet:</b> Dienstag, 22. Dezember 2026 14:05<br><b>An:</b> Mia Sommer<br><b>Betreff:</b> Termin<o:p></o:p></p></div></div><p>Passt morgen?</p></div></body></html>`,
  'Outlook im Web': `<div class="elementToProof">Das klappt.</div><div id="appendonsend"></div><hr><div id="divRplyFwdMsg" dir="ltr"><b>Von:</b> Emily Hartmann<br><b>Gesendet:</b> Dienstag, 22. Dezember 2026 14:05<br><b>An:</b> Mia Sommer<br><b>Betreff:</b> Termin</div><div>Passt morgen?</div>`,
  'Apple Mail': `<html><body style="overflow-wrap: break-word;">Das klappt.<br><div><br><blockquote type="cite"><div>Am 22.12.2026 um 14:05 schrieb Emily Hartmann &lt;support@example.com&gt;:</div><br class="Apple-interchange-newline"><div>Passt morgen?</div></blockquote></div><br></body></html>`,
  Thunderbird: `<html><body><p>Das klappt.</p><div class="moz-cite-prefix">Am 22.12.26 um 14:05 schrieb Emily Hartmann:<br></div><blockquote type="cite" cite="mid:a@example.com"><p>Passt morgen?</p></blockquote><pre class="moz-signature" cols="72">-- \nMia Sommer</pre></body></html>`,
  GMX: `<html><body><div style="font-family: Verdana"><div>Das klappt.</div><div>&nbsp;<div style="margin: 10.0px;border-left: 2.0px solid rgb(195,217,229);" name="quote"><div><b>Gesendet:</b>&nbsp;Dienstag, 22. Dezember 2026 um 14:05 Uhr<br/><b>Von:</b>&nbsp;&quot;Emily Hartmann&quot; &lt;support@example.com&gt;<br/><b>An:</b>&nbsp;mia@example.com<br/><b>Betreff:</b>&nbsp;Termin</div><div name="quoted-content"><p>Passt morgen?</p></div></div></div></div></body></html>`,
  'GMX neu': `<html><head></head><body><div style="font-family: Verdana, sans-serif; font-size: 12px"><div>Das klappt.</div><div id="sub-body-container" style="margin: 10.0px 5.0px 5.0px 0px"><div style="margin: 0 0 10.0px 0;"><div style="padding-bottom: 5.0px"><strong>Gesendet: </strong>Dienstag, 22. Dezember 2026 um 14:05</div><div style="padding-bottom: 5.0px"><strong>Von: </strong>"Emily Hartmann" &lt;support@example.com&gt;</div><div style="padding-bottom: 5.0px"><strong>An: </strong>mia@example.com</div><div style="padding-bottom: 5.0px"><strong>Betreff: </strong>Re: Termin</div></div><p>Passt morgen?</p></div></div></body></html>`,
}

describe('Mails lesen', () => {
  it.each(Object.entries(CLIENTS))('trennt bei %s Antwort und Zitat', async (_name, html) => {
    const mail = await read(htmlMail(html))
    expect(mail.text).toBe('Das klappt.')
    expect(mail.html).not.toContain('Passt morgen?')
    expect(mail.quoted).toContain('Passt morgen?')
  })

  it('liest Kopfzeilen, Verlauf und Datum', async () => {
    const mail = await read(
      textMail('Das klappt.\n\nAm 22.12.2026 um 14:05 schrieb Emily Hartmann <support@example.com>:\n> Passt morgen?'),
    )
    expect(mail).toMatchObject({
      messageId: '<antwort@example.com>',
      inReplyTo: '<solva.1042.abc@example.com>',
      references: ['<anfang@example.com>', '<solva.1042.abc@example.com>'],
      from: { name: 'Mia Sommer', email: 'mia@example.com' },
      to: [{ name: 'Support', email: 'support@example.com' }],
      subject: 'Re: Termin [#1042]',
      date: Date.UTC(2026, 11, 22, 14),
      text: 'Das klappt.',
      automatic: false,
      bulk: false,
      spam: false,
    })
    expect(mail.quoted).toContain('Passt morgen?')
    expect(mail.headers).toContain('Message-ID: <antwort@example.com>')
  })

  it('zeigt weitergeleitete Mails vollständig', async () => {
    const mail = await read(htmlMail(CLIENTS.Outlook!, HEAD.replace('Re: Termin', 'WG: Termin')))
    expect(mail.html).toContain('Das klappt.')
    expect(mail.html).toContain('Passt morgen?')
    expect(mail.quoted).toBeNull()
  })

  it('bindet benutzte Bilder ein und lässt andere als Anhang stehen', async () => {
    const source = crlf(`${HEAD}
Content-Type: multipart/related; boundary="r"

--r
Content-Type: text/html; charset=utf-8

<p>Foto: <img src="cid:foto%40mia" alt="Foto"></p><p><img src="data:image/png;base64,${PNG}"></p>
--r
Content-Type: image/png; name="foto.png"
Content-ID: <foto@mia>
Content-Transfer-Encoding: base64

${PNG}
--r
Content-Type: image/png; name="ungenutzt.png"
Content-ID: <rest@mia>
Content-Transfer-Encoding: base64

${PNG}
--r--`)
    const mail = await read(source)
    const [used, unused, lifted] = mail.files
    expect(mail.files.map(({ name, inline }) => [name, inline])).toEqual([
      ['foto.png', true],
      ['ungenutzt.png', false],
      ['Bild.png', true],
    ])
    expect(mail.html).toContain(`src="/api/attachments/${used!.id}"`)
    expect(mail.html).toContain(`src="/api/attachments/${lifted!.id}"`)
    expect(mail.html).not.toContain('data:image')
    expect(Buffer.from(await storage.get(unused!.hash)).toString('base64')).toBe(PNG)
  })

  it.each([
    ['Auto-Submitted: auto-replied', 'automatic'],
    ['X-Autoreply: yes', 'automatic'],
    ['X-Auto-Response-Suppress: All', 'automatic'],
    ['Precedence: auto_reply', 'automatic'],
    ['List-Unsubscribe: <https://example.com/ab>', 'bulk'],
    ['List-Id: <news.example.com>', 'bulk'],
    ['X-Spam-Flag: YES', 'spam'],
    ['X-Priority: 1 (Highest)', 'urgent'],
    ['Importance: high', 'urgent'],
  ] as const)('erkennt „%s“', async (line, flag) => {
    const plain = await read(textMail('Hallo'))
    const marked = await read(textMail('Hallo', `${HEAD}\n${line}`))
    expect(plain[flag]).toBe(false)
    expect(marked[flag]).toBe(true)
  })

  it('nimmt „Auto-Submitted: no“ nicht als Automatik', async () => {
    expect((await read(textMail('Hallo', `${HEAD}\nAuto-Submitted: no`))).automatic).toBe(false)
  })

  const report = (action: string, status: string, code: string) =>
    crlf(`From: Mail Delivery System <MAILER-DAEMON@example.com>
To: support@example.com
Subject: Undelivered Mail Returned to Sender
Message-ID: <dsn@example.com>
MIME-Version: 1.0
Content-Type: multipart/report; report-type=delivery-status; boundary="b"

--b
Content-Type: text/plain

Leider unzustellbar.
--b
Content-Type: message/delivery-status

Reporting-MTA: dns; mx.example.com

Final-Recipient: rfc822; lea@example.org
Action: ${action}
Status: ${status}
Diagnostic-Code: smtp; ${code}

--b
Content-Type: text/rfc822-headers

Subject: Hallo
Message-ID: <solva.1042.xyz@example.com>
--b--`)

  it('erkennt Zustellfehler nach RFC 3464', async () => {
    const { bounce, mail } = await parseMail(report('failed', '5.1.1', '550 5.1.1 User unknown'))
    expect(bounce).toEqual({
      messageId: '<solva.1042.xyz@example.com>',
      recipient: 'lea@example.org',
      reason: 'Empfänger abgelehnt: 550 5.1.1 User unknown',
    })
    expect(mail.automatic).toBe(true)
  })

  it('wertet eine Verzögerung nicht als Fehler', async () => {
    expect((await parseMail(report('delayed', '4.4.1', '451 4.4.1 timed out'))).bounce).toBeNull()
  })

  it('erkennt formlose Zustellfehler an der eigenen Message-ID', async () => {
    const head = 'From: MAILER-DAEMON@example.net\nSubject: failure notice\nReturn-Path: <>'
    const { bounce } = await parseMail(
      textMail('<lea@example.org>:\n550 no such user here\n\n--- Below is a copy\nMessage-ID: <solva.7.q@example.com>', head),
    )
    expect(bounce).toMatchObject({ messageId: '<solva.7.q@example.com>', recipient: 'lea@example.org' })
  })

  it('übersteht kaputte Mails', async () => {
    const samples = [
      Buffer.alloc(0),
      Buffer.from([0, 255, 254, 10, 13, 10, 200]),
      crlf('Subject: nur Kopf'),
      crlf('From: "Mia Sommer\nSubject: offen\n\nText'),
      crlf(`${HEAD}\nContent-Type: multipart/mixed\n\n--x\n\nText`),
      htmlMail('<div>'.repeat(30_000)),
      htmlMail('<img src="cid:a%ZZ"><p>da</p>'),
      crlf(`${HEAD}\n${Array.from({ length: 6000 }, (_, index) => `X-${index}: ${'x'.repeat(50)}`).join('\n')}\n\nText`),
    ]
    for (const sample of samples) {
      const mail = await read(sample)
      expect(mail.messageId).toMatch(/^<.+>$/)
      expect(mail.from.email).toContain('@')
      expect(mail.subject).not.toBe('')
    }
    expect((await read(Buffer.alloc(0))).from.email).toBe(UNKNOWN_SENDER)
  })

  it('leitet fehlende Message-IDs stabil aus dem Inhalt ab', async () => {
    const bare = HEAD.replace(/Message-ID:.*\n/, '')
    const [one, same, other] = await Promise.all([
      read(textMail('Gleich', bare)),
      read(textMail('Gleich', `Received: from b; Tue, 22 Dec 2026 15:01:00 +0100\n${bare}`)),
      read(textMail('Anders', bare)),
    ])
    expect(one.messageId).toBe(same.messageId)
    expect(one.messageId).not.toBe(other.messageId)
  })

  it('rettet falsch oder gar nicht angegebene Zeichensätze', async () => {
    const latin = (head: string) =>
      Buffer.from(`From: Mia M\xfcller <mia@example.com>\r\nSubject: Gr\xfc\xdfe\r\n${head}\r\n\r\nSch\xf6ne Gr\xfc\xdfe`, 'latin1')
    for (const head of ['X-A: b', 'Content-Type: text/plain; charset=quatsch', 'Content-Type: text/plain; charset=utf-8']) {
      const mail = await read(latin(head))
      expect([mail.from.name, mail.subject, mail.text]).toEqual(['Mia Müller', 'Grüße', 'Schöne Grüße'])
    }
  })

  it('kürzt gekappte Mails sichtbar', async () => {
    const { mail } = await parseMail(textMail('Siehe Anhang'), { truncated: true })
    expect(mail.text).toContain('sehr groß')
    expect(mail.text).toContain('Siehe Anhang')
  })
})

describe('HTML säubern', () => {
  it('entfernt Skripte, Ereignisse, gefährliche Links und Zählpixel', () => {
    const { html, remoteImages } = cleanIncoming(
      '<p onclick="x()">Hallo<script>alert(1)</script><img src=x onerror="alert(1)"><a href=" JaVaScRiPt:alert(1)">klick</a>' +
        '<img src="https://example.com/p.gif" width="1" height="1"><img src="https://example.com/bild.png" onload="x()">' +
        '<iframe src="https://example.com"></iframe><svg onload="x()"></svg><style>p{}</style><form action="/x"><input></form></p>',
    )
    expect(html).not.toMatch(/script|onerror|onclick|onload|javascript|iframe|svg|<style|<form|<input|p\.gif/i)
    expect(html).toContain('data-src="https://example.com/bild.png"')
    expect(remoteImages).toBe(1)
  })

  it('hält eigene Sätze nicht für ein Zitat', () => {
    const text = 'Hallo,\n\nam Montag schrieb ich euch schon einmal. Bitte prüft das.\n\nAm 3.12. schrieb ich noch dazu:\nPunkt eins'
    expect(cleanText(text)).toMatchObject({ quoted: null })
    expect(cleanIncoming(`<p>${text.replace(/\n\n/g, '</p><p>')}</p>`).quoted).toBeNull()
  })

  it('zeigt Antworten unter dem Zitat, lässt verschränkte Antworten ganz', () => {
    const intro = '<div class="moz-cite-prefix">Am 22.12.26 um 14:05 schrieb Emily Hartmann:</div>'
    const question = (text: string) => `<blockquote type="cite"><p>${text}</p></blockquote>`
    const below = cleanIncoming(`${intro}${question('Passt morgen?')}<p>Ja.</p>`)
    expect([below.html, below.quoted?.includes('Passt morgen?')]).toEqual(['<p>Ja.</p>', true])
    const mixed = cleanIncoming(`${intro}${question('Farbe?')}<p>Blau.</p>${question('Größe?')}<p>Mittel.</p>`)
    expect(mixed.quoted).toBeNull()
    expect(htmlToText(mixed.html)).toMatch(/> Farbe\?\s+Blau\.\s+> Größe\?\s+Mittel\./)
    expect(cleanText('Am 22.12.2026 schrieb Emily:\n> Farbe?\nBlau.\n> Größe?\nMittel.').quoted).toBeNull()
  })

  it('lässt beim Schreiben nur eigene Bilder und sichere Links zu', () => {
    const html = cleanOutgoing(
      '<p>A<img src="/api/attachments/ab-1"><img src="https://example.com/x.png"><a href="javascript:x">b</a></p><p></p>',
    )
    expect(html).toContain('/api/attachments/ab-1')
    expect(html).not.toMatch(/x\.png|javascript/)
  })
})

describe('Mails schreiben', () => {
  let mailbox: MailboxRow
  let ticketId: number
  let emily: number

  const message = (row: Record<string, unknown>) => {
    const id = db.insert('messages', {
      ticket_id: ticketId,
      type: 'outbound',
      mailbox_id: mailbox.id,
      state: 'queued',
      created_at: Date.now(),
      ...row,
    })
    return db.get<MessageRow>('SELECT * FROM messages WHERE id = ?', id)!
  }
  const compose = async (row: Record<string, unknown>) => {
    const mail = await composeMessage(message(row), mailbox)
    const raw = mail.raw.toString('latin1')
    return { ...mail, text: raw, head: raw.slice(0, raw.indexOf('\r\n\r\n')), parsed: await simpleParser(mail.raw, { keepCidLinks: true }) }
  }
  const MIA = [{ name: 'Mia Sommer', email: 'mia@example.com' }]

  beforeEach(() => {
    db.open(sqlite(':memory:'))
    forgetSettings()
    const now = Date.now()
    emily = db.insert('users', {
      name: 'Emily Hartmann',
      email: 'emily@example.com',
      signature: '<p>Grüße, {{agent.vorname}}</p>',
      created_at: now,
    })
    const id = db.insert('mailboxes', {
      name: 'Support',
      email: 'support@example.com',
      signature: 'Ihr Team von {{postfach.name}}',
      imap_host: 'x',
      imap_port: 993,
      imap_security: 'tls',
      imap_user: 'x',
      imap_secret: '',
      smtp_host: 'x',
      smtp_port: 465,
      smtp_security: 'tls',
      smtp_user: 'x',
      smtp_secret: '',
      created_at: now,
    })
    mailbox = db.get<MailboxRow>('SELECT * FROM mailboxes WHERE id = ?', id)!
    const contact = db.insert('contacts', { name: 'Mia Sommer', email: 'mia@example.com', created_at: now })
    ticketId = db.insert('tickets', {
      subject: 'Rechnung für März 🧾',
      contact_id: contact,
      mailbox_id: id,
      last_message_at: now,
      created_at: now,
      updated_at: now,
    })
  })
  afterAll(() => db.close())

  it('setzt Absender, Betreff und Kopfzeilen', async () => {
    const { parsed, head, messageId } = await compose({
      user_id: emily,
      recipients: MIA,
      html: '<p>Hallo Mia</p>',
      message_id: '<solva.1.a@example.com>',
      in_reply_to: '<frage@example.com>',
      refs: ['<alt@example.com>', '<frage@example.com>'],
    })
    expect(parsed.from?.value).toEqual([{ name: 'Emily Hartmann (Support)', address: 'support@example.com' }])
    expect(parsed.subject).toBe(`Rechnung für März 🧾 [#${ticketId}]`)
    expect(messageId).toBe('<solva.1.a@example.com>')
    expect(parsed.inReplyTo).toBe('<frage@example.com>')
    expect(parsed.references).toEqual(['<alt@example.com>', '<frage@example.com>'])
    expect(parsed.headers.get('x-solva-ticket')).toBe(String(ticketId))
    expect(head).not.toMatch(/auto-submitted/i)
    expect(parsed.text).toContain('Grüße, Emily')
  })

  it('richtet sich nach den Einstellungen für Absender und Ticketnummer', async () => {
    saveSettings({ senderName: 'agent', subjectToken: false })
    const agent = await compose({ user_id: emily, recipients: MIA, html: '<p>x</p>' })
    expect([agent.parsed.from?.value[0]?.name, agent.parsed.subject]).toEqual(['Emily Hartmann', 'Rechnung für März 🧾'])
    saveSettings({ senderName: 'mailbox' })
    expect((await compose({ user_id: emily, recipients: MIA, html: '<p>x</p>' })).parsed.from?.value[0]?.name).toBe('Support')
  })

  it('verrät BCC nirgends', async () => {
    const mail = await compose({
      user_id: emily,
      recipients: MIA,
      cc: [{ name: '', email: 'lea@example.org' }],
      bcc: [{ name: 'Emi', email: 'emi@example.org' }],
      html: '<p>x</p>',
    })
    expect(mail.envelope.to).toEqual(['mia@example.com', 'lea@example.org', 'emi@example.org'])
    expect(mail.text).not.toMatch(/^bcc:|emi@example\.org/im)
  })

  it('zitiert das Gespräch, aber nie Notizen, fremde Gespräche oder offene Nachrichten', async () => {
    const at = Date.now() - 10_000
    message({
      type: 'inbound',
      from_name: 'Mia Sommer',
      from_email: 'mia@example.com',
      recipients: [],
      html: '<p>Kundenfrage</p>',
      state: 'received',
      created_at: at,
    })
    message({ type: 'note', from_email: 'emily@example.com', html: '<p>Interne Notiz</p>', state: 'received', created_at: at + 1 })
    message({
      from_email: 'support@example.com',
      recipients: [{ name: '', email: 'lea@example.org' }],
      html: '<p>Frage an Lieferant</p>',
      state: 'sent',
      created_at: at + 2,
    })
    message({ from_email: 'support@example.com', recipients: MIA, html: '<p>Noch nicht raus</p>', state: 'queued', created_at: at + 3 })
    const { parsed } = await compose({ user_id: emily, recipients: MIA, html: '<p>Antwort</p>' })
    for (const body of [String(parsed.html), parsed.text!]) {
      expect(body).toMatch(/schrieb Mia Sommer:[\s\S]*Kundenfrage/)
      expect(body).not.toMatch(/Interne Notiz|Lieferant|Noch nicht raus/)
    }
    saveSettings({ quoteHistory: false })
    expect((await compose({ user_id: emily, recipients: MIA, html: '<p>Antwort</p>' })).parsed.text).not.toContain('Kundenfrage')
  })

  it('bettet Bilder ein und hängt Dateien an', async () => {
    const at = Date.now()
    const put = async (id: string, name: string, mime: string, data: Buffer, inline = false) =>
      db.insert('attachments', { id, name, mime, size: data.length, hash: await storage.put(data), inline, created_at: at })
    await put('bild1', 'skizze.png', 'image/png', Buffer.from(PNG, 'base64'), true)
    await put('datei1', 'Übersicht.pdf', 'application/pdf', Buffer.from('%PDF'))
    await put('weg1', 'gelöscht.png', 'image/png', Buffer.from(PNG, 'base64'), true)
    const row = message({ user_id: emily, recipients: MIA, html: '<p><img src="/api/attachments/bild1" alt="Skizze"></p>' })
    db.run('UPDATE attachments SET message_id = ?', row.id)
    const mail = await composeMessage(row, mailbox)
    const parsed = await simpleParser(mail.raw, { keepCidLinks: true })
    expect(parsed.attachments.map((part) => part.filename).sort()).toEqual(['skizze.png', 'Übersicht.pdf'].sort())
    const image = parsed.attachments.find((part) => part.contentType === 'image/png')!
    expect(parsed.html).toContain(`src="cid:${image.cid}"`)
    expect(mail.raw.toString()).not.toContain('/api/attachments')
    db.run("UPDATE attachments SET hash = 'fehlt' WHERE id = 'datei1'")
    await expect(composeMessage(row, mailbox)).rejects.toThrow('„Übersicht.pdf“ fehlt')
  })

  it('kennzeichnet automatische Mails und nimmt nur die Signatur des Postfachs', async () => {
    message({
      type: 'inbound',
      from_email: 'mia@example.com',
      html: '<p>Kundenfrage</p>',
      state: 'received',
      created_at: Date.now() - 1000,
    })
    const { parsed } = await compose({ user_id: emily, automatic: 1, recipients: MIA, html: '<p>Eingang bestätigt</p>' })
    expect(parsed.headers.get('auto-submitted')).toBe('auto-replied')
    expect(parsed.headers.get('x-auto-response-suppress')).toBe('All')
    expect(parsed.from?.value[0]?.name).toBe('Support')
    expect(parsed.text).toContain('Ihr Team von Support')
    expect(parsed.text).not.toMatch(/Emily|Kundenfrage/)
  })

  it('baut Systemmails mit Link', async () => {
    const mail = await composeSystem(mailbox, {
      to: { name: 'Emi', email: 'emi@example.com' },
      subject: 'Einladung',
      html: '<p><a href="https://example.com/t">Annehmen</a></p>',
    })
    const parsed = await simpleParser(mail.raw)
    expect(parsed.text).toContain('https://example.com/t')
    expect(parsed.headers.get('auto-submitted')).toBe('auto-generated')
  })
})

describe('Fehler übersetzen', () => {
  const imap: ServerInfo = { kind: 'imap', host: 'imap.example.com', port: 993, security: 'tls' }
  const smtp: ServerInfo = { kind: 'smtp', host: 'smtp.example.com', port: 465, security: 'tls' }
  const failure = (fields: Record<string, unknown>, message = 'x') => Object.assign(new Error(message), fields)

  it.each([
    [
      'Anmeldung abgelehnt',
      failure({ authenticationFailed: true, serverResponseCode: 'AUTHENTICATIONFAILED', responseText: 'Authentication failed.' }),
      imap,
      true,
    ],
    ['Anmeldung abgelehnt', failure({ code: 'EAUTH', responseCode: 535, response: '535 5.7.8 authentication failed' }), smtp, true],
    [
      'App-Passwort nötig',
      failure({ authenticationFailed: true, responseText: 'Application-specific password required' }),
      { ...imap, host: 'imap.gmail.com' },
      true,
    ],
    [
      'Anmeldung gerade nicht möglich',
      failure({ code: 'EAUTH', responseCode: 454, response: '454 4.7.0 Temporary authentication failure' }),
      smtp,
      false,
    ],
    [
      'Anbieter lehnt Passwörter ab',
      failure({ authenticationFailed: true, responseText: 'LOGIN failed.' }),
      { ...imap, host: 'outlook.office365.com' },
      true,
    ],
    ['Server nicht gefunden', failure({ code: 'EDNS', originalCode: 'ENOTFOUND' }), smtp, false],
    ['Port 993 ist geschlossen', failure({ code: 'ECONNREFUSED' }), imap, false],
    ['Zeitüberschreitung beim Verbinden', failure({ code: 'ETIMEDOUT', timeoutType: 'CONNECT_TIMEOUT' }), smtp, false],
    ['Verschlüsselung passt nicht zum Port', failure({ code: 'ESOCKET', originalCode: 'ERR_SSL_WRONG_VERSION_NUMBER' }), smtp, true],
    ['Server meldet sich nicht', failure({ code: 'GREETING_TIMEOUT' }), { ...imap, security: 'starttls' }, false],
    ['Server bietet kein STARTTLS an', failure({ tlsFailed: true }, 'Server does not support STARTTLS'), imap, true],
    ['Ordner nicht gefunden', failure({ mailboxMissing: true, path: 'Alt' }), imap, true],
    ['Dein Postfach ist voll', failure({ serverResponseCode: 'OVERQUOTA' }), imap, false],
    [
      'Empfänger abgelehnt',
      failure({ code: 'EENVELOPE', command: 'RCPT TO', responseCode: 550, response: '550 5.1.1 User unknown' }),
      smtp,
      true,
    ],
    ['Nachricht ist zu groß', failure({ code: 'EMESSAGE' }, 'Message size larger than allowed 1000'), smtp, true],
    ['Verbindung abgebrochen', failure({ code: 'ECONNRESET' }), imap, false],
  ] as const)('%s', (title, error, server, permanent) => {
    expect(describeError(error, server)).toMatchObject({ title, permanent, certificate: false })
  })

  it.each([
    ['Zertifikat ist selbst ausgestellt', 'DEPTH_ZERO_SELF_SIGNED_CERT'],
    ['Zertifikat ist abgelaufen', 'CERT_HAS_EXPIRED'],
    ['Zertifikat gehört zu einem anderen Servernamen', 'ERR_TLS_CERT_ALTNAME_INVALID'],
  ])('%s', (title, code) => {
    expect(describeError(failure({ code, cert: { subjectaltname: 'DNS:mail.example.net' } }), imap)).toMatchObject({
      title,
      certificate: true,
    })
  })

  it.each([
    ['Versandlimit erreicht', 550, '5.4.5', 'Daily user sending limit exceeded', false],
    ['Postfach des Empfängers ist voll', 452, '4.2.2', 'The mailbox is over quota', false],
    ['Server leitet diese Mail nicht weiter', 554, '5.7.1', 'Relay access denied', true],
    ['Absenderadresse abgelehnt', 553, '5.7.1', 'Sender address rejected: not owned by user', true],
    ['Server bittet um einen späteren Versuch', 450, '4.2.0', 'Greylisted, please try again', false],
    ['Mail wurde als unerwünscht abgelehnt', 554, '5.7.1', 'Message rejected as spam', true],
    ['Nachricht ist zu groß', 552, '5.3.4', 'Message size exceeds limit', true],
    ['Server lehnt die Mail ab', 554, '', 'Nope', true],
  ])('%s (%i %s)', (title, code, status, text, permanent) => {
    expect(replyProblem({ code, status, text })).toMatchObject({ title, permanent })
  })

  it('nennt die Antwort des Servers und niemals ein Passwort', () => {
    const { hint } = describeError(
      failure({
        code: 'EENVELOPE',
        command: 'RCPT TO',
        responseCode: 550,
        response: '550 5.1.1 lea unknown',
        recipient: 'lea@example.org',
      }),
      smtp,
    )
    expect(hint).toContain('lea@example.org')
    expect(hint).toContain('„550 5.1.1 lea unknown“')
  })
})

describe('Server finden', () => {
  const XML = `<?xml version="1.0"?><clientConfig version="1.1"><emailProvider id="example.com"><domain>example.com</domain><displayShortName>Beispiel</displayShortName>
    <incomingServer type="pop3"><hostname>pop.example.com</hostname><port>995</port><socketType>SSL</socketType></incomingServer>
    <incomingServer type="imap"><hostname>imap.example.com</hostname><port>143</port><socketType>STARTTLS</socketType><username>%EMAILLOCALPART%</username></incomingServer>
    <incomingServer type="imap"><hostname>imap.%EMAILDOMAIN%</hostname><port>993</port><socketType>SSL</socketType><username>%EMAILADDRESS%</username><authentication>password-cleartext</authentication></incomingServer>
    <outgoingServer type="smtp"><hostname>smtp.example.com</hostname><port>587</port><socketType>STARTTLS</socketType><username>%EMAILADDRESS%</username></outgoingServer></emailProvider></clientConfig>`
  const network = (parts: Partial<Network>): Network => ({
    mx: () => Promise.reject(new Error('ENOTFOUND')),
    srv: () => Promise.reject(new Error('ENOTFOUND')),
    text: () => Promise.reject(new Error('ENOTFOUND')),
    probe: () => Promise.resolve(null),
    ...parts,
  })

  it('kennt Anbieter an Domain und MX', () => {
    expect(byDomain('gmx.de')?.imap.host).toBe('imap.gmx.net')
    expect(byDomain('zoho.eu')?.imap.host).toBe('imap.zoho.eu')
    expect(byMx(['mail.example.com', 'mxe1.netcup.net'])).toMatchObject({
      imap: { host: 'mxe1.netcup.net' },
      provider: { name: 'netcup Webhosting' },
    })
    expect(byMx(['mx-aol.mail.gm0.yahoodns.net'])?.provider.name).toBe('AOL Mail')
    expect([savesSent('smtp.gmail.com'), savesSent('mail.gmx.net')]).toEqual([true, false])
  })

  it('nennt Microsoft-Konten offen nicht verbindbar', async () => {
    const mx = () => Promise.resolve(['example-com.mail.protection.outlook.com'])
    expect(await discover('mia@outlook.com', network({}))).toMatchObject({ provider: 'Outlook.com', blocked: true })
    expect(await discover('mia@example.com', network({ mx }))).toMatchObject({
      provider: 'Microsoft 365',
      blocked: true,
      source: 'provider',
    })
  })

  it('liest Autoconfig und bevorzugt TLS', async () => {
    expect(readAutoconfig(XML, 'mia@example.com')).toEqual({
      name: 'Beispiel',
      imap: { host: 'imap.example.com', port: 993, security: 'tls', user: 'mia@example.com' },
      smtp: { host: 'smtp.example.com', port: 587, security: 'starttls', user: 'mia@example.com' },
      oauthOnly: false,
    })
    const found = await discover(
      'mia@example.com',
      network({ text: (url) => Promise.resolve(url.startsWith('https://autoconfig.example.com/') ? XML : null) }),
    )
    expect(found).toMatchObject({ source: 'autoconfig', provider: 'Beispiel', imap: { port: 993 }, blocked: false })
    expect(readAutoconfig('<html>kaputt', 'mia@example.com')).toBeNull()
  })

  it('nimmt SRV-Einträge, danach MX, zuletzt einen Verbindungsversuch', async () => {
    const srv: Network['srv'] = (name) =>
      Promise.resolve(
        name.startsWith('_imaps')
          ? [{ host: 'in.example.com', port: 993, priority: 0, weight: 1 }]
          : name.startsWith('_submission.')
            ? [{ host: 'out.example.com', port: 587, priority: 0, weight: 1 }]
            : [],
      )
    expect(await discover('mia@example.com', network({ srv }))).toMatchObject({
      source: 'dns',
      imap: { host: 'in.example.com', security: 'tls' },
      smtp: { host: 'out.example.com', security: 'starttls' },
    })
    expect(await discover('mia@example.com', network({ mx: () => Promise.resolve(['smtpin.rzone.de']) }))).toMatchObject({
      provider: 'STRATO',
      imap: { host: 'imap.strato.de' },
    })
    const probe: Network['probe'] = (endpoint) =>
      Promise.resolve(endpoint.host === 'mail.example.com' && endpoint.security === 'tls' ? endpoint : null)
    expect(await discover('mia@example.com', network({ probe }))).toMatchObject({
      source: 'guess',
      imap: { host: 'mail.example.com', port: 993 },
      smtp: { port: 465 },
    })
  })

  it('gibt bei Unbekanntem und Unsinn sauber auf', async () => {
    expect(await discover('mia@example.com', network({}))).toMatchObject({
      source: 'none',
      imap: null,
      hint: expect.stringContaining('example.com'),
    })
    for (const address of ['', 'mia', 'mia@localhost', 'mia@127.0.0.1', 'mia@[::1]'])
      expect((await discover(address, network({}))).source).toBe('none')
  })
})
