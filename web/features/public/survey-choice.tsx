import { t } from '#shared/text.ts'
import type { Survey } from '#shared/types.ts'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { Frown, Smile } from 'lucide-react'

export type Score = NonNullable<Survey['score']>

export const SCORE_LABELS: Record<Score, string> = { good: t('Gut'), bad: t('Nicht gut') }
const FACES: Record<Score, typeof Smile> = { good: Smile, bad: Frown }

export const ScoreChoice = ({
  value,
  onChange,
  labelledBy,
}: {
  value: Score | null
  onChange: (score: Score) => void
  labelledBy: string
}) => (
  <RadioGroup
    value={value}
    onValueChange={(next) => onChange(next as Score)}
    aria-labelledby={labelledBy}
    className="grid grid-cols-2 gap-3"
  >
    {(['good', 'bad'] as const).map((score) => {
      const Face = FACES[score]
      return (
        <Radio.Root
          key={score}
          value={score}
          className="flex flex-col items-center gap-3 rounded-lg border border-line-strong bg-bg px-3 py-6 text-base font-medium text-dim transition-colors duration-150 hover:border-[#4d4d4d] hover:text-fg data-checked:border-fg data-checked:bg-active data-checked:text-fg"
        >
          <Face className="size-8" strokeWidth={1.5} />
          {SCORE_LABELS[score]}
        </Radio.Root>
      )
    })}
  </RadioGroup>
)
