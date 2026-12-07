/**
 * Parsers for the EDRDG dictionary files, KanjiVG stroke SVGs and Kanjium pitch accents.
 * The files are large but very regular, so these use small targeted regexes instead of a
 * general XML parser. Pure functions, tested with fixtures in dict-parse.test.ts.
 */

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/giu, (whole, name: string) => {
    if (name.startsWith('#x')) return String.fromCodePoint(parseInt(name.slice(2), 16));
    if (name.startsWith('#')) return String.fromCodePoint(parseInt(name.slice(1), 10));
    return XML_ENTITIES[name] ?? whole;
  });
}

function all(block: string, tag: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'gu');
  for (const m of block.matchAll(re)) out.push(m[1] ?? '');
  return out;
}

function first(block: string, tag: string): string | undefined {
  return all(block, tag)[0];
}

/** Entity definitions from a DTD header: <!ENTITY v5u "Godan verb with 'u' ending"> */
export function parseDtdEntities(header: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of header.matchAll(/<!ENTITY\s+([\w.-]+)\s+"([^"]*)">/gu)) map.set(m[1]!, m[2]!);
  return map;
}

// ---------------------------------------------------------------------------
// JMdict
// ---------------------------------------------------------------------------

/** Priority tags that JMdict and most learner tools treat as "common". */
const COMMON_PRI = new Set(['news1', 'ichi1', 'spec1', 'spec2', 'gai1']);

export interface JmdictForm {
  text: string;
  common: boolean;
  /** nfXX frequency band (1 = most frequent 500 words), if present. */
  nf: number | null;
  info: string[];
}

export interface JmdictSense {
  pos: string[];
  misc: string[];
  field: string[];
  dial: string[];
  gloss: string[];
  /** Kanji/reading restrictions, if this sense only applies to some forms. */
  stagk: string[];
  stagr: string[];
}

export interface JmdictEntry {
  id: number;
  kanji: JmdictForm[];
  readings: (JmdictForm & { noKanji: boolean; restr: string[] })[];
  senses: JmdictSense[];
}

function entityCodes(values: string[]): string[] {
  return values.map((v) => v.replace(/^&([\w.-]+);$/u, '$1'));
}

function parseForm(block: string, textTag: string, priTag: string, infTag: string): JmdictForm {
  const pri = all(block, priTag);
  const nfTag = pri.find((p) => /^nf\d\d$/u.test(p));
  return {
    text: decodeXml(first(block, textTag) ?? ''),
    common: pri.some((p) => COMMON_PRI.has(p)),
    nf: nfTag ? parseInt(nfTag.slice(2), 10) : null,
    info: entityCodes(all(block, infTag)),
  };
}

export function parseJmdictEntry(block: string): JmdictEntry {
  const id = parseInt(first(block, 'ent_seq') ?? '0', 10);
  const kanji = all(block, 'k_ele').map((k) => parseForm(k, 'keb', 'ke_pri', 'ke_inf'));
  const readings = all(block, 'r_ele').map((r) => ({
    ...parseForm(r, 'reb', 're_pri', 're_inf'),
    noKanji: /<re_nokanji\s*\/?>/u.test(r),
    restr: all(r, 're_restr').map(decodeXml),
  }));
  const senses: JmdictSense[] = [];
  let lastPos: string[] = [];
  for (const s of all(block, 'sense')) {
    // JMdict: a sense with no <pos> inherits the previous sense's part of speech.
    const pos = entityCodes(all(s, 'pos'));
    if (pos.length > 0) lastPos = pos;
    senses.push({
      pos: pos.length > 0 ? pos : lastPos,
      misc: entityCodes(all(s, 'misc')),
      field: entityCodes(all(s, 'field')),
      dial: entityCodes(all(s, 'dial')),
      gloss: all(s, 'gloss').map(decodeXml),
      stagk: all(s, 'stagk').map(decodeXml),
      stagr: all(s, 'stagr').map(decodeXml),
    });
  }
  return { id, kanji, readings, senses };
}

/** Split a JMdict file into its DTD header and <entry> blocks. */
export function* jmdictEntries(xml: string): Generator<string> {
  const re = /<entry>[\s\S]*?<\/entry>/gu;
  for (const m of xml.matchAll(re)) yield m[0];
}

export function isCommonEntry(e: JmdictEntry): boolean {
  return e.kanji.some((k) => k.common) || e.readings.some((r) => r.common);
}

// ---------------------------------------------------------------------------
// KANJIDIC2
// ---------------------------------------------------------------------------

export interface KanjidicChar {
  char: string;
  /** 1-6 kyōiku, 8 other jōyō, 9-10 jinmeiyō. */
  grade: number | null;
  strokeCount: number;
  /** Rank among the 2,500 most frequent kanji in newspapers. */
  freq: number | null;
  /** Pre-2010 JLPT level (4 = easiest); kept only as a rough ordering hint. */
  jlptOld: number | null;
  onyomi: string[];
  kunyomi: string[];
  meanings: string[];
  nanori: string[];
  radical: number | null;
}

