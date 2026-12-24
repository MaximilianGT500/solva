const encoder = new TextEncoder()

const table = Array.from({ length: 256 }, (_, index) => {
  let value = index
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value >>> 0
})

function crc(data: Uint8Array) {
  let value = 0xffffffff
  for (const byte of data) value = table[(value ^ byte) & 255]! ^ (value >>> 8)
  return (value ^ 0xffffffff) >>> 0
}

const word = (value: number) => new Uint8Array([value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255])

function join(parts: Uint8Array[]) {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    output.set(part, offset)
    offset += part.length
  }
  return output
}

function chunk(type: string, data: Uint8Array) {
  const body = join([encoder.encode(type), data])
  return join([word(data.length), body, word(crc(body))])
}

function store(raw: Uint8Array) {
  const parts: Uint8Array[] = [new Uint8Array([0x78, 0x01])]
  for (let offset = 0; offset < raw.length; offset += 65535) {
    const piece = raw.subarray(offset, offset + 65535)
    const last = offset + 65535 >= raw.length ? 1 : 0
    parts.push(new Uint8Array([last, piece.length & 255, piece.length >>> 8, ~piece.length & 255, (~piece.length >>> 8) & 255]), piece)
  }
  let a = 1
  let b = 0
  for (const byte of raw) {
    a = (a + byte) % 65521
    b = (b + a) % 65521
  }
  parts.push(word(((b << 16) | a) >>> 0))
  return join(parts)
}

type Box = [x: number, y: number, width: number, height: number, color: number]

function picture(width: number, height: number, palette: [number, number, number][], boxes: Box[]) {
  const raw = new Uint8Array((width + 1) * height)
  for (const [left, top, wide, high, color] of boxes) {
    for (let y = Math.max(0, top); y < Math.min(height, top + high); y++) {
      raw.fill(color, y * (width + 1) + 1 + Math.max(0, left), y * (width + 1) + 1 + Math.min(width, left + wide))
    }
  }
  return join([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', join([word(width), word(height), new Uint8Array([8, 3, 0, 0, 0])])),
    chunk('PLTE', new Uint8Array(palette.flat())),
    chunk('IDAT', store(raw)),
    chunk('IEND', new Uint8Array()),
  ])
}

const errorPage = () =>
  picture(
    480,
    300,
    [
      [250, 250, 250],
      [228, 228, 231],
      [161, 161, 170],
      [63, 63, 70],
      [239, 68, 68],
      [255, 255, 255],
      [212, 212, 216],
    ],
    [
      [0, 0, 480, 300, 5],
      [0, 0, 480, 34, 1],
      [14, 13, 9, 9, 4],
      [30, 13, 9, 9, 6],
      [46, 13, 9, 9, 6],
      [78, 9, 320, 16, 0],
      [88, 15, 130, 5, 2],
      [170, 104, 140, 22, 3],
      [140, 146, 200, 8, 2],
      [160, 164, 160, 8, 6],
      [198, 204, 84, 24, 4],
      [212, 213, 56, 6, 5],
    ],
  )

const usage = () =>
  picture(
    420,
    260,
    [
      [255, 255, 255],
      [244, 244, 245],
      [82, 168, 255],
      [255, 178, 36],
      [239, 68, 68],
      [113, 113, 122],
      [228, 228, 231],
    ],
    [
      [0, 0, 420, 260, 0],
      [24, 24, 120, 12, 5],
      [24, 46, 70, 7, 6],
      [24, 78, 372, 22, 1],
      [24, 78, 214, 22, 2],
      [238, 78, 104, 22, 3],
      [342, 78, 50, 22, 4],
      [24, 128, 12, 12, 2],
      [44, 130, 110, 8, 5],
      [330, 130, 66, 8, 6],
      [24, 156, 12, 12, 3],
      [44, 158, 84, 8, 5],
      [330, 158, 66, 8, 6],
      [24, 184, 12, 12, 4],
      [44, 186, 132, 8, 5],
      [330, 186, 66, 8, 6],
    ],
  )

function pdf(lines: string[]) {
  const escape = (value: string) =>
    [...value]
      .map((char) => ('()\\'.includes(char) ? `\\${char}` : char.charCodeAt(0) > 126 ? `\\${char.charCodeAt(0).toString(8)}` : char))
      .join('')
  const text = lines
    .map((line, index) => `BT /F1 ${index ? 11 : 18} Tf 60 ${760 - index * 22 - (index ? 14 : 0)} Td (${escape(line)}) Tj ET`)
    .join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
  ]
  let output = '%PDF-1.4\n'
  const offsets = objects.map((body, index) => {
    const offset = output.length
    output += `${index + 1} 0 obj\n${body}\nendobj\n`
    return offset
  })
  const start = output.length
  output += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`
  output += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`
  return encoder.encode(output)
}

const log = `2026-12-22 03:12:04 [notice] php-fpm: reloading configuration
2026-12-22 03:12:05 [error]  connect() to unix:/run/php/php8.4-fpm.sock failed (2: No such file or directory)
2026-12-22 03:12:05 [error]  upstream: "fastcgi://unix:/run/php/php8.4-fpm.sock:", host: "shop.pixelhof.example"
2026-12-22 03:12:11 [warn]   3 upstream servers temporarily disabled
2026-12-22 03:14:40 [error]  502 GET /kasse HTTP/2.0
2026-12-22 03:14:58 [error]  502 GET / HTTP/2.0
`

export const demoFiles = {
  error: () => ({ name: 'fehlermeldung.png', mime: 'image/png', data: errorPage() }),
  usage: () => ({ name: 'speicherplatz.png', mime: 'image/png', data: usage() }),
  log: () => ({ name: 'nginx-error.log', mime: 'text/plain', data: encoder.encode(log) }),
  statement: () => ({
    name: 'Kontoauszug-November.pdf',
    mime: 'application/pdf',
    data: pdf([
      'Kontoauszug November',
      '03.11.  Polarhafen  RE-2026-1184   -29,90 EUR',
      '03.11.  Polarhafen  RE-2026-1184   -29,90 EUR',
      '',
      'Erfundener Beleg aus der Demo von Solva.',
    ]),
  }),
  plan: () => ({
    name: 'Ablaufplan-Serverumzug.pdf',
    mime: 'application/pdf',
    data: pdf([
      'Ablaufplan Serverumzug',
      'Freitag 20:00   Datenbanken einfrieren',
      'Freitag 21:30   Dateien abgleichen',
      'Samstag 08:00   DNS umstellen',
      'Samstag 10:00   Freigabe durch alle Agenturen',
      '',
      'Erfundener Beleg aus der Demo von Solva.',
    ]),
  }),
  offer: () => ({
    name: 'Angebot-Agenturtarif.pdf',
    mime: 'application/pdf',
    data: pdf([
      'Angebot Agenturtarif',
      '25 Webseiten, taegliche Sicherung, Staging',
      '149,00 EUR im Monat, 12 Monate Laufzeit',
      '',
      'Erfundener Beleg aus der Demo von Solva.',
    ]),
  }),
}

export type DemoFile = keyof typeof demoFiles
