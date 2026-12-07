import type { ReactNode } from 'react';

/**
 * Small Markdown renderer for reviewed lesson text: paragraphs, headings, lists, tables,
 * *emphasis*, **bold** and `code`. Builds React elements (never raw HTML), so content can
 * not inject markup.
 */
export function Markdown({ text }: { text: string }) {
  const blocks = text.replace(/\r\n/gu, '\n').split(/\n{2,}/u);
  return (
    <div className="space-y-3 leading-relaxed">
      {blocks.map((b, i) => (
        <Block key={i} text={b.trim()} />
      ))}
    </div>
  );
}

function Block({ text }: { text: string }) {
  const lines = text.split('\n');
  if (lines.length >= 2 && lines.every((l) => l.trim().startsWith('|')) && /^\|?\s*:?-{2,}/u.test(lines[1]!.trim())) {
    const cells = (l: string) => l.trim().replace(/^\||\|$/gu, '').split('|').map((c) => c.trim());
    const [head, , ...rows] = lines;
    return (
      <table className="text-sm">
        <thead>
          <tr>
            {cells(head!).map((c, i) => (
              <th key={i} className="border-b border-stone-300 px-3 py-1 text-left font-medium dark:border-stone-700">
                <Inline text={c} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {cells(r).map((c, j) => (
                <td key={j} className="border-b border-stone-100 px-3 py-1 dark:border-stone-800" lang={/[ぁ-んァ-ン一-龯]/u.test(c) ? 'ja' : undefined}>
                  <Inline text={c} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (lines.every((l) => /^\s*[-*] /u.test(l))) {
    return (
      <ul className="list-disc space-y-1 pl-6">
        {lines.map((l, i) => (
          <li key={i}>
            <Inline text={l.replace(/^\s*[-*] /u, '')} />
          </li>
        ))}
      </ul>
    );
  }
  if (lines.every((l) => /^\s*\d+\. /u.test(l))) {
    return (
      <ol className="list-decimal space-y-1 pl-6">
        {lines.map((l, i) => (
          <li key={i}>
            <Inline text={l.replace(/^\s*\d+\. /u, '')} />
          </li>
        ))}
      </ol>
    );
  }
  const h = /^(#{1,4}) (.*)$/u.exec(text);
  if (h) return <p className="font-semibold">{<Inline text={h[2]!} />}</p>;
  return (
    <p>
      {lines.map((l, i) => (
        <span key={i}>
          {i > 0 && <br />}
          <Inline text={l} />
        </span>
      ))}
    </p>
  );
}

function Inline({ text }: { text: string }) {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/gu;
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('**')) out.push(<strong key={k++}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith('`')) out.push(<code key={k++}>{t.slice(1, -1)}</code>);
    else out.push(<em key={k++}>{t.slice(1, -1)}</em>);
    last = m.index! + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}