export function parseKanjidicChar(block: string): KanjidicChar {
  const num = (tag: string) => {
    const v = first(block, tag);
    return v ? parseInt(v, 10) : null;
  };
  const readings = [...block.matchAll(/<reading r_type="(ja_on|ja_kun)"[^>]*>([^<]*)<\/reading>/gu)];
  // English meanings have no m_lang attribute; other languages do.
  const meanings = [...block.matchAll(/<meaning>([^<]*)<\/meaning>/gu)].map((m) => decodeXml(m[1]!));
  const radical = block.match(/<rad_value rad_type="classical">(\d+)<\/rad_value>/u);
  return {
    char: first(block, 'literal') ?? '',
    grade: num('grade'),
    strokeCount: num('stroke_count') ?? 0,
    freq: num('freq'),
    jlptOld: num('jlpt'),
    onyomi: readings.filter((r) => r[1] === 'ja_on').map((r) => r[2]!),
    kunyomi: readings.filter((r) => r[1] === 'ja_kun').map((r) => r[2]!),
    meanings,
    nanori: all(block, 'nanori'),
    radical: radical ? parseInt(radical[1]!, 10) : null,
  };
}

export function* kanjidicChars(xml: string): Generator<string> {
  for (const m of xml.matchAll(/<character>[\s\S]*?<\/character>/gu)) yield m[0];
}

export function kanjidicHeader(xml: string): { fileVersion: string; databaseVersion: string; created: string } {
  const header = xml.match(/<header>[\s\S]*?<\/header>/u)?.[0] ?? '';
  return {
    fileVersion: first(header, 'file_version') ?? '?',
    databaseVersion: first(header, 'database_version') ?? '?',
    created: first(header, 'date_of_creation') ?? '?',
  };
}

export function isJoyo(c: KanjidicChar): boolean {
  return c.grade !== null && c.grade >= 1 && c.grade <= 8;
}

// ---------------------------------------------------------------------------
// KanjiVG
// ---------------------------------------------------------------------------

export interface StrokeData {
  /** SVG path data, one per stroke, in stroke order. viewBox is 0 0 109 109. */
  strokes: string[];
  /** Top-level components (kvg:element of the root group's direct child groups). */
  components: string[];
}

export function parseKanjiVg(svg: string): StrokeData {
  const strokes: string[] = [];
  const components: string[] = [];
  const body = svg.replace(/<!--[\s\S]*?-->/gu, '');
  const start = body.indexOf('<g id="kvg:StrokePaths_');
  const end = body.indexOf('<g id="kvg:StrokeNumbers_');
  const paths = body.slice(start, end === -1 ? undefined : end);
  // Walk tags to know how deep each <g> sits: depth 1 = stroke-paths wrapper, 2 = the
  // character itself, 3 = its direct components.
  let depth = 0;
  for (const m of paths.matchAll(/<(\/?)(g|path)\b([^>]*?)(\/?)>/gu)) {
    const [, closing, tag, attrs = '', selfClosing] = m;
    if (tag === 'path') {
      const d = attrs.match(/\sd="([^"]+)"/u)?.[1];
      if (d) strokes.push(d);
      continue;
    }
    if (closing) {
      depth -= 1;
      continue;
    }
    depth += 1;
    if (depth === 3) {
      const el = attrs.match(/kvg:element="([^"]+)"/u)?.[1];
      if (el && !components.includes(el)) components.push(el);
    }
    if (selfClosing) depth -= 1;
  }
  return { strokes, components };
}

/** KanjiVG file name for a character: lowercase hex code point, padded to 5 digits. */
export function kanjiVgFileName(char: string): string {
  return `${char.codePointAt(0)!.toString(16).padStart(5, '0')}.svg`;
}

// ---------------------------------------------------------------------------
// Kanjium pitch accents (accents.txt: word<TAB>reading<TAB>drops)
// ---------------------------------------------------------------------------

/**
 * Map key is "written|reading" (written = reading for kana-only words). Values are the
 * downstep positions, most common first. Some lines carry part-of-speech hints like
 * "(名)0"; those are stripped.
 */
export function parseAccents(text: string): Map<string, number[]> {
  const map = new Map<string, number[]>();
  for (const line of text.split('\n')) {
    const [written, reading, drops] = line.split('\t');
    if (!written || !drops) continue;
    const values = drops
      .split(',')
      .map((d) => parseInt(d.replace(/\([^)]*\)/gu, ''), 10))
      .filter((n) => Number.isFinite(n));
    if (values.length === 0) continue;
    map.set(`${written}|${reading || written}`, values);
  }
  return map;
}
