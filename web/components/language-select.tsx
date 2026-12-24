import { LANGUAGES, language, languageIds, t, type Language } from '#shared/text.ts'
import { Languages } from 'lucide-react'
import { Select } from '@/components/ui/select.tsx'
import { switchLanguage } from '@/lib/language.ts'

export const languageOptions = languageIds.map((value) => ({ value, label: LANGUAGES[value].name }))

export const LanguageSwitch = () => (
  <div className="mt-6 flex items-center justify-center gap-2 text-dim [&>svg]:size-4">
    <Languages aria-hidden="true" />
    <Select<Language>
      label={t('Sprache')}
      size="sm"
      className="w-auto border-transparent bg-transparent"
      value={language()}
      onChange={(next) => switchLanguage(next, true)}
      options={languageOptions}
    />
  </div>
)
