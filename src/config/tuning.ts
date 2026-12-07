/**
 * Every tunable number in the app lives here (Architecture rule 4).
 * Learning logic imports from this file; nothing else hard-codes these values.
 */

export const SESSION_LENGTHS_MINUTES = [15, 30, 60] as const;
export type SessionLengthMinutes = (typeof SESSION_LENGTHS_MINUTES)[number];

export const tuning = {
  scheduler: {
    /** FSRS desired retention (spec: 0.90). */
    desiredRetention: 0.9,
    /** Longest interval FSRS may schedule, in days. */
    maximumIntervalDays: 36500,
    /** First interval for "verify" cards placed below a track's rung, in days. */
    verifyFirstIntervalDays: 21,
    /** Verify cards are spread over this many extra days so they never arrive as one pile. */
    verifySpreadDays: 70,
    /** FSRS difficulty given to verify cards (1 easy to 10 hard). */
    verifyDifficulty: 5,
    /** Failures before an item is pulled into the "tough items" deck. */
    leechLapseThreshold: 8,
    /** After the first leech flag, flag again every this many further lapses. */
    leechRepeatEvery: 4,
    /** Spread due dates slightly so cards learned together do not stay together (FSRS fuzz). */
    fuzz: true,
  },

  session: {
    /** Default daily session length (Kyle: keep 15, 30 and 60 all available). */
    defaultDailyMinutes: 30 as SessionLengthMinutes,
    /** New items per day at a 30-minute session; scaled linearly with session length. */
    newItemsAt30Minutes: { words: 10, kanji: 5, grammar: 1 },
    /** Reference length the caps above are defined for. */
    newItemsReferenceMinutes: 30,
    /** If due reviews exceed this, new items are skipped for the day. */
    reviewBacklogLimit: 150,
    /** Rough seconds per review, used to fit reviews into the session length. */
    secondsPerReview: 10,
    /** Rough seconds to teach one new item (example sentences, audio, first answers). */
    secondsPerNewItem: { kana: 15, kanji: 40, word: 30, grammar: 180 } as Record<string, number>,
    /** New kana per day at 30 minutes (only while the kana track still has untaught items). */
    newKanaAt30Minutes: 10,
    /** Minutes for the daily skill drill, by session length. */
    drillMinutes: { 15: 3, 30: 6, 60: 12 } as Record<number, number>,
    /** Minutes for the Japan Notes card. */
    noteMinutes: 3,
    /** Skill drills rotate daily in this order. */
    drillRotation: ['listening', 'shadowing', 'reading', 'handwriting'] as const,
    /** A card answered wrong comes back after at least this many other cards. */
    requeueGap: 4,
    /** Cards whose next due time falls within this many minutes come back in the same session. */
    learnAheadMinutes: 20,
    /** Local hour when a new study day starts (late-night study counts for the day before). */
    dayStartsAtHour: 4,
  },

  answers: {
    /** Response time (ms) under which a correct answer auto-rates Easy. */
    easyUnderMs: 4000,
    /** Response time (ms) over which a correct answer auto-rates Hard. */
    hardOverMs: 15000,
    /** Number of wrong kana that still counts as a near miss ("typo?" retry once). */
    nearMissMaxWrongKana: 1,
    /** Extra time allowed per typed character before a typed answer counts as slow or fast. */
    typingMsPerChar: 500,
    /** English answers: typos allowed (edit distance) for words of at least 5 and 10 letters. */
    englishTyposAt5: 1,
    englishTyposAt10: 2,
  },

  placement: {
    /** Adaptive placement keeps climbing while the score on a rung is at or above this. */
    climbScore: 0.85,
    /** Questions asked per rung (fewer if the bank has fewer; stops early once decided). */
    blockSize: 8,
    /**
     * Rung each tested track starts on. Set a little below Kyle's expected level
     * (speaking, listening and grammar near 6-7; kanji and reading near 2) so placement
     * confirms by climbing; a failed first block steps down.
     */
    startRung: { kanji: 2, vocabulary: 4, grammar: 5 } as Record<string, number>,
  },

  gates: {
    /** Gate test pass mark. */
    passMark: 0.8,
    /** Cooldown after a failed gate, in hours. */
    failCooldownHours: 48,
    /** Share of a rung's items that must be in FSRS "review" state before its gate unlocks. */
    unlockReviewShare: 0.9,
    /** A failed gate scoring at least this is reported at the rung's lower CEFR level. */
    partialBandScore: 0.6,
  },

  kana: {
    /** Quick timed kana check: accuracy needed within the time limit. */
    quickCheckAccuracy: 0.95,
    quickCheckSeconds: 120,
  },

  listening: {
    playbackRates: [0.75, 1, 1.25] as const,
  },

  reading: {
    /** Furigana on by default up to and including this rung. */
    furiganaAllUntilRung: 4,
    /** From this rung on, furigana only for newly introduced kanji. */
    furiganaNewKanjiOnlyFromRung: 7,
  },

  japanNotes: {
    /** Law, rules and statistics cards older than this show a "check for changes" badge. */
    reviewAfterMonths: 12,
    /** Language of Japan Notes cards by rung. */
    englishUntilRung: 5,
    mixedFromRung: 6,
    japaneseFromRung: 9,
  },

  recordings: {
    /** Unstarred recordings are deleted after this many days. */
    keepDays: 30,
  },

  tutor: {
    /** Free talk: maximum share of unknown words in Sensei's replies. */
    maxUnknownWordShare: 0.05,
    /** Retries after a malformed structured reply before falling back to plain text. */
    malformedReplyRetries: 1,
    /** Default monthly token cap in Online mode (Kyle can change it). */
    defaultMonthlyTokenCap: 2_000_000,
  },
} as const;

/** Scale the 30-minute new-item caps to another session length (rounded, never below 0). */
export function newItemCaps(minutes: number): { words: number; kanji: number; grammar: number; kana: number } {
  const factor = minutes / tuning.session.newItemsReferenceMinutes;
  const base = tuning.session.newItemsAt30Minutes;
  return {
    words: Math.max(0, Math.round(base.words * factor)),
    kanji: Math.max(0, Math.round(base.kanji * factor)),
    grammar: Math.max(0, Math.round(base.grammar * factor)),
    kana: Math.max(0, Math.round(tuning.session.newKanaAt30Minutes * factor)),
  };
}
