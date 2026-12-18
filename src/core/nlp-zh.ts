import { pinyin, polyphonic } from "pinyin-pro";

export type ToneNumber = 1 | 2 | 3 | 4 | 5;

export interface PinyinSyllable {
  char: string;
  pinyin: string;
  tone: ToneNumber;
}

export interface PinyinAnalysis {
  word: string;
  fullPinyin: string;
  syllables: PinyinSyllable[];
  isPolyphone: boolean;
  /** Alternative full-word readings or per-character readings when polyphonic */
  alternatives: string[];
}

export interface TextToken {
  id: number;
  text: string;
  start: number;
  end: number;
  isChinese: boolean;
  isNewline: boolean;
  isWordLike: boolean;
}

const HAN_SINGLE_REGEX = /^\p{Script=Han}$/u;
const HAN_ANY_REGEX = /\p{Script=Han}/u;
const HAN_GLOBAL_REGEX = /\p{Script=Han}/gu;

const TONE_MARKS: Record<string, [string, string, string, string, string]> = {
  a: ["ā", "á", "ǎ", "à", "a"],
  e: ["ē", "é", "ě", "è", "e"],
  i: ["ī", "í", "ǐ", "ì", "i"],
  o: ["ō", "ó", "ǒ", "ò", "o"],
  u: ["ū", "ú", "ǔ", "ù", "u"],
  ü: ["ǖ", "ǘ", "ǚ", "ǜ", "ü"],
};

let cachedSegmenter: Intl.Segmenter | null = null;

function getSegmenter(): Intl.Segmenter {
  if (!cachedSegmenter) {
    cachedSegmenter = new Intl.Segmenter("zh-CN", { granularity: "word" });
  }
  return cachedSegmenter;
}

export function isChineseChar(ch: string): boolean {
  return HAN_SINGLE_REGEX.test(ch);
}

export function containsChinese(text: string): boolean {
  return HAN_ANY_REGEX.test(text);
}

export function extractUniqueHanzi(text: string): string[] {
  const matches = text.match(HAN_GLOBAL_REGEX);
  if (!matches) return [];
  return Array.from(new Set(matches));
}

export function normalizeToneNumber(num: number): ToneNumber {
  if (num === 1 || num === 2 || num === 3 || num === 4) return num;
  return 5;
}

export function toneClassName(tone: ToneNumber): string {
  return `tone-${tone}`;
}

/**
 * Convert a single numbered pinyin syllable (e.g. "qing2", "lu:4", "huan5")
 * into tone-marked pinyin + tone number.
 */
export function numberedSyllableToMarked(raw: string): {
  syllable: string;
  tone: ToneNumber;
} {
  const cleaned = raw.trim().replace(/u:/gi, "ü").replace(/v/g, "ü");
  const toneMatch = /([1-5])$/.exec(cleaned);
  const tone = normalizeToneNumber(toneMatch ? Number(toneMatch[1]) : 5);
  const base = toneMatch ? cleaned.slice(0, -1) : cleaned;

  if (tone === 5 || !base) {
    return { syllable: base, tone: 5 };
  }

  const lower = base.toLowerCase();
  const toneIdx = tone - 1;

  // Standard pinyin tone placement rule: a/e -> ou -> last vowel
  let vowelPos = -1;
  const aPos = lower.indexOf("a");
  const ePos = lower.indexOf("e");
  const ouPos = lower.indexOf("ou");

  if (aPos !== -1) {
    vowelPos = aPos;
  } else if (ePos !== -1) {
    vowelPos = ePos;
  } else if (ouPos !== -1) {
    vowelPos = ouPos;
  } else {
    for (let i = lower.length - 1; i >= 0; i--) {
      if (lower[i] in TONE_MARKS) {
        vowelPos = i;
        break;
      }
    }
  }

  if (vowelPos === -1) {
    return { syllable: base, tone };
  }

  const vowel = lower[vowelPos];
  const isUpper = base[vowelPos] !== vowel;
  const marked = TONE_MARKS[vowel][toneIdx];
  const replacement = isUpper ? marked.toUpperCase() : marked;

  return {
    syllable: base.slice(0, vowelPos) + replacement + base.slice(vowelPos + 1),
    tone,
  };
}

