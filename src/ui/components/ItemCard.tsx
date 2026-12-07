import type { ItemSummary } from '../../core/items';
import { AudioButton } from './AudioButton';
import { Furigana } from './Furigana';
import { PitchLine } from './PitchLine';

const MARK_LABELS: Record<string, string> = {
  'dialect-kansai': 'Kansai dialect',
  'dialect-other': 'regional dialect',
  slang: 'slang',
  'gendered-masculine': 'masculine speech',
  'gendered-feminine': 'feminine speech',
  archaic: 'archaic',
  classical: 'classical',
};

export function Badge({ children, tone = 'stone' }: { children: React.ReactNode; tone?: 'stone' | 'amber' | 'sky' }) {
  const tones = {
    stone: 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300',
    amber: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
    sky: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
  };
  return <span className={`rounded px-2 py-0.5 text-xs ${tones[tone]}`}>{children}</span>;
}

/** Everything taught about an item: shown in lessons, after an answer and in the tough items deck. */
export function ItemCard({ item, furigana = true, extraSentences = [] }: { item: ItemSummary; furigana?: boolean; extraSentences?: ItemSummary['sentences'] }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-6">
        <span lang="ja" className="text-5xl">
          {item.title}
        </span>
        {item.audioRef && <AudioButton audioRef={item.audioRef} label="Hear it" />}
        {item.pitch ? <PitchLine kana={item.pitch.kana} drop={item.pitch.drop} /> : item.reading && <span className="text-xl text-stone-600 dark:text-stone-400">{item.reading}</span>}
      </div>
      <p className="text-lg">{item.meanings.join('; ')}</p>
      <div className="flex flex-wrap gap-2">
        {item.politeness.map((p) => (
          <Badge key={p} tone="sky">
            {p}
          </Badge>
        ))}
        {item.marks.map((m) => (
          <Badge key={m} tone="amber">
            {MARK_LABELS[m] ?? m}
          </Badge>
        ))}
      </div>
      {item.notes && <p className="whitespace-pre-line text-sm text-stone-700 dark:text-stone-300">{item.notes}</p>}
      {item.mnemonic && (
        <p className="rounded-md bg-amber-50 p-3 text-sm dark:bg-amber-950">
          <span className="font-medium">Memory aid: </span>
          {item.mnemonic}
        </p>
      )}
      {[...item.sentences, ...extraSentences].length > 0 && (
        <ul className="space-y-3">
          {[...item.sentences, ...extraSentences].map((s) => (
            <li key={s.id} className="rounded-md border border-stone-200 p-3 dark:border-stone-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xl leading-loose">
                  <Furigana text={s.furigana} show={furigana} />
                </span>
                <span className="flex items-center gap-2">
                  <Badge tone="sky">{s.politeness}</Badge>
                  <AudioButton audioRef={s.audioRef} label="Listen" />
                </span>
              </div>
              <p className="text-sm text-stone-600 dark:text-stone-400">{s.en}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
