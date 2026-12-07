import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { tuning, type SessionLengthMinutes } from '../../config/tuning';
import { cardTypesFor } from '../../core/cards';
import { describeItem } from '../../core/items';
import { newCard, type CardRow } from '../../core/scheduler';
import { addToQueue, buildSession, interleave, lessonsNowComplete, startQueue, taughtToday, type NewLessonPart, type SessionPlan } from '../../core/session';
import type { JapanNote } from '../../content/schema';
import { ItemCard } from '../components/ItemCard';
import { Markdown } from '../components/Markdown';
import { ReviewRunner, type RunnerResult } from '../components/ReviewRunner';
import type { Actions, AppData } from '../lib/appData';
import * as backend from '../lib/backend';
import { trackLabel } from '../lib/labels';
import { NoteCard } from './NoteCard';

type Step =
  | { k: 'overview' }
  | { k: 'reviews' }
  | { k: 'teach'; part: number; item: number }
  | { k: 'new-reviews'; ids: string[] }
  | { k: 'drill' }
  | { k: 'note' }
  | { k: 'note-reviews'; ids: string[] }
  | { k: 'done' };

const DRILL_TEXT: Record<string, { title: string; body: string }> = {
  listening: { title: 'Listening', body: 'Graded dialogues with speed control (0.75x to 1.25x) and dictation. The audio arrives with the lesson content (Milestone 4) and the listening tools in Milestone 7.' },
  shadowing: { title: 'Shadowing (speaking)', body: 'Play a native clip, record yourself and compare both pitch curves. Recording and the pitch tracker arrive in Milestone 7; everything stays on this computer.' },
  reading: { title: 'Reading', body: 'Graded stories with tap-to-lookup and furigana. Stories arrive with the lesson content in Milestones 4 and 5.' },
  handwriting: { title: 'Handwriting', body: 'Stroke-order tracing for kana and kanji from KanjiVG. Tracing arrives with the kanji content in Milestone 4.' },
};

/** Counts active study time: only while the window is visible and Kyle did something in the last two minutes. */
function useActiveTime(sessionId: number | null) {
  const active = useRef(0);
  const lastInput = useRef(Date.now());
  useEffect(() => {
    if (sessionId === null) return;
    const touch = () => (lastInput.current = Date.now());
    window.addEventListener('keydown', touch);
    window.addEventListener('pointerdown', touch);
    let last = Date.now();
    const tick = setInterval(() => {
      const now = Date.now();
      if (!document.hidden && now - lastInput.current < 120_000) active.current += now - last;
      last = now;
    }, 5000);
    const flush = setInterval(() => void backend.updateStudySession(sessionId, active.current, false).catch(() => undefined), 15_000);
    return () => {
      window.removeEventListener('keydown', touch);
      window.removeEventListener('pointerdown', touch);
      clearInterval(tick);
      clearInterval(flush);
      void backend.updateStudySession(sessionId, active.current, false).catch(() => undefined);
    };
  }, [sessionId]);
  return active;
}