/**
 * Parse a CC-CEDICT space-separated numbered pinyin string (e.g. "xi3 huan5")
 * into tone-marked syllables with tones.
 */
export function parseNumberedPinyin(
  numbered: string
): Array<{ syllable: string; tone: ToneNumber }> {
  return numbered
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(numberedSyllableToMarked);
}

/**
 * Parse user-entered or already-marked pinyin string into syllables with inferred tones.
 */
export function parseMarkedPinyin(
  marked: string
): Array<{ syllable: string; tone: ToneNumber }> {
  const toneLookup: Array<[RegExp, ToneNumber]> = [
    [/[āēīōūǖĀĒĪŌŪǕ]/, 1],
    [/[áéíóúǘÁÉÍÓÚǗ]/, 2],
    [/[ǎěǐǒǔǚǍĚǏǑǓǙ]/, 3],
    [/[àèìòùǜÀÈÌÒÙǛ]/, 4],
  ];

  return marked
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => {
      if (/[1-5]$/.test(part)) {
        return numberedSyllableToMarked(part);
      }
      for (const [regex, tone] of toneLookup) {
        if (regex.test(part)) return { syllable: part, tone };
      }
      return { syllable: part, tone: 5 };
    });
}

/**
 * Analyze contextual pinyin & polyphony for a Chinese word using pinyin-pro.
 * Optionally uses surrounding sentence context to improve polyphone disambiguation.
 */
export function analyzePinyin(
  word: string,
  sentenceContext?: string
): PinyinAnalysis {
  const chars = Array.from(word);

  // Use sentence context when available to disambiguate polyphones (e.g. 银行 vs 行动)
  let rawItems = pinyin(word, { type: "all", toneSandhi: false });
  if (sentenceContext && sentenceContext.includes(word)) {
    const startIdx = sentenceContext.indexOf(word);
    const sentenceItems = pinyin(sentenceContext, {
      type: "all",
      toneSandhi: false,
    });
    const slice = sentenceItems.slice(startIdx, startIdx + chars.length);
    if (
      slice.length === chars.length &&
      slice.map((item) => item.origin).join("") === word
    ) {
      rawItems = slice;
    }
  }

  const syllables: PinyinSyllable[] = rawItems.map((item) => ({
    char: item.origin,
    pinyin: item.pinyin || item.origin,
    tone: normalizeToneNumber(item.num),
  }));

  const fullPinyin = syllables.map((s) => s.pinyin).join(" ");

  // Detect polyphony per character
  const polyMatrix = polyphonic(word, { type: "array" });
  let isPolyphone = false;
  const alternatives: string[] = [];

  if (chars.length === 1) {
    const readings = Array.from(new Set((polyMatrix[0] ?? []).filter(Boolean)));
    if (readings.length > 1) {
      isPolyphone = true;
      alternatives.push(...readings);
    }
  } else {
    // For multi-char words, check if any constituent char is polyphonic
    const altSet = new Set<string>();
    polyMatrix.forEach((readings, idx) => {
      const unique = Array.from(new Set(readings.filter(Boolean)));
      if (unique.length > 1) {
        isPolyphone = true;
        for (const altReading of unique) {
          if (altReading !== syllables[idx]?.pinyin) {
            const candidate = syllables
              .map((s, i) => (i === idx ? altReading : s.pinyin))
              .join(" ");
            altSet.add(candidate);
          }
        }
      }
    });
    alternatives.push(...Array.from(altSet).slice(0, 6));
  }

  return {
    word,
    fullPinyin,
    syllables,
    isPolyphone,
    alternatives,
  };
}

/**
 * Refine an Intl.Segmenter Chinese token when it isn't in the dictionary
 * (e.g. "今天是" -> ["今天", "是"], "很好" -> ["很", "好"], "都在" -> ["都", "在"]).
 */
function refineChineseSegment(
  segment: string,
  hasDictEntry?: (word: string) => boolean
): string[] {
  if (!hasDictEntry) return [segment];
  const chars = Array.from(segment);
  if (chars.length <= 1 || hasDictEntry(segment)) return [segment];

  const parts: string[] = [];
  let i = 0;
  while (i < chars.length) {
    let matchedLen = 1;
    const maxLen = Math.min(chars.length - i, 8);
    for (let len = maxLen; len >= 2; len--) {
      const candidate = chars.slice(i, i + len).join("");
      if (hasDictEntry(candidate)) {
        matchedLen = len;
        break;
      }
    }
    parts.push(chars.slice(i, i + matchedLen).join(""));
    i += matchedLen;
  }
  return parts;
}

