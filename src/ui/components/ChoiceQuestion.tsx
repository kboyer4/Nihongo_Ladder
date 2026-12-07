import { useEffect, useMemo, useState } from 'react';

export interface ChoiceQuestionProps {
  /** Changes for every new question; resets the component. */
  questionKey: string;
  prompt: string;
  ja?: string | undefined;
  choices: string[];
  answer: number;
  explanation?: string | undefined;
  onDone: (correct: boolean) => void;
}

/** Shuffle once per question, deterministically from its key so re-renders keep the order. */
function shuffled(key: string, n: number): number[] {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const j = h % (i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

/**
 * One multiple-choice question. Number keys pick a choice; Enter continues.
 * A wrong answer shows the right one with the reason and the rule (Learning rule 5).
 */
export function ChoiceQuestion({ questionKey, prompt, ja, choices, answer, explanation, onDone }: ChoiceQuestionProps) {
  const order = useMemo(() => shuffled(questionKey, choices.length), [questionKey, choices.length]);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => setPicked(null), [questionKey]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (picked === null) {
        const n = Number(e.key);
        if (n >= 1 && n <= order.length) setPicked(order[n - 1]!);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onDone(picked === answer);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picked, order, answer, onDone]);

  return (
    <div className="rounded-xl border border-stone-200 bg-white p-6 dark:border-stone-800 dark:bg-stone-900">
      <p className="text-sm text-stone-600 dark:text-stone-400">{prompt}</p>
      {ja && (
        <p lang="ja" className="mt-3 text-3xl leading-relaxed">
          {ja}
        </p>
      )}
      <div className="mt-6 grid grid-cols-2 gap-3">
        {order.map((i, pos) => {
          const state = picked === null ? 'idle' : i === answer ? 'right' : i === picked ? 'wrong' : 'other';
          return (
            <button
              key={i}
              type="button"
              disabled={picked !== null}
              onClick={() => setPicked(i)}
              lang="ja"
              className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-left text-lg ${
                state === 'right'
                  ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950'
                  : state === 'wrong'
                    ? 'border-red-600 bg-red-50 dark:bg-red-950'
                    : state === 'other'
                      ? 'border-stone-200 opacity-60 dark:border-stone-800'
                      : 'border-stone-300 hover:border-stone-900 dark:border-stone-700 dark:hover:border-stone-300'
              }`}
            >
              <kbd className="font-sans text-xs text-stone-400">{pos + 1}</kbd>
              <span>{choices[i]}</span>
            </button>
          );
        })}
      </div>
      {picked !== null && (
        <div role="status" className="mt-5 flex items-start justify-between gap-4">
          <div className="text-sm">
            <p className={`font-semibold ${picked === answer ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
              {picked === answer ? 'Correct' : `Not quite: the answer is ${choices[answer]}`}
            </p>
            {explanation && <p className="mt-1 text-stone-700 dark:text-stone-300">{explanation}</p>}
          </div>
          <button
            type="button"
            autoFocus
            onClick={() => onDone(picked === answer)}
            className="shrink-0 rounded-md bg-stone-900 px-4 py-2 text-sm text-white dark:bg-stone-100 dark:text-stone-900"
          >
            Next ↵
          </button>
        </div>
      )}
    </div>
  );
}
