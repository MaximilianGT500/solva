export const team = [
  { name: 'Emily Hartmann', email: 'emily@example.com', role: 'owner', away: false },
  { name: 'Mia Sommer', email: 'mia@example.com', role: 'admin', away: false },
  { name: 'Lea Brandt', email: 'lea@example.com', role: 'agent', away: false },
  { name: 'Emi Sato', email: 'emi@example.com', role: 'agent', away: true },
] as const

export const boxes = [
  { name: 'Support', email: 'support@example.com' },
  { name: 'Rechnung', email: 'rechnung@example.com' },
  { name: 'Vertrieb', email: 'vertrieb@example.com' },
] as const

export const organizations = [
  {
    name: 'Studio Pixelhof',
    domain: 'pixelhof.example',
    notes: 'Agentur mit 40 Kundenseiten, Ansprechpartnerin Lea Winkler. Rahmenvertrag bis Ende 2027.',
  },
  { name: 'Buchhandlung Seitenwind', domain: 'seitenwind.example', notes: '' },
  { name: 'Kanzlei Dreiklang', domain: 'dreiklang.example', notes: 'Sehr sensibel bei Ausfällen. Bei Störungen immer anrufen.' },
  { name: 'Rösterei Nachtschicht', domain: 'nachtschicht.example', notes: '' },
  { name: 'Fahrradwerk Elbe', domain: 'fahrradwerk.example', notes: '' },
  { name: 'Verlag Papierboot', domain: 'papierboot.example', notes: '' },
  { name: 'Praxis am Stadtgarten', domain: 'stadtgarten.example', notes: 'Umzug der Webseite geplant für Januar.' },
  { name: 'Tischlerei Astwerk', domain: 'astwerk.example', notes: '' },
  { name: 'Musikschule Taktvoll', domain: 'taktvoll.example', notes: '' },
  { name: 'Keramik Tonart', domain: 'tonart.example', notes: '' },
  { name: 'Gärtnerei Moosgrün', domain: 'moosgruen.example', notes: '' },
  { name: 'Atelier Morgentau', domain: 'morgentau.example', notes: '' },
]

const surnames = [
  'Winkler',
  'Krüger',
  'Vogt',
  'Tanaka',
  'Albrecht',
  'Nowak',
  'Berger',
  'Kowalski',
  'Lindner',
  'Yılmaz',
  'Petersen',
  'Weiß',
  'Larsen',
  'Jansen',
  'Roth',
  'Schubert',
  'Kaya',
  'Engel',
  'Hansen',
  'Böhm',
  'Dietrich',
  'Ziegler',
  'Arslan',
  'Haas',
  'Keller',
  'Fuchs',
  'Conrad',
  'Decker',
  'Busch',
  'Pohl',
  'Sauer',
  'Ito',
  'Moreau',
  'Santos',
  'Horvat',
  'Marx',
  'Seidel',
  'Urban',
  'Wendt',
  'Zimmer',
  'Adler',
  'Baumann',
  'Novák',
  'Ebert',
  'Franke',
  'Graf',
  'Hempel',
  'Iversen',
  'Jung',
  'Kern',
  'Lorenz',
  'Maurer',
  'Naumann',
  'Otto',
  'Paulsen',
  'Reuter',
  'Rossi',
  'Nakamura',
  'Thoma',
  'Ferreira',
]

const firstNames = ['Lea', 'Mia', 'Emily', 'Emi']

const given: Record<string, string> = {
  Nowak: 'Emily',
  Petersen: 'Lea',
  Weiß: 'Mia',
  Roth: 'Lea',
  Schubert: 'Mia',
  Kaya: 'Emily',
  Hansen: 'Emi',
}

const firms: Record<string, number> = {
  Winkler: 0,
  Vogt: 1,
  Weiß: 2,
  Berger: 3,
  Hansen: 4,
  Engel: 5,
  Keller: 6,
  Fuchs: 7,
  Böhm: 8,
  Haas: 0,
  Roth: 9,
  Lindner: 10,
  Petersen: 11,
  Kaya: 3,
  Pohl: 1,
  Marx: 2,
  Graf: 5,
  Jung: 7,
  Otto: 8,
  Seidel: 4,
}

const plain = (name: string) =>
  name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[^a-z]/g, '')

export const customers = surnames.map((surname, index) => {
  const first = given[surname] ?? firstNames[index % firstNames.length]!
  const firm = firms[surname]
  const domain = firm === undefined ? 'example.org' : organizations[firm]!.domain
  return { name: `${first} ${surname}`, email: `${first.toLowerCase()}.${plain(surname)}@${domain}`, firm: firm ?? null }
})

export const customer = (surname: string) => {
  const index = surnames.indexOf(surname)
  if (index < 0) throw new Error(`Unbekannter Demo-Kunde ${surname}`)
  return index
}
