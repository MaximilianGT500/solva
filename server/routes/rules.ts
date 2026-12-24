import { z } from 'zod'
import { CHANNELS, PRIORITIES, STATUSES, TICKET_TYPES } from '../../shared/domain.ts'
import {
  ruleAction,
  ruleField,
  RULE_ACTIONS,
  RULE_EVENTS,
  RULE_FIELDS,
  RULE_OPS,
  type RuleActionId,
  type RuleActionKind,
  type RuleEvent,
  type RuleFieldId,
  type RuleOp,
} from '../../shared/rules.ts'
import { msg, t } from '../../shared/text.ts'
import { body, idParam, notFound, text } from '../lib/http.ts'
import { cleanOutgoing, htmlToText } from '../mail/html.ts'
import { audit } from '../services/audit.ts'
import { listRules, orderRules, previewRule, removeRule, saveRule } from '../services/rules.ts'
import { admins, router } from './context.ts'
import { ids } from './schemas.ts'

export const rules = router()

rules.use(admins)

const keysOf = <T extends string>(list: readonly { id: T }[]) => list.map((entry) => entry.id) as [T, ...T[]]

const CHOICES: Partial<Record<RuleActionKind, readonly string[]>> = {
  status: STATUSES,
  priority: PRIORITIES,
  type: TICKET_TYPES,
  channel: CHANNELS,
}
const REFERENCES = new Set<RuleActionKind>(['user', 'team', 'tag', 'mailbox', 'organization'])
const OPTIONAL = new Set<RuleActionKind>(['user', 'team', 'type', 'organization', 'mailbox'])

function fits(kind: RuleActionKind, value: unknown) {
  if (value === null) return OPTIONAL.has(kind)
  if (CHOICES[kind]) return typeof value === 'string' && CHOICES[kind].includes(value)
  if (REFERENCES.has(kind)) return Number.isInteger(value) && Number(value) > 0
  if (kind === 'hours') return typeof value === 'number' && value > 0 && value <= 24 * 365
  if (kind === 'bool') return typeof value === 'boolean'
  if (kind === 'html') return typeof value === 'string' && htmlToText(value).trim() !== ''
  if (kind === 'notify') return typeof value === 'string' ? value !== '' : Number.isInteger(value)
  return typeof value === 'string' && value.trim() !== ''
}

const condition = z
  .object({
    field: z.enum(keysOf<RuleFieldId>(RULE_FIELDS)),
    op: z.enum(Object.keys(RULE_OPS) as [RuleOp, ...RuleOp[]]),
    value: z.union([z.string().max(500), z.number(), z.boolean()]).nullable(),
  })
  .superRefine((entry, context) => {
    const field = ruleField(entry.field)!
    if (!(field.ops as readonly RuleOp[]).includes(entry.op)) {
      context.addIssue({ code: 'custom', message: t('Dieser Vergleich passt nicht zum Feld.'), path: ['op'] })
    } else if (!fits(field.kind, entry.value)) {
      context.addIssue({ code: 'custom', message: t('Wähle einen Wert für „{label}“.', { label: field.label }), path: ['value'] })
    }
  })

const action = z
  .object({
    type: z.enum(keysOf<RuleActionId>(RULE_ACTIONS)),
    value: z
      .union([z.string().max(100_000), z.number()])
      .nullable()
      .default(null),
  })
  .superRefine((entry, context) => {
    const { kind, label } = ruleAction(entry.type)!
    if (kind !== 'none' && !fits(kind, entry.value)) {
      context.addIssue({ code: 'custom', message: t('Wähle einen Wert für „{label}“.', { label }), path: ['value'] })
    }
  })
  .transform((entry) => {
    const { kind } = ruleAction(entry.type)!
    if (kind === 'none') return { ...entry, value: null }
    return kind === 'html' ? { ...entry, value: cleanOutgoing(String(entry.value)) } : entry
  })

const fields = {
  name: text(100),
  enabled: z.boolean().default(true),
  event: z.enum(keysOf<RuleEvent>(RULE_EVENTS)),
  match: z.enum(['all', 'any']).default('all'),
  conditions: z.array(condition).max(20).default([]),
  actions: z.array(action).max(10).default([]),
}

const timed = (rule: { event: RuleEvent; conditions: unknown[] }) => rule.event !== 'time' || rule.conditions.length > 0
const TIMED = { error: msg('Zeitgesteuerte Regeln brauchen mindestens eine Bedingung.'), path: ['conditions'] }

const schema = z
  .object(fields)
  .refine((rule) => rule.actions.length > 0, { error: msg('Wähle mindestens eine Aktion.'), path: ['actions'] })
  .refine(timed, TIMED)

const find = (id: number) => {
  const rule = listRules().find((entry) => entry.id === id)
  if (!rule) throw notFound(t('Die Regel'))
  return rule
}

rules.get('/', (c) => c.json(listRules()))

rules.post('/', async (c) => {
  const rule = saveRule(null, await body(c, schema))
  audit(c.get('user').id, msg('Regel angelegt'), rule.name)
  return c.json(rule)
})

rules.post('/order', async (c) => {
  orderRules((await body(c, z.object({ ids }))).ids)
  return c.json({ ok: true })
})

rules.post('/preview', async (c) => {
  const input = await body(c, z.object({ ...fields, name: z.string().max(100).default('') }).refine(timed, TIMED))
  return c.json(previewRule(input))
})

rules.patch('/:id', async (c) => {
  const { name, enabled, event, match, conditions, actions } = find(idParam(c))
  const current = { name, enabled, event, match, conditions, actions }
  const input = await body(
    c,
    z.preprocess((patch) => ({ ...current, ...(patch as object) }), schema),
  )
  const rule = saveRule(idParam(c), input)
  audit(c.get('user').id, msg('Regel geändert'), rule.name)
  return c.json(rule)
})

rules.delete('/:id', (c) => {
  const rule = find(idParam(c))
  removeRule(rule.id)
  audit(c.get('user').id, msg('Regel gelöscht'), rule.name)
  return c.json({ ok: true })
})
