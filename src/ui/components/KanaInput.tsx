import { forwardRef, useRef, type KeyboardEvent } from 'react';
import { convertRomaji } from '../../core/romaji';

export type InputLang = 'ja' | 'en' | 'romaji';

interface Props {
  lang: InputLang;
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  /** Convert romaji to kana as you type (Learning rule 4). Off when Kyle prefers the IME. */
  converter: boolean;
  disabled?: boolean;
  label: string;
}

/**
 * Answer input. For Japanese answers it accepts the system IME (fcitx5 + Mozc) or converts
 * romaji to kana as you type. While an IME is composing, nothing is converted and Enter
 * confirms the IME candidate instead of submitting the answer.
 */
export const KanaInput = forwardRef<HTMLInputElement, Props>(function KanaInput({ lang, value, onChange, onSubmit, converter, disabled, label }, ref) {
  const composing = useRef(false);
  const convert = lang === 'ja' && converter;

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // keyCode 229 is "IME is handling this key" on WebKitGTK.
    if (e.nativeEvent.isComposing || composing.current || e.keyCode === 229) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      onSubmit();
    }
  };

  const display = (raw: string): string => {
    if (!convert || composing.current) return raw;
    const c = convertRomaji(raw);
    return c.kana + c.pending;
  };

  return (
    <input
      ref={ref}
      aria-label={label}
      lang={lang === 'ja' ? 'ja' : 'en'}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      disabled={disabled}
      value={value}
      placeholder={lang === 'ja' ? (convert ? 'type romaji or use your IME' : 'type with your IME') : lang === 'romaji' ? 'romaji, e.g. shi' : 'English'}
      onCompositionStart={() => (composing.current = true)}
      onCompositionEnd={(e) => {
        composing.current = false;
        onChange(display(e.currentTarget.value));
      }}
      onChange={(e) => onChange(display(e.target.value))}
      onKeyDown={onKeyDown}
      className="w-full rounded-lg border border-stone-300 bg-white px-4 py-3 text-2xl outline-none focus:border-stone-900 disabled:opacity-70 dark:border-stone-700 dark:bg-stone-950 dark:focus:border-stone-300"
    />
  );
});
