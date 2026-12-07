import { useMemo, useRef, useState } from 'react';
import { tuning } from '../../config/tuning';
import { describeItem, freshExamples } from '../../core/items';
import type { CardRow } from '../../core/scheduler';
import { ItemCard } from '../components/ItemCard';
import { ReviewRunner } from '../components/ReviewRunner';
import type { Actions, AppData } from '../lib/appData';
import * as backend from '../lib/backend';

/**
 * Tough items (Session builder rule 7): cards missed leechLapseThreshold times leave the daily
 * reviews and wait here with a memory aid and fresh example sentences. Kyle practises them at
 * his own pace and sends each back to the daily reviews when it feels solid.
 */
export function ToughItemsScreen({ data, actions }: { data: AppData; actions: Actions }) {
  const leeches = useMemo(() => data.cards.filter((c) => c.leech), [data.cards]);
  const byItem = useMemo(() => {
    const m = new Map<string, CardRow[]>();
    for (const c of leeches) m.set(c.itemId, [...(m.get(c.itemId) ?? []), c]);
    return m;
  }, [leeches]);
  const [practice, setPractice] = useState<string[] | null>(null);
  const cards = useRef(new Map(data.cards.map((c) => [c.id, c])));

  const release = async (itemId: string) => {
    try {
      for (const c of byItem.get(itemId) ?? []) await backend.setCardFlags(c.id, { leech: false });
    } catch (e) {
      actions.showError(e);
    }
    await actions.refresh();
  };

  if (practice) {
    return (
      <ReviewRunner
        queue={practice}
        cards={cards.current}
        lookup={data.lookup}
        lessonOfItem={data.index.lessonOfItem}
        converter={data.profile.settings.romajiConverter !== false}
        furigana
        title="Tough items practice"
        onCard={(c) => cards.current.set(c.id, c)}
        onDone={() => {
          setPractice(null);
          void actions.refresh();
        }}
        onError={actions.showError}
      />
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-semibold">Tough items</h1>
      <p className="text-sm text-stone-600 dark:text-stone-400">
        Items missed {tuning.scheduler.leechLapseThreshold} times move here, out of the daily reviews, so they get extra attention instead of dragging every session down. Practise them with
        the memory aid and fresh examples; when one feels solid, send it back.
      </p>
      {byItem.size === 0 ? (
        <p className="rounded-md border border-dashed border-stone-300 p-6 text-center text-stone-500 dark:border-stone-700" data-testid="tough-empty">
          No tough items. Nice.
        </p>
      ) : (
        <>
          <button type="button" onClick={() => setPractice(leeches.map((c) => c.id))} className="rounded-md bg-stone-900 px-4 py-2 text-white dark:bg-stone-100 dark:text-stone-900">
            Practise all ({leeches.length} cards)
          </button>
          <ul className="space-y-4">
            {[...byItem.entries()].map(([itemId, cs]) => {
              const item = describeItem(itemId, data.lookup);
              if (!item) return null;
              return (
                <li key={itemId} className="rounded-xl border border-stone-200 bg-white p-6 dark:border-stone-800 dark:bg-stone-900">
                  <ItemCard item={{ ...item, mnemonic: item.mnemonic ?? 'No memory aid written for this item yet; it arrives with the content review.' }} extraSentences={freshExamples(itemId, data.lookup)} />
                  <div className="mt-4 flex gap-2">
                    <button type="button" onClick={() => setPractice(cs.map((c) => c.id))} className="rounded-md border border-stone-300 px-3 py-1 text-sm dark:border-stone-700">
                      Practise
                    </button>
                    <button type="button" onClick={() => void release(itemId)} className="rounded-md border border-stone-300 px-3 py-1 text-sm dark:border-stone-700">
                      Back to daily reviews
                    </button>
                    <span className="ml-auto self-center text-xs text-stone-500">missed {Math.max(...cs.map((c) => c.lapses))} times</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
