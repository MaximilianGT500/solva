import { isPlaceholder } from '#shared/placeholders.ts'
import type { Macro } from '#shared/types.ts'
import { Extension, type Editor, type Range } from '@tiptap/core'
import { Image } from '@tiptap/extension-image'
import { Mention } from '@tiptap/extension-mention'
import { Placeholder } from '@tiptap/extension-placeholder'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { StarterKit } from '@tiptap/starter-kit'
import { Suggestion, type SuggestionProps } from '@tiptap/suggestion'
import { fileUrl } from '@/lib/api.ts'
import { lower } from '@/lib/format.ts'

interface SuggestItem {
  key: string
  label: string
  preview?: string
  apply: (editor: Editor, range: Range) => void
}

export interface SuggestState {
  kind: 'macro' | 'mention'
  items: SuggestItem[]
  index: number
  rect: DOMRect | null
  pick: (item: SuggestItem) => void
}

export interface Hooks {
  macros: () => Macro[]
  mentions: () => { id: number; name: string }[]
  onMacro: (macro: Macro, editor: Editor, range: Range) => void
  onSubmit: (solve: boolean) => boolean
  suggest: () => SuggestState | null
  setSuggest: (state: SuggestState | null) => void
}

function closeness(label: string, query: string) {
  const text = lower(label)
  const wanted = lower(query)
  if (text.startsWith(wanted)) return 0
  if (text.includes(` ${wanted}`)) return 1
  return text.includes(wanted) ? 2 : 3
}

const closest = <T>(entries: T[], label: (entry: T) => string, query: string) =>
  entries
    .map((entry) => ({ entry, rank: closeness(label(entry), query) }))
    .filter(({ rank }) => rank < 3)
    .sort((left, right) => left.rank - right.rank)
    .map(({ entry }) => entry)

const renderer = (kind: SuggestState['kind'], hooks: Hooks) => () => {
  const show = (props: SuggestionProps<SuggestItem, SuggestItem>, index: number) =>
    hooks.setSuggest({ kind, items: props.items, index, rect: props.clientRect?.() ?? null, pick: props.command })
  return {
    onStart: (props: SuggestionProps<SuggestItem, SuggestItem>) => show(props, 0),
    onUpdate: (props: SuggestionProps<SuggestItem, SuggestItem>) => show(props, 0),
    onExit: () => hooks.setSuggest(null),
    onKeyDown: ({ event }: { event: KeyboardEvent }) => {
      const state = hooks.suggest()
      if (!state?.items.length) return false
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const step = event.key === 'ArrowDown' ? 1 : -1
        hooks.setSuggest({ ...state, index: (state.index + step + state.items.length) % state.items.length })
        return true
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        const item = state.items[state.index]
        if (item) state.pick(item)
        return true
      }
      if (event.key === 'Escape') {
        hooks.setSuggest(null)
        return true
      }
      return false
    },
  }
}

const tokens = Extension.create({
  name: 'placeholderTokens',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('placeholderTokens'),
        props: {
          decorations(state) {
            const found: Decoration[] = []
            state.doc.descendants((node, position) => {
              if (!node.isText || !node.text) return
              for (const match of node.text.matchAll(/\{\{\s*([a-zäöü._]+)\s*\}\}/gi)) {
                const from = position + match.index
                const valid = isPlaceholder(match[1]!)
                found.push(
                  Decoration.inline(from, from + match[0].length, {
                    class: valid
                      ? 'rounded bg-blue-soft px-1 py-0.5 text-blue [box-decoration-break:clone]'
                      : 'rounded bg-red-soft px-1 py-0.5 text-red [box-decoration-break:clone]',
                  }),
                )
              }
            })
            return DecorationSet.create(state.doc, found)
          },
        },
      }),
    ]
  },
})

const UploadedImage = Image.extend({
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('img')
      const source = String(node.attrs.src ?? '')
      const id = /^\/api\/attachments\/([\w-]+)$/.exec(source)?.[1]
      dom.src = id ? fileUrl(id) : source
      dom.alt = String(node.attrs.alt ?? '')
      dom.className = 'max-h-80 rounded-md'
      return { dom }
    }
  },
})

const submit = (hooks: Hooks) =>
  Extension.create({
    name: 'submit',
    priority: 1000,
    addKeyboardShortcuts() {
      return {
        'Mod-Enter': () => hooks.onSubmit(false),
        'Mod-Shift-Enter': () => hooks.onSubmit(true),
        Tab: () => false,
      }
    },
  })

const macroMenu = (hooks: Hooks) =>
  Extension.create({
    name: 'macroMenu',
    addProseMirrorPlugins() {
      return [
        Suggestion<SuggestItem, SuggestItem>({
          editor: this.editor,
          char: '/',
          pluginKey: new PluginKey('macroMenu'),
          allow: () => hooks.macros().length > 0,
          items: ({ query }) =>
            closest(hooks.macros(), (macro) => macro.title, query)
              .slice(0, 8)
              .map((macro) => ({
                key: String(macro.id),
                label: macro.title,
                preview: macro.html
                  .replace(/<[^>]+>/g, ' ')
                  .replace(/\s+/g, ' ')
                  .trim(),
                apply: (editor, range) => hooks.onMacro(macro, editor, range),
              })),
          command: ({ editor, range, props }) => props.apply(editor, range),
          render: renderer('macro', hooks),
        }),
      ]
    },
  })

const MentionMark = Mention.extend({
  parseHTML: () => [
    { tag: 'span[data-mention]', getAttrs: (element) => ({ id: element.dataset.mention, label: element.textContent?.replace(/^@/, '') }) },
  ],
}).configure({
  renderHTML: ({ node }) => ['span', { 'data-mention': node.attrs.id as string }, `@${node.attrs.label as string}`],
  renderText: ({ node }) => `@${node.attrs.label as string}`,
  suggestion: { allow: () => false },
})

const mentionMenu = (hooks: Hooks) =>
  Extension.create({
    name: 'mentionMenu',
    addProseMirrorPlugins() {
      return [
        Suggestion<SuggestItem, SuggestItem>({
          editor: this.editor,
          char: '@',
          pluginKey: new PluginKey('mentionMenu'),
          allow: () => hooks.mentions().length > 0,
          items: ({ query }) =>
            closest(hooks.mentions(), (person) => person.name, query)
              .slice(0, 8)
              .map((person) => ({
                key: String(person.id),
                label: person.name,
                apply: (editor, range) =>
                  editor
                    .chain()
                    .focus()
                    .insertContentAt(range, [
                      { type: 'mention', attrs: { id: String(person.id), label: person.name } },
                      { type: 'text', text: ' ' },
                    ])
                    .run(),
              })),
          command: ({ editor, range, props }) => props.apply(editor, range),
          render: renderer('mention', hooks),
        }),
      ]
    },
  })

export const createExtensions = (hooks: Hooks, placeholder: () => string) => [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    link: {
      openOnClick: false,
      autolink: true,
      defaultProtocol: 'https',
      HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer' },
    },
    dropcursor: { color: '#ededed', width: 2 },
    trailingNode: false,
  }),
  Placeholder.configure({ placeholder }),
  UploadedImage,
  tokens,
  submit(hooks),
  MentionMark,
  macroMenu(hooks),
  mentionMenu(hooks),
]

export const tidyPaste = (html: string) =>
  html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(style|script|title|meta|link|xml)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/?(o|w|m|v):[^>]*>/gi, '')
    .replace(/<img[^>]+src="(?!\/api\/attachments\/)[^"]*"[^>]*>/gi, '')
