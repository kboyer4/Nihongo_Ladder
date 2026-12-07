import { countMorae, pitchHighLow, pitchTypeFor, splitMorae } from '../../core/kana';

/**
 * Pitch accent drawn as a line over the kana (high/low per mora, then the particle after it).
 */
export function PitchLine({ kana, drop }: { kana: string; drop: number }) {
  const morae = splitMorae(kana);
  const hl = pitchHighLow(drop, countMorae(kana));
  const w = 28;
  const pts = hl.map((h, i) => `${i * w + w / 2},${h ? 6 : 22}`).join(' ');
  return (
    <span className="inline-flex flex-col items-start" title={`${pitchTypeFor(drop, morae.length)} (drop after mora ${drop})`}>
      <svg width={hl.length * w} height={28} aria-hidden className="text-hinomaru">
        <polyline points={pts} fill="none" stroke="currentColor" strokeWidth={2} />
        {hl.map((h, i) => (
          <circle key={i} cx={i * w + w / 2} cy={h ? 6 : 22} r={3.5} fill={i === hl.length - 1 ? 'white' : 'currentColor'} stroke="currentColor" strokeWidth={1.5} />
        ))}
      </svg>
      <span lang="ja" className="flex text-lg">
        {morae.map((m, i) => (
          <span key={i} style={{ width: w }} className="text-center">
            {m}
          </span>
        ))}
        <span style={{ width: w }} className="text-center text-xs leading-7 text-stone-400">
          (が)
        </span>
      </span>
      <span className="sr-only">Pitch: {pitchTypeFor(drop, morae.length)}</span>
    </span>
  );
}