export function SessionScreen({ data, actions, onExit }: { data: AppData; actions: Actions; onExit: () => void }) {
  const minutes = data.profile.dailyMinutes as SessionLengthMinutes;
  const converter = data.profile.settings.romajiConverter !== false;
  const furigana = data.profile.settings.furigana === 'on' || (data.profile.settings.furigana !== 'off' && data.tracks.reading.rung <= tuning.reading.furiganaAllUntilRung);

  // The plan is fixed when the screen opens; progress is saved review by review.
  const [plan] = useState<SessionPlan>(() =>
    buildSession({
      now: Date.now(),
      minutes,
      cards: data.cards,
      index: data.index,
      trackRungs: Object.fromEntries(Object.entries(data.tracks).map(([t, p]) => [t, p.rung])) as Parameters<typeof buildSession>[0]['trackRungs'],
      taughtToday: taughtToday(data.cards, data.logs, Date.now()),
    }),
  );
  const cards = useRef(new Map(data.cards.map((c) => [c.id, c])));
  const [step, setStep] = useState<Step>({ k: 'overview' });
  const [sessionId, setSessionId] = useState<number | null>(null);
  const active = useActiveTime(sessionId);
  const results = useRef<RunnerResult[]>([]);
  const [taughtCount, setTaughtCount] = useState(0);

  const parts = plan.newItems;
  const nothingToDo = plan.reviews.length === 0 && parts.length === 0 && !plan.noteId;

  const start = async () => {
    try {
      const s = await backend.startStudySession(minutes, plan);
      setSessionId(s.id);
    } catch (e) {
      actions.showError(e);
    }
    const first: Step = plan.reviews.length ? { k: 'reviews' } : parts.length ? { k: 'teach', part: 0, item: 0 } : afterNew();
    if (first.k === 'done') void finish();
    else setStep(first);
  };

  const afterNew = (): Step => (plan.drill ? { k: 'drill' } : plan.noteId ? { k: 'note' } : { k: 'done' });

  /** Create cards for one lesson part (the items have now been taught with examples). */
  const teachPart = async (part: NewLessonPart): Promise<string[]> => {
    const now = Date.now();
    const created: CardRow[] = part.itemIds.flatMap((itemId) => cardTypesFor(itemId).map((t) => newCard(itemId, t, now)));
    await backend.teachCards(created);
    for (const c of created) cards.current.set(c.id, c);
    const carded = new Set([...cards.current.values()].map((c) => c.itemId));
    for (const lessonId of lessonsNowComplete(data.index, carded)) {
      if (!data.completedLessons.has(lessonId)) await backend.lessonSetProgress(lessonId, 'completed');
    }
    setTaughtCount((n) => n + part.itemIds.length);
    return created.map((c) => c.id);
  };

  const newCardIds = useRef<string[]>([]);
  const nextTeach = async (s: Extract<Step, { k: 'teach' }>) => {
    const part = parts[s.part]!;
    if (s.item + 1 < part.itemIds.length) {
      setStep({ ...s, item: s.item + 1 });
      return;
    }
    try {
      newCardIds.current.push(...(await teachPart(part)));
    } catch (e) {
      actions.showError(e);
      return;
    }
    if (s.part + 1 < parts.length) setStep({ k: 'teach', part: s.part + 1, item: 0 });
    else {
      // First answers for everything just taught, interleaved.
      const fresh = newCardIds.current.map((id) => cards.current.get(id)!).filter(Boolean);
      const ordered = addToQueue(startQueue([]), interleave(fresh, Date.now())).pending;
      setStep({ k: 'new-reviews', ids: ordered });
    }
  };

  const readNote = async (note: JapanNote) => {
    const now = Date.now();
    const created = cardTypesFor(note.id, { note }).map((t) => newCard(note.id, t, now));
    try {
      await backend.teachCards(created);
    } catch (e) {
      actions.showError(e);
      return;
    }
    for (const c of created) cards.current.set(c.id, c);
    setStep({ k: 'note-reviews', ids: created.map((c) => c.id) });
  };

  const finish = useCallback(async () => {
    setStep({ k: 'done' });
    if (sessionId !== null) await backend.updateStudySession(sessionId, active.current, true).catch(() => undefined);
    await actions.refresh();
  }, [sessionId, active, actions]);

  const onRunnerDone = (next: () => Step) => (r: RunnerResult) => {
    results.current.push(r);
    const s = next();
    if (s.k === 'done') void finish();
    else setStep(s);
  };

  const runner = (queue: string[], title: string, next: () => Step) => (
    <ReviewRunner
      key={title}
      queue={queue}
      cards={cards.current}
      lookup={data.lookup}
      lessonOfItem={data.index.lessonOfItem}
      converter={converter}
      furigana={furigana}
      title={title}
      onCard={(c) => cards.current.set(c.id, c)}
      onDone={onRunnerDone(next)}
      onError={actions.showError}
    />
  );

  const note = plan.noteId ? data.index.notes.get(plan.noteId) : undefined;
  const totals = useMemo(() => results.current.reduce((a, r) => ({ reviewed: a.reviewed + r.reviewed, correct: a.correct + r.correct, leeches: a.leeches + r.newLeeches.length }), { reviewed: 0, correct: 0, leeches: 0 }), [step]); // eslint-disable-line react-hooks/exhaustive-deps

  if (step.k === 'overview') {
    return (
      <div className="mx-auto max-w-3xl space-y-6" data-testid="session-overview">
        <h1 className="text-2xl font-semibold">Today · {minutes} minutes</h1>
        {plan.newPaused && (
          <p role="status" className="rounded-md bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
            {plan.newPaused}
          </p>
        )}
        <ol className="space-y-3">
          <PlanRow n={1} title="Reviews" detail={plan.reviews.length ? `${plan.reviews.length} due${plan.deferredReviews ? ` (${plan.deferredReviews} more wait for next time)` : ''}` : 'Nothing due'} minutes={plan.minutes.reviews} />
          <PlanRow
            n={2}
            title="New lesson"
            detail={parts.length ? parts.map((p) => `${data.lookup.lessons.get(p.lessonId)?.title ?? p.lessonId} (${trackLabel(p.track)}, ${p.itemIds.length} new)`).join(' · ') : plan.newPaused ? 'Paused today' : 'Nothing new available at your rungs yet'}
            minutes={plan.minutes.newItems}
          />
          <PlanRow n={3} title="Skill drill" detail={plan.drill ? DRILL_TEXT[plan.drill.kind]!.title : 'No time left today'} minutes={plan.minutes.drill} />
          <PlanRow n={4} title="Japan Notes" detail={note ? note.title : plan.newPaused ? 'Paused today' : 'No unread card at your reading rung'} minutes={plan.minutes.note} />
          <PlanRow n={5} title="Talk with Sensei (optional)" detail="Arrives in Milestone 8" minutes={0} />
        </ol>
        {plan.outOfTime.length > 0 && <p className="text-sm text-stone-500">Left for next time: {plan.outOfTime.join(', ')}.</p>}
        <div className="flex gap-3">
          <button type="button" autoFocus onClick={() => void start()} disabled={nothingToDo && !plan.drill} className="rounded-md bg-stone-900 px-5 py-2 text-white disabled:opacity-50 dark:bg-stone-100 dark:text-stone-900" data-testid="start">
            Start
          </button>
          <button type="button" onClick={onExit} className="rounded-md border border-stone-300 px-5 py-2 dark:border-stone-700">
            Back
          </button>
        </div>
        {!data.profile.placed && <p className="text-sm text-stone-500">Tip: take placement first so lessons start at your level.</p>}
      </div>
    );
  }

  if (step.k === 'reviews') return runner(plan.reviews, 'Reviews', () => (parts.length ? { k: 'teach', part: 0, item: 0 } : afterNew()));
  if (step.k === 'new-reviews') return runner(step.ids, 'First answers for today’s new items', afterNew);
  if (step.k === 'note-reviews') return runner(step.ids, 'Japan Notes questions', () => ({ k: 'done' }));

  if (step.k === 'teach') {
    const part = parts[step.part]!;
    const lesson = data.lookup.lessons.get(part.lessonId);
    const itemId = part.itemIds[step.item]!;
    const item = describeItem(itemId, data.lookup);
    return (
      <div className="mx-auto max-w-3xl space-y-6" data-testid="teach">
        <div className="text-sm text-stone-500">
          New: {lesson?.title} · {trackLabel(part.track)} · item {step.item + 1} of {part.itemIds.length}
        </div>
        {step.item === 0 && lesson && (
          <div className="rounded-xl border border-stone-200 bg-white p-6 dark:border-stone-800 dark:bg-stone-900">
            <h2 className="mb-3 text-lg font-semibold">{lesson.title}</h2>
            <Markdown text={lesson.explanation} />
          </div>
        )}
        <div className="rounded-xl border border-stone-200 bg-white p-6 dark:border-stone-800 dark:bg-stone-900">
          {item ? <ItemCard item={item} furigana /> : <p>{itemId}</p>}
        </div>
        <p className="text-sm text-stone-500">Read it, listen to the examples, then answer it in both directions straight after the lesson.</p>
        <button type="button" autoFocus onClick={() => void nextTeach(step)} className="rounded-md bg-stone-900 px-5 py-2 text-white dark:bg-stone-100 dark:text-stone-900" data-testid="next-item">
          Got it ↵
        </button>
      </div>
    );
  }

  if (step.k === 'drill' && plan.drill) {
    const d = DRILL_TEXT[plan.drill.kind]!;
    return (
      <div className="mx-auto max-w-3xl space-y-4" data-testid="drill">
        <h2 className="text-xl font-semibold">Today’s drill: {d.title}</h2>
        <p className="text-stone-700 dark:text-stone-300">{d.body}</p>
        <button type="button" autoFocus onClick={() => (plan.noteId ? setStep({ k: 'note' }) : void finish())} className="rounded-md bg-stone-900 px-5 py-2 text-white dark:bg-stone-100 dark:text-stone-900" data-testid="skip-drill">
          Continue ↵
        </button>
      </div>
    );
  }

  if (step.k === 'note' && note) {
    return (
      <div className="mx-auto max-w-3xl space-y-4" data-testid="note">
        <NoteCard note={note} />
        <button type="button" autoFocus onClick={() => void readNote(note)} className="rounded-md bg-stone-900 px-5 py-2 text-white dark:bg-stone-100 dark:text-stone-900" data-testid="note-read">
          Done reading: answer its questions ↵
        </button>
      </div>
    );
  }

  if (step.k !== 'done') return null; // unreachable: every step above returns

  return (
    <div className="mx-auto max-w-3xl space-y-4" data-testid="session-done">
      <h2 className="text-2xl font-semibold">お疲れさまでした</h2>
      <p>
        {totals.reviewed} answers, {totals.reviewed ? Math.round((totals.correct / totals.reviewed) * 100) : 0}% right
        {taughtCount ? `, ${taughtCount} new items learned` : ''}.
      </p>
      {totals.leeches > 0 && <p className="text-sm text-stone-600">{totals.leeches} item(s) moved to Tough items for extra help.</p>}
      <p className="text-sm text-stone-500">Sensei, the tutor, arrives in Milestone 8. Everything you did is saved.</p>
      <button type="button" autoFocus onClick={onExit} className="rounded-md bg-stone-900 px-5 py-2 text-white dark:bg-stone-100 dark:text-stone-900">
        Back to the ladders
      </button>
    </div>
  );
}

function PlanRow({ n, title, detail, minutes }: { n: number; title: string; detail: string; minutes: number }) {
  return (
    <li className="flex items-start gap-4 rounded-lg border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-stone-100 text-sm dark:bg-stone-800">{n}</span>
      <div className="flex-1">
        <p className="font-medium">{title}</p>
        <p className="text-sm text-stone-600 dark:text-stone-400">{detail}</p>
      </div>
      {minutes > 0 && <span className="text-sm text-stone-500">~{Math.round(minutes)} min</span>}
    </li>
  );
}
