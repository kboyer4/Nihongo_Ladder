import { describe, expect, it } from 'vitest';
import {
  decodeXml,
  isCommonEntry,
  isJoyo,
  jmdictEntries,
  kanjiVgFileName,
  parseAccents,
  parseDtdEntities,
  parseJmdictEntry,
  parseKanjidicChar,
  parseKanjiVg,
} from './dict-parse';

const JMDICT = `<!DOCTYPE JMdict [
<!ENTITY n "noun (common) (futsuumeishi)">
<!ENTITY v5u "Godan verb with 'u' ending">
]>
<JMdict>
<entry>
<ent_seq>1582710</ent_seq>
<k_ele><keb>日本</keb><ke_pri>news1</ke_pri><ke_pri>nf25</ke_pri></k_ele>
<r_ele><reb>にほん</reb><re_pri>news1</re_pri></r_ele>
<r_ele><reb>にっぽん</reb></r_ele>
<sense><pos>&n;</pos><gloss>Japan</gloss></sense>
<sense><gloss>Nippon &amp; co</gloss></sense>
</entry>
<entry>
<ent_seq>1000000</ent_seq>
<r_ele><reb>ヽ</reb></r_ele>
<sense><pos>&unc;</pos><gloss>repetition mark</gloss></sense>
</entry>
</JMdict>`;

describe('JMdict parsing', () => {
  const blocks = [...jmdictEntries(JMDICT)];

  it('splits entries and reads forms, priority and senses', () => {
    expect(blocks).toHaveLength(2);
    const e = parseJmdictEntry(blocks[0]!);
    expect(e.id).toBe(1582710);
    expect(e.kanji).toEqual([{ text: '日本', common: true, nf: 25, info: [] }]);
    expect(e.readings.map((r) => [r.text, r.common])).toEqual([['にほん', true], ['にっぽん', false]]);
    expect(e.senses[0]!.pos).toEqual(['n']);
    expect(e.senses[1]!.pos).toEqual(['n']); // inherited from the previous sense
    expect(e.senses[1]!.gloss).toEqual(['Nippon & co']);
    expect(isCommonEntry(e)).toBe(true);
    expect(isCommonEntry(parseJmdictEntry(blocks[1]!))).toBe(false);
  });

  it('reads DTD entity descriptions', () => {
    const m = parseDtdEntities(JMDICT);
    expect(m.get('v5u')).toBe("Godan verb with 'u' ending");
  });

  it('decodes XML escapes', () => {
    expect(decodeXml('a &lt;b&gt; &#x65E5;&#26412;')).toBe('a <b> 日本');
  });
});

describe('KANJIDIC2 parsing', () => {
  const block = `<character><literal>語</literal>
<radical><rad_value rad_type="classical">149</rad_value></radical>
<misc><grade>2</grade><stroke_count>14</stroke_count><freq>301</freq><jlpt>4</jlpt></misc>
<reading_meaning><rmgroup>
<reading r_type="pinyin">yu3</reading>
<reading r_type="ja_on">ゴ</reading>
<reading r_type="ja_kun">かた.る</reading>
<meaning>word</meaning><meaning>speech</meaning><meaning m_lang="fr">mot</meaning>
</rmgroup><nanori>ご</nanori></reading_meaning></character>`;

  it('reads readings and English meanings only', () => {
    const k = parseKanjidicChar(block);
    expect(k).toMatchObject({ char: '語', grade: 2, strokeCount: 14, freq: 301, radical: 149, onyomi: ['ゴ'], kunyomi: ['かた.る'], meanings: ['word', 'speech'] });
    expect(isJoyo(k)).toBe(true);
    expect(isJoyo({ ...k, grade: 9 })).toBe(false);
  });
});

describe('KanjiVG parsing', () => {
  const svg = `<?xml version="1.0"?><!-- <path d="M0"/> in a comment -->
<svg><g id="kvg:StrokePaths_08a9e" style="">
<g id="kvg:08a9e" kvg:element="語">
  <g id="kvg:08a9e-g1" kvg:element="言" kvg:position="left"><path id="s1" kvg:type="㇔" d="M1,1"/><g id="x" kvg:element="口"><path d="M2,2"/></g></g>
  <g id="kvg:08a9e-g2" kvg:element="吾" kvg:position="right"><path d="M3,3"/></g>
</g></g>
<g id="kvg:StrokeNumbers_08a9e"><text>1</text></g></svg>`;

  it('keeps strokes in order and top-level components only', () => {
    expect(parseKanjiVg(svg)).toEqual({ strokes: ['M1,1', 'M2,2', 'M3,3'], components: ['言', '吾'] });
  });

  it('names files by padded code point', () => {
    expect(kanjiVgFileName('日')).toBe('065e5.svg');
    expect(kanjiVgFileName('あ')).toBe('03042.svg');
  });
});

describe('Kanjium accents', () => {
  it('parses drops and strips part-of-speech hints', () => {
    const m = parseAccents('日本\tにほん\t2\n１０月\tじゅうがつ\t4,0\nある\t\t(名)1\n');
    expect(m.get('日本|にほん')).toEqual([2]);
    expect(m.get('１０月|じゅうがつ')).toEqual([4, 0]);
    expect(m.get('ある|ある')).toEqual([1]);
  });
});
