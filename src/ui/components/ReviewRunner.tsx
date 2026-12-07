import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Check } from '../../core/answers';
import { checkAnswer, describeItem, promptFor, type ItemLookup, type Prompt } from '../../core/items';
import { romajiToKana } from '../../core/romaji';
import { autoRating, Rating, RATING_LABELS, reviewCard, type CardRow, type Grade } from '../../core/scheduler';
import { answerCurrent, startQueue, type ReviewQueue } from '../../core/session';
import * as backend from '../lib/backend';
import { AudioButton } from './AudioButton';
import { Furigana } from './Furigana';
import { ItemCard } from './ItemCard';
import { KanaInput } from './KanaInput';

export interface RunnerResult {
  reviewed: number;
  correct: number;
  newLeeches: string[];
}

interface Props {
  /** Card ids in the order to show them. */
  queue: string[];
  cards: Map<string, CardRow>;
  lookup: ItemLookup;
  lessonOfItem: Map<string, string>;
  converter: boolean;
  furigana: boolean;
  title: string;
  onCard: (card: CardRow) => void;
  onDone: (r: RunnerResult) => void;
  onError: (e: unknown) => void;
}

type Phase =
  | { k: 'ask'; retried: boolean; nearMiss: Check | null }
  | { k: 'feedback'; check: Check; correct: boolean; answer: string; rating: Grade; auto: Grade; elapsedMs: number; retried: boolean; overridden: boolean };

const RATINGS: Grade[] = [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy];

/**
 * Runs one queue of reviews: ask, check (with one "typo?" retry), explain mistakes, rate
 * automatically with a manual override, save, and bring missed cards back later.
 * Keys: Enter answers and continues, 1-4 pick a rating, R marks a typed answer right.
 */
