/** Bracket furigana ("日本[にほん]に") as ruby text; `show` false hides the readings. */
export function Furigana({ text, show = true }: { text: string; show?: boolean }) {
  const parts: { base: string; ruby: string | null }[] = [];
  const re = /([^\s[\]]+?)\[([^\]]*)\]/gu;
  let last = 0;
  for (const m of text.matchAll(re)) {
    // Kanji run directly before the bracket gets the reading; leading kana stays plain.
    const whole = m[1]!;
    const kanjiStart = whole.search(/[\p{Script=Han}々〆ヶ]/u);
    const lead = kanjiStart > 0 ? whole.slice(0, kanjiStart) : '';
    const base = kanjiStart > 0 ? whole.slice(kanjiStart) : whole;
    if (m.index! > last) parts.push({ base: text.slice(last, m.index), ruby: null });
    if (lead) parts.push({ base: lead, ruby: null });
    parts.push({ base, ruby: m[2]! });
    last = m.index! + m[0].length;
  }
  if (last < text.length) parts.push({ base: text.slice(last), ruby: null });
  return (
    <span lang="ja">
      {parts.map((p, i) =>
        p.ruby && show ? (
          <ruby key={i}>
            {p.base}
            <rt className="text-[0.5em] text-stone-500">{p.ruby}</rt>
          </ruby>
        ) : (
          <span key={i}>{p.base.replace(/ /gu, '')}</span>
        ),
      )}
    </span>
  );
}