/**
 * Segment Simplified Chinese text into clickable tokens using Intl.Segmenter,
 * while prioritizing user-saved multi-character terms (longest-match override)
 * and refining unknown ICU chunks (e.g. "很好", "都在", "今天是") into
 * dictionary-backed words when `hasDictEntry` is provided.
 */
export function tokenize(
  text: string,
  customWords?: Set<string>,
  hasDictEntry?: (word: string) => boolean
): TextToken[] {
  const tokens: TextToken[] = [];
  let tokenId = 0;

  // Build max length for custom multi-char terms
  let maxCustomLen = 0;
  const multiCharCustom = new Set<string>();
  if (customWords) {
    for (const w of customWords) {
      const len = Array.from(w).length;
      if (len >= 2 && containsChinese(w)) {
        multiCharCustom.add(w);
        if (len > maxCustomLen) maxCustomLen = len;
      }
    }
  }

  const pushSegmentedChunk = (chunkText: string, baseOffset: number) => {
    const segmenter = getSegmenter();
    for (const seg of segmenter.segment(chunkText)) {
      const isZh = containsChinese(seg.segment);
      if (!isZh) {
        tokens.push({
          id: tokenId++,
          text: seg.segment,
          start: baseOffset + seg.index,
          end: baseOffset + seg.index + seg.segment.length,
          isChinese: false,
          isNewline: false,
          isWordLike: Boolean(seg.isWordLike),
        });
        continue;
      }

      const pieces = refineChineseSegment(seg.segment, hasDictEntry);
      let pieceOffset = baseOffset + seg.index;
      for (const piece of pieces) {
        tokens.push({
          id: tokenId++,
          text: piece,
          start: pieceOffset,
          end: pieceOffset + piece.length,
          isChinese: true,
          isNewline: false,
          isWordLike: true,
        });
        pieceOffset += piece.length;
      }
    }
  };

  // Split by newlines first so paragraphs are preserved cleanly
  const lines = text.split("\n");
  let cursor = 0;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    const lineStart = cursor;

    if (line.length > 0) {
      if (multiCharCustom.size === 0) {
        pushSegmentedChunk(line, lineStart);
      } else {
        // Hybrid pass: find non-overlapping custom multi-char matches, segment gaps
        let pos = 0;
        let gapStart = 0;

        const flushGap = (gapEnd: number) => {
          if (gapEnd <= gapStart) return;
          pushSegmentedChunk(line.slice(gapStart, gapEnd), lineStart + gapStart);
        };

        while (pos < line.length) {
          let matched: string | null = null;
          for (let len = Math.min(maxCustomLen, line.length - pos); len >= 2; len--) {
            const slice = line.slice(pos, pos + len);
            if (multiCharCustom.has(slice)) {
              matched = slice;
              break;
            }
          }

          if (matched) {
            flushGap(pos);
            tokens.push({
              id: tokenId++,
              text: matched,
              start: lineStart + pos,
              end: lineStart + pos + matched.length,
              isChinese: true,
              isNewline: false,
              isWordLike: true,
            });
            pos += matched.length;
            gapStart = pos;
          } else {
            pos++;
          }
        }
        flushGap(line.length);
      }
    }

    cursor += line.length;

    if (lineIdx < lines.length - 1) {
      tokens.push({
        id: tokenId++,
        text: "\n",
        start: cursor,
        end: cursor + 1,
        isChinese: false,
        isNewline: true,
        isWordLike: false,
      });
      cursor += 1;
    }
  }

  return tokens;
}

/**
 * Extract the surrounding sentence around a [start, end) character span.
 */
export function extractSentenceAtOffset(
  text: string,
  start: number,
  end: number
): string {
  const delimiters = new Set(["。", "！", "？", "!", "?", "\n", "；", ";"]);

  let left = start;
  while (left > 0 && !delimiters.has(text[left - 1])) {
    left--;
  }

  let right = end;
  while (right < text.length && !delimiters.has(text[right])) {
    right++;
  }
  if (right < text.length && text[right] !== "\n") {
    right++;
  }

  return text.slice(left, right).trim();
}