export function ReviewRunner(props: Props) {
  const { cards, lookup, converter, furigana, onCard, onDone, onError } = props;
  const [q, setQ] = useState<ReviewQueue>(() => startQueue(props.queue));
  const [phase, setPhase] = useState<Phase>({ k: 'ask', retried: false, nearMiss: null });
  const [input, setInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [audioMissing, setAudioMissing] = useState(false);
  const stats = useRef<RunnerResult>({ reviewed: 0, correct: 0, newLeeches: [] });
  const finished = useRef(false);
  /** When feedback appeared: the Enter that submitted an answer must not also continue. */
  const feedbackAt = useRef(0);
  const shownAt = useRef(Date.now());
  const inputRef = useRef<HTMLInputElement>(null);

  const cardId = q.pending[0];
  const card = cardId ? cards.get(cardId) : undefined;
  const prompt: Prompt | null = useMemo(() => (card ? promptFor(card, lookup) : null), [card, lookup]);
  const item = useMemo(() => (card ? describeItem(card.itemId, lookup) : null), [card, lookup]);

  // Skip cards whose content is gone; finish when the queue is empty.
  useEffect(() => {
    if (!cardId) {
      if (!finished.current) {
        finished.current = true;
        onDone(stats.current);
      }
      return;
    }
    if (!card || !prompt) setQ((cur) => ({ pending: cur.pending.slice(1), done: cur.done }));
  }, [cardId, card, prompt, onDone]);

  useEffect(() => {
    shownAt.current = Date.now();
    setInput('');
    setAudioMissing(false);
    setPhase({ k: 'ask', retried: false, nearMiss: null });
    queueMicrotask(() => inputRef.current?.focus());
  }, [cardId, q.done]);

  const finishAnswer = useCallback(
    (answer: string, check: Check, retried: boolean) => {
      const elapsedMs = Date.now() - shownAt.current;
      const correct = check.verdict === 'correct';
      const typedChars = prompt?.mode === 'type' ? [...answer].length : 0;
      const auto = autoRating({ correct, elapsedMs, retried, typedChars });
      feedbackAt.current = Date.now();
      setPhase({ k: 'feedback', check, correct, answer, rating: auto, auto, elapsedMs, retried, overridden: false });
    },
    [prompt],
  );

  const submitTyped = () => {
    if (!prompt || prompt.mode !== 'type' || phase.k !== 'ask') return;
    const typed = prompt.lang === 'ja' ? romajiToKana(input) : input;
    const check = checkAnswer(prompt, typed, { allowNearMiss: !phase.retried });
    if (check.verdict === 'near-miss') {
      setPhase({ k: 'ask', retried: true, nearMiss: check });
      queueMicrotask(() => inputRef.current?.select());
      return;
    }
    finishAnswer(typed, check, phase.retried);
  };

  const pick = (choice: string) => {
    if (!prompt || phase.k !== 'ask') return;
    finishAnswer(choice, checkAnswer(prompt, choice), false);
  };

  const markRight = () => {
    if (phase.k !== 'feedback' || phase.correct) return;
    setPhase({ ...phase, correct: true, rating: Rating.Good, overridden: true });
  };

  const commit = useCallback(async () => {
    if (phase.k !== 'feedback' || !card || saving) return;
    setSaving(true);
    try {
      const now = Date.now();
      const out = reviewCard(card, phase.rating, now, { text: phase.answer, correct: phase.correct, elapsedMs: phase.elapsedMs });
      await backend.applyReview(out.card, out.log);
      onCard(out.card);
      stats.current.reviewed += 1;
      if (phase.correct) stats.current.correct += 1;
      const notes: string[] = [];
      if (out.verifyFailed) {
        const lessonId = props.lessonOfItem.get(card.itemId);
        const lesson = lessonId ? lookup.lessons.get(lessonId) : undefined;
        notes.push(`This was a placement "verify" card. It is now in your normal reviews${lesson ? `; it is taught in the lesson “${lesson.title}”` : ''}.`);
      }
      if (out.becameLeech) {
        stats.current.newLeeches.push(card.itemId);
        notes.push(`${item?.title ?? card.itemId} has been missed ${out.card.lapses} times, so it moves to Tough items with a memory aid and fresh examples.`);
      }
      setNotice(notes.length ? notes.join(' ') : null);
      // Leeches leave the daily queue; others come back if due within the session.
      setQ((cur) => answerCurrent(cur, out.card.leech ? Number.MAX_SAFE_INTEGER : out.card.due, now));
    } catch (e) {
      onError(e);
    } finally {
      setSaving(false);
    }
  }, [phase, card, saving, onCard, onError, props.lessonOfItem, lookup, item]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || Date.now() - feedbackAt.current < 300) return;
      if (phase.k === 'feedback') {
        const n = Number(e.key);
        if (n >= 1 && n <= 4) setPhase({ ...phase, rating: RATINGS[n - 1]!, overridden: true });
        else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          void commit();
        } else if (e.key === 'r' || e.key === 'R') markRight();
      } else if (prompt?.mode === 'choice') {
        const n = Number(e.key);
        if (n >= 1 && n <= prompt.choices.length) pick(prompt.choices[n - 1]!);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!card || !prompt) return <p className="text-stone-500">…</p>;
  const shown = prompt.shown;
  const remaining = q.pending.length;
  const showFallbackText = audioMissing && !shown.big;

  return (
    <div className="mx-auto max-w-3xl space-y-4" data-testid="review" data-card={card.id}>
      <div className="flex items-center justify-between text-sm text-stone-500">
        <span>{props.title}</span>
        <span data-testid="remaining">
          {q.done} done · {remaining} to go
        </span>
      </div>
      {notice && (
        <p role="status" className="rounded-md bg-sky-50 p-3 text-sm text-sky-900 dark:bg-sky-950 dark:text-sky-100">
          {notice}
        </p>
      )}

      <div className="rounded-xl border border-stone-200 bg-white p-6 dark:border-stone-800 dark:bg-stone-900">
        <p className="text-sm text-stone-600 dark:text-stone-400" data-testid="ask">
          {shown.ask}
        </p>
        {shown.big && (
          <p lang="ja" className="mt-3 text-4xl leading-relaxed" data-testid="prompt">
            {shown.furigana ? <Furigana text={shown.furigana} show={furigana} /> : shown.highlight ? <Highlighted text={shown.big} mark={shown.highlight} /> : shown.big}
          </p>
        )}
        {shown.sub && <p className="mt-1 text-sm text-stone-500">{shown.sub}</p>}
        {shown.audioRef && (
          <div className="mt-4">
            <AudioButton key={`${card.id}@${q.done}`} audioRef={shown.audioRef} label="Listen" autoPlay onMissing={() => setAudioMissing(true)} />
          </div>
        )}
        {showFallbackText && item && (
          <p className="mt-3 text-sm text-stone-600">
            Audio for this item is not generated yet, so here is the text instead: <span lang="ja" className="text-2xl">{item.reading && card.itemId.startsWith('word-') ? item.reading : item.title}</span>
          </p>
        )}

        <div className="mt-6">
          {prompt.mode === 'type' ? (
            <KanaInput
              ref={inputRef}
              lang={prompt.lang}
              value={phase.k === 'feedback' ? phase.answer : input}
              onChange={setInput}
              onSubmit={phase.k === 'ask' ? submitTyped : () => void commit()}
              converter={converter}
              disabled={phase.k === 'feedback'}
              label="Your answer"
            />
          ) : (
            <div className="grid grid-cols-2 gap-3">
              {prompt.choices.map((c, i) => {
                const st = phase.k !== 'feedback' ? 'idle' : c === prompt.answer ? 'right' : c === phase.answer ? 'wrong' : 'other';
                return (
                  <button
                    key={c}
                    type="button"
                    disabled={phase.k === 'feedback'}
                    onClick={() => pick(c)}
                    lang="ja"
                    className={`flex items-center gap-3 rounded-lg border px-4 py-3 text-left text-lg ${
                      st === 'right' ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950' : st === 'wrong' ? 'border-red-600 bg-red-50 dark:bg-red-950' : st === 'other' ? 'opacity-60' : 'border-stone-300 hover:border-stone-900 dark:border-stone-700'
                    }`}
                  >
                    <kbd className="font-sans text-xs text-stone-400">{i + 1}</kbd>
                    {c}
                  </button>
                );
              })}
            </div>
          )}
          {phase.k === 'ask' && phase.nearMiss && (
            <p role="status" className="mt-3 text-sm text-amber-800 dark:text-amber-300" data-testid="typo">
              Typo? One kana is off. Try once more.
            </p>
          )}
        </div>
      </div>

      {phase.k === 'feedback' && (
        <div className="rounded-xl border border-stone-200 bg-white p-6 dark:border-stone-800 dark:bg-stone-900" data-testid="feedback">
          <p className={`text-lg font-semibold ${phase.correct ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`} data-testid="verdict">
            {phase.correct ? (phase.overridden && phase.check.verdict !== 'correct' ? 'Marked right' : 'Correct') : 'Not quite'}
          </p>
          {!phase.correct && (
            <div className="mt-2 space-y-2 text-sm">
              <p>
                Answer: <span lang="ja" className="text-xl">{prompt.mode === 'type' ? prompt.accepted.join(' / ') : prompt.answer}</span>
              </p>
              {phase.check.reason && <p>{phase.check.reason}</p>}
              {phase.check.rule && <p className="rounded-md bg-stone-100 p-3 dark:bg-stone-800">Rule: {phase.check.rule}</p>}
            </div>
          )}
          {phase.correct && phase.check.reason && <p className="mt-1 text-sm text-stone-600">{phase.check.reason}</p>}
          {item && (
            <details className="mt-4" open={!phase.correct}>
              <summary className="cursor-pointer text-sm text-stone-500">About {item.title}</summary>
              <div className="mt-3">
                <ItemCard item={item} furigana={furigana} />
              </div>
            </details>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-2" role="group" aria-label="Rating">
            <span className="mr-2 text-sm text-stone-500">Rating{phase.overridden ? '' : ' (automatic)'}:</span>
            {RATINGS.map((r, i) => (
              <button
                key={r}
                type="button"
                onClick={() => setPhase({ ...phase, rating: r, overridden: true })}
                aria-pressed={phase.rating === r}
                className={`rounded-md border px-3 py-1 text-sm ${phase.rating === r ? 'border-stone-900 bg-stone-900 text-white dark:border-stone-100 dark:bg-stone-100 dark:text-stone-900' : 'border-stone-300 dark:border-stone-700'}`}
              >
                <kbd className="mr-1 font-sans text-xs opacity-60">{i + 1}</kbd>
                {RATING_LABELS[r]}
              </button>
            ))}
            {!phase.correct && prompt.mode === 'type' && (
              <button type="button" onClick={markRight} className="ml-2 rounded-md border border-stone-300 px-3 py-1 text-sm dark:border-stone-700">
                <kbd className="mr-1 font-sans text-xs opacity-60">R</kbd>I was right
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => void commit()}
              className="ml-auto rounded-md bg-stone-900 px-4 py-2 text-sm text-white dark:bg-stone-100 dark:text-stone-900"
              data-testid="continue"
            >
              Continue ↵
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Highlighted({ text, mark }: { text: string; mark: string }) {
  return (
    <>
      {[...text].map((ch, i) => (
        <span key={i} className={ch === mark ? 'text-hinomaru' : undefined}>
          {ch}
        </span>
      ))}
    </>
  );
}

