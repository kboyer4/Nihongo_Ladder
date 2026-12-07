import { useEffect, useState } from 'react';
import { contentAssetUrl } from '../lib/assets';

/**
 * Plays bundled audio. Lesson audio is generated in Milestone 4; until a file exists the
 * button says so (and tells the caller, so it can show the text instead).
 */
export function AudioButton({
  audioRef,
  label = 'Play',
  rate = 1,
  autoPlay = false,
  onMissing,
}: {
  audioRef: string;
  label?: string;
  rate?: number;
  autoPlay?: boolean;
  onMissing?: () => void;
}) {
  const [missing, setMissing] = useState(false);
  const play = () => {
    const a = new Audio(contentAssetUrl(audioRef));
    a.playbackRate = rate;
    a.play().catch((e: unknown) => {
      // Autoplay refused before any click is not a missing file.
      if (e instanceof DOMException && e.name === 'NotAllowedError') return;
      setMissing(true);
      onMissing?.();
    });
  };
  useEffect(() => {
    setMissing(false);
    if (autoPlay) play();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioRef, autoPlay]);
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" onClick={play} className="rounded-md border border-stone-300 px-3 py-1 text-sm hover:border-stone-900 dark:border-stone-700">
        ▶ {label}
      </button>
      {missing && <span className="text-xs text-stone-500">Audio not generated yet (arrives with the lesson content).</span>}
    </span>
  );
}
