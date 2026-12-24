import { t } from '#shared/text.ts'
import { useQuery } from '@tanstack/react-query'
import { BookOpen } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button.tsx'
import { Picker } from '@/components/ui/picker.tsx'
import { articlesQuery, useBootstrap } from '@/lib/queries.ts'

const escape = (text: string) => text.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!)

export function ArticlePicker({ onPick }: { onPick: (html: string) => void }) {
  const { settings } = useBootstrap()
  const [open, setOpen] = useState(false)
  const { data } = useQuery({ ...articlesQuery, enabled: settings.help.enabled })
  const articles = data?.filter((article) => article.published) ?? []
  if (!settings.help.enabled || !articles.length) return null
  const base = settings.publicUrl || location.origin
  return (
    <Picker
      searchable
      side="top"
      className="w-80"
      open={open}
      onOpenChange={setOpen}
      placeholder={t('Artikel einfügen')}
      value={undefined as string | undefined}
      items={articles.map((article) => ({ value: article.slug, label: article.title, hint: article.category }))}
      onChange={(slug) => {
        const article = articles.find((entry) => entry.slug === slug)
        if (article) onPick(`<a href="${base}/hilfe/${encodeURI(article.slug)}">${escape(article.title)}</a>&nbsp;`)
      }}
      trigger={
        <Button variant="ghost" square aria-label={t('Artikel einfügen')}>
          <BookOpen />
        </Button>
      }
    />
  )
}
