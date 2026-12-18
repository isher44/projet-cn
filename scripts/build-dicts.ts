import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, gunzipSync, gzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const CACHE_DIR = join(ROOT, ".cache", "dicts");
const OUT_DIR = join(ROOT, "public", "data");
const DICT_VERSION = "2026.02-v5";

const SOURCES = {
  cedictGz:
    "https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz",
  subtlexZip:
    "https://www.ugent.be/pp/experimentele-psychologie/en/research/documents/subtlexch/subtlexchwf.zip",
  hskJson:
    "https://raw.githubusercontent.com/drkameleon/complete-hsk-vocabulary/main/complete.min.json",
  makeMeAHanzi:
    "https://raw.githubusercontent.com/skishore/makemeahanzi/master/dictionary.txt",
  kaikkiZhGz:
    "https://kaikki.org/dictionary/Chinese/kaikki.org-dictionary-Chinese.jsonl.gz",
};

interface CompactDictEntry {
  /** Readings: [numberedOrMarkedPinyin, englishDefinitions[]] */
  r: Array<[string, string[]]>;
  /** SUBTLEX-CH frequency rank (1 = most frequent) */
  f?: number;
  /** HSK level 1..6 */
  h?: number;
  /** Part-of-speech tags merged from Kaikki/Wiktionary (e.g. "verb", "noun") */
  p?: string[];
  /** Supplemental concise English glosses from Kaikki/Wiktionary */
  k?: string[];
}

interface CompactHanziEntry {
  d?: string;
  p?: string[];
  r?: string;
  dc?: string;
  c?: string[];
  e?: {
    t?: string;
    h?: string;
    ph?: string;
    se?: string;
  };
}

const HAN_CHAR_REGEX = /\p{Script=Han}/gu;
const ONLY_HAN_REGEX = /^\p{Script=Han}+$/u;

// Dialect tags: only reject a sense if it has one of these AND does NOT also tag "mandarin"
const DIALECT_ONLY_TAGS = new Set([
  "cantonese",
  "hong-kong",
  "min-nan",
  "hokkien",
  "taiwanese-hokkien",
  "teochew",
  "hakka",
  "wu",
  "shanghainese",
  "gan",
  "xiang",
  "jin",
  "min",
  "min-dong",
  "min-bei",
  "min-zhong",
  "coastal-min",
  "puxian-min",
  "leizhou",
  "hainanese",
  "pinghua",
]);

// Always-skip sense tags (non-modern, redirects, parser artifacts)
const SKIP_SENSE_TAGS = new Set([
  "archaic",
  "obsolete",
  "classical",
  "literary",
  "historical",
  "form-of",
  "alt-of",
  "soft-redirect",
  "no-gloss",
  "empty-gloss",
  "error-lua-timeout",
]);

const POS_NORMALIZATION: Record<string, string> = {
  noun: "noun",
  verb: "verb",
  adj: "adj",
  adv: "adv",
  pron: "pron",
  prep: "prep",
  conj: "conj",
  particle: "particle",
  classifier: "classifier",
  num: "num",
  det: "det",
  intj: "intj",
  phrase: "phrase",
  proverb: "idiom",
  idiom: "idiom",
  name: "name",
  suffix: "suffix",
  prefix: "prefix",
};

async function downloadToCache(url: string, filename: string): Promise<string> {
  mkdirSync(CACHE_DIR, { recursive: true });
  const target = join(CACHE_DIR, filename);
  if (existsSync(target)) {
    console.log(`[cache] Using ${filename}`);
    return target;
  }

  console.log(`[download] Fetching ${url} ...`);
  const res = await fetch(url, {
    headers: { "User-Agent": "HanziFlow-DictBuilder/2.0" },
  });
  if (!res.ok || !res.body) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }

  const tmpPath = `${target}.tmp`;
  try {
    const nodeStream = Readable.fromWeb(
      res.body as Parameters<typeof Readable.fromWeb>[0]
    );
    await pipeline(nodeStream, createWriteStream(tmpPath));
    renameSync(tmpPath, target);
  } catch (err) {
    if (existsSync(tmpPath)) unlinkSync(tmpPath);
    throw err;
  }

  const sizeMB = (readFileSync(target).byteLength / 1024 / 1024).toFixed(2);
  console.log(`[download] Saved ${filename} (${sizeMB} MB)`);
  return target;
}

function parseHsk(hskPath: string): {
  hskLevels: Map<string, number>;
  hskFallbackFreq: Map<string, number>;
  hsk1Words: string[];
} {
  interface RawHskItem {
    simplified?: string;
    s?: string;
    level?: string[];
    l?: string[];
    frequency?: number;
    q?: number;
  }

  const raw = JSON.parse(readFileSync(hskPath, "utf8")) as RawHskItem[];
  const hskLevels = new Map<string, number>();
  const hskFallbackFreq = new Map<string, number>();
  const hsk1Words: string[] = [];

  for (const item of raw) {
    const word = item.simplified ?? item.s;
    const levels = item.level ?? item.l ?? [];
    const freq = item.frequency ?? item.q;
    if (!word) continue;

    let bestLevel: number | undefined;
    for (const tag of levels) {
      const oldMatch = /^(?:old-|o)(\d)$/.exec(tag);
      if (oldMatch) {
        const lvl = Number(oldMatch[1]);
        if (lvl >= 1 && lvl <= 6 && (!bestLevel || lvl < bestLevel)) {
          bestLevel = lvl;
        }
      }
    }
    if (!bestLevel) {
      for (const tag of levels) {
        const newMatch = /^(?:new-|n)(\d)$/.exec(tag);
        if (newMatch) {
          const lvl = Number(newMatch[1]);
          if (lvl >= 1 && lvl <= 6 && (!bestLevel || lvl < bestLevel)) {
            bestLevel = lvl;
          }
        }
      }
    }

    if (bestLevel) {
      const prev = hskLevels.get(word);
      if (!prev || bestLevel < prev) {
        hskLevels.set(word, bestLevel);
      }
      if (bestLevel === 1 && !hsk1Words.includes(word)) {
        hsk1Words.push(word);
      }
    }
    if (typeof freq === "number" && freq > 0 && !hskFallbackFreq.has(word)) {
      hskFallbackFreq.set(word, freq);
    }
  }

  console.log(
    `[hsk] Parsed ${hskLevels.size} HSK 1-6 entries (${hsk1Words.length} HSK 1 words)`
  );
  return { hskLevels, hskFallbackFreq, hsk1Words };
}

function parseSubtlex(zipPath: string): Map<string, number> {
  const extractDir = join(CACHE_DIR, "subtlex_extracted");
  mkdirSync(extractDir, { recursive: true });

  const expectedFile = join(extractDir, "SUBTLEX-CH-WF");
  if (!existsSync(expectedFile)) {
    if (process.platform === "win32") {
      execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-Command",
          `Expand-Archive -Path "${zipPath}" -DestinationPath "${extractDir}" -Force`,
        ],
        { stdio: "inherit" }
      );
    } else {
      execFileSync("unzip", ["-o", zipPath, "-d", extractDir], {
        stdio: "inherit",
      });
    }
  }

  const extractedFiles = readdirSync(extractDir).filter(
    (name) => !name.startsWith(".") && !name.endsWith(".zip")
  );
  const dataFile =
    extractedFiles.length > 0 ? join(extractDir, extractedFiles[0]) : undefined;
  if (!dataFile) {
    throw new Error(`SUBTLEX-CH-WF file not found in ${extractDir}`);
  }

  const rawBuf = readFileSync(dataFile);
  let text = new TextDecoder("gb18030").decode(rawBuf);
  if (!text.includes("的")) {
    text = new TextDecoder("utf-8").decode(rawBuf);
  }

  const freqMap = new Map<string, number>();
  const lines = text.split(/\r?\n/);
  let rank = 0;

  for (const line of lines) {
    if (!line.trim()) continue;
    const parts = line.split("\t");
    if (parts.length < 2) continue;
    const word = parts[0].trim();
    const count = Number(parts[1]);
    if (!word || Number.isNaN(count) || count <= 0) continue;
    if (!HAN_CHAR_REGEX.test(word)) continue;
    HAN_CHAR_REGEX.lastIndex = 0;

    rank++;
    if (!freqMap.has(word)) {
      freqMap.set(word, rank);
    }
  }

  console.log(`[subtlex] Parsed ${freqMap.size} word frequency ranks`);
  return freqMap;
}

function parseCedict(
  gzPath: string,
  subtlexRanks: Map<string, number>,
  hskLevels: Map<string, number>,
  hskFallbackFreq: Map<string, number>
): {
  entries: Record<string, CompactDictEntry>;
  tradToSimp: Map<string, Set<string>>;
} {
  const rawText = gunzipSync(readFileSync(gzPath)).toString("utf8");
  const lines = rawText.split(/\r?\n/);
  const lineRegex = /^(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+\/(.+)\/\s*$/;

  const entries: Record<string, CompactDictEntry> = {};
  const tradToSimp = new Map<string, Set<string>>();

  for (const line of lines) {
    if (!line || line.startsWith("#")) continue;
    const match = lineRegex.exec(line);
    if (!match) continue;

    const traditional = match[1];
    const simplified = match[2];
    const pinyin = match[3].trim();
    const defs = match[4]
      .split("/")
      .map((d) => d.trim())
      .filter(Boolean);

    if (defs.length === 0) continue;

    if (traditional !== simplified) {
      let bucket = tradToSimp.get(traditional);
      if (!bucket) {
        bucket = new Set<string>();
        tradToSimp.set(traditional, bucket);
      }
      bucket.add(simplified);
    }

    let entry = entries[simplified];
    if (!entry) {
      const f =
        subtlexRanks.get(simplified) ?? hskFallbackFreq.get(simplified);
      const h = hskLevels.get(simplified);
      entry = {
        r: [],
        ...(f !== undefined ? { f } : {}),
        ...(h !== undefined ? { h } : {}),
      };
      entries[simplified] = entry;
    }

    const existingReading = entry.r.find(
      ([existingPinyin]) => existingPinyin.toLowerCase() === pinyin.toLowerCase()
    );
    if (existingReading) {
      for (const d of defs) {
        if (!existingReading[1].includes(d) && existingReading[1].length < 8) {
          existingReading[1].push(d);
        }
      }
    } else {
      entry.r.push([pinyin, defs.slice(0, 8)]);
    }
  }

  console.log(
    `[cedict] Built ${Object.keys(entries).length} simplified dictionary entries (${tradToSimp.size} traditional->simplified mappings)`
  );
  return { entries, tradToSimp };
}

const EN_STOPWORDS = new Set([
  "to",
  "be",
  "a",
  "an",
  "the",
  "of",
  "in",
  "on",
  "at",
  "for",
  "with",
  "by",
  "as",
  "or",
  "and",
  "sb",
  "sth",
  "someone",
  "something",
  "somebody",
  "oneself",
  "one",
]);

const SUBGLOSS_OVERLAP_THRESHOLD = 0.65;

/**
 * Split an English gloss into normalized sub-gloss token lists,
 * stripping parenthetical annotations (e.g. "(CL:...)", "(coll.)") and stopwords.
 */
function extractNormalizedSubglosses(gloss: string): string[][] {
  const withoutParens = gloss.replace(/\([^)]*\)/g, " ");
  return withoutParens
    .split(/[;,/]/)
    .map((part) =>
      part
        .toLowerCase()
        .replace(/[^a-z0-9\s'-]+/g, " ")
        .split(/\s+/)
        .filter((tok) => tok.length > 0 && !EN_STOPWORDS.has(tok))
    )
    .filter((tokens) => tokens.length > 0);
}

function isSubglossCovered(
  candidateTokens: string[],
  referenceSubglosses: string[][]
): boolean {
  const candKey = candidateTokens.join(" ");
  for (const ref of referenceSubglosses) {
    if (ref.join(" ") === candKey) return true;
    const refSet = new Set(ref);
    let hits = 0;
    for (const tok of candidateTokens) {
      if (refSet.has(tok)) hits++;
    }
    if (hits / candidateTokens.length >= 0.75) {
      // Avoid marking a long specific phrase as covered by an unrelated super-long phrase unless proportional
      if (candidateTokens.length === 1 || hits / ref.length >= 0.5) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Compute fraction [0..1] of a candidate gloss's sub-glosses already covered
 * by a reference list of normalized sub-glosses.
 */
function computeSubglossOverlap(
  candidateGloss: string,
  referenceSubglosses: string[][]
): number {
  const candSubglosses = extractNormalizedSubglosses(candidateGloss);
  if (candSubglosses.length === 0) return 1;

  let covered = 0;
  for (const sub of candSubglosses) {
    if (isSubglossCovered(sub, referenceSubglosses)) {
      covered++;
    }
  }
  return covered / candSubglosses.length;
}

/**
 * Deduplicate a list of glosses against each other using the same sub-gloss overlap metric.
 */
function deduplicateGlossList(glosses: string[], maxCount: number): string[] {
  const kept: string[] = [];
  const keptSubglosses: string[][] = [];

  for (const g of glosses) {
    if (kept.length >= maxCount) break;
    if (
      keptSubglosses.length > 0 &&
      computeSubglossOverlap(g, keptSubglosses) >= SUBGLOSS_OVERLAP_THRESHOLD
    ) {
      continue;
    }
    kept.push(g);
    keptSubglosses.push(...extractNormalizedSubglosses(g));
  }
  return kept;
}

function cleanKaikkiGloss(raw: string): string | null {
  let trimmed = raw
    .trim()
    .replace(/\s*\(Classifier:[^)]*\)/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!trimmed || trimmed.length > 180) return null;
  if (
    /^For pronunciation and definitions of/i.test(trimmed) ||
    /^Alternative form of/i.test(trimmed) ||
    /^Simplified form of/i.test(trimmed) ||
    /^Variant of/i.test(trimmed) ||
    /^Obsolete form of/i.test(trimmed) ||
    /^Archaic form of/i.test(trimmed) ||
    /^Short for /i.test(trimmed) ||
    /^(?:a )?surname\b/i.test(trimmed) ||
    /^Used other than figuratively or idiomatically/i.test(trimmed) ||
    /^only used in /i.test(trimmed) ||
    /^\(no meaning/i.test(trimmed)
  ) {
    return null;
  }
  // Remove trailing semicolon/punctuation artifacts after stripping classifier
  trimmed = trimmed.replace(/[;,\s]+$/, "");
  return trimmed || null;
}

function inferCharacterPos(glosses: string[], senseTagsList: string[][]): string | undefined {
  const flatTags = new Set(senseTagsList.flat().map((t) => t.toLowerCase()));
  if (flatTags.has("copulative") || flatTags.has("transitive") || flatTags.has("intransitive")) {
    return "verb";
  }
  const first = glosses[0]?.toLowerCase() ?? "";
  if (first.startsWith("to ")) return "verb";
  if (/\bparticle\b/.test(first)) return "particle";
  if (/\bclassifier\b|\bmeasure word\b/.test(first)) return "classifier";
  return undefined;
}

interface KaikkiRecord {
  word?: string;
  pos?: string;
  tags?: string[];
  forms?: Array<{ form?: string; tags?: string[] }>;
  sounds?: Array<{ zh_pron?: string; tags?: string[] }>;
  senses?: Array<{
    glosses?: string[];
    tags?: string[];
    form_of?: unknown[];
    alt_of?: unknown[];
  }>;
}

/**
 * Stream-parse Kaikki.org Chinese Wiktionary dump and merge filtered Mandarin
 * POS tags & concise English glosses into dictEntries while staying within
 * the static JSON size budget (~3-5 MB gzipped).
 */
async function mergeKaikkiIntoDict(
  kaikkiGzPath: string,
  entries: Record<string, CompactDictEntry>,
  tradToSimp: Map<string, Set<string>>,
  subtlexRanks: Map<string, number>,
  hskLevels: Map<string, number>
): Promise<void> {
  const rl = createInterface({
    input: createReadStream(kaikkiGzPath).pipe(createGunzip()),
    crlfDelay: Infinity,
  });

  let totalLines = 0;
  let enrichedExisting = 0;
  let addedNew = 0;
  let posAdded = 0;

  // Collect raw Kaikki glosses per existing target across all records before finalizing deduplication
  const kaikkiGlossPool = new Map<string, string[]>();

  for await (const line of rl) {
    totalLines++;
    if (!line.trim()) continue;

    let obj: KaikkiRecord;
    try {
      obj = JSON.parse(line) as KaikkiRecord;
    } catch {
      continue;
    }

    if (!obj.word || !ONLY_HAN_REGEX.test(obj.word)) continue;
    if (obj.pos === "soft-redirect") continue;

    // Resolve simplified form(s):
    // 1. Always consult CC-CEDICT's authoritative traditional -> simplified map
    // 2. Also inspect Kaikki forms[], ignoring non-standard / alternative / Second-Round (1977) variants
    const simplifiedTargets = new Set<string>();
    let hasTrueSimplifiedVariant = false;
    const cedictSimps = tradToSimp.get(obj.word);
    if (cedictSimps && cedictSimps.size > 0) {
      for (const s of cedictSimps) simplifiedTargets.add(s);
      hasTrueSimplifiedVariant = true;
    }
    if (obj.forms) {
      for (const f of obj.forms) {
        if (!f.form || !ONLY_HAN_REGEX.test(f.form)) continue;
        const lowerTags = (f.tags ?? []).map((t) => t.toLowerCase());
        const isSimplified =
          lowerTags.includes("simplified-chinese") ||
          lowerTags.includes("simplified");
        const isNonStandard =
          lowerTags.includes("alternative") ||
          lowerTags.includes("second-round-simplified-chinese") ||
          lowerTags.includes("internet") ||
          lowerTags.includes("dated") ||
          lowerTags.includes("archaic") ||
          lowerTags.includes("obsolete") ||
          lowerTags.includes("nonstandard") ||
          lowerTags.includes("dialectal");
        if (isSimplified && !isNonStandard) {
          simplifiedTargets.add(f.form);
          hasTrueSimplifiedVariant = true;
        }
      }
    }
    // Keep headword itself if it wasn't mapped or if it also exists directly as a simplified entry (e.g. 后/面/发)
    if (!hasTrueSimplifiedVariant || entries[obj.word]) {
      simplifiedTargets.add(obj.word);
    }

    // Filter targets down to words already in CC-CEDICT, HSK, or top 25k SUBTLEX-CH
    const matchedTargets: string[] = [];
    for (const target of simplifiedTargets) {
      if (
        entries[target] ||
        hskLevels.has(target) ||
        (subtlexRanks.get(target) ?? Infinity) <= 25_000
      ) {
        matchedTargets.push(target);
      }
    }
    if (matchedTargets.length === 0) continue;

    // Require Mandarin Pinyin sound when available
    let mandarinPinyin: string | undefined;
    if (obj.sounds) {
      for (const s of obj.sounds) {
        const sTags = s.tags ?? [];
        if (
          s.zh_pron &&
          sTags.includes("Mandarin") &&
          sTags.includes("Pinyin") &&
          !sTags.includes("erhua")
        ) {
          mandarinPinyin = s.zh_pron.trim();
          break;
        }
      }
    }

    // Extract clean modern Mandarin English glosses
    const glosses: string[] = [];
    const validSenseTags: string[][] = [];
    for (const sense of obj.senses ?? []) {
      if (sense.form_of?.length || sense.alt_of?.length) continue;
      const lowerTags = (sense.tags ?? []).map((t) => t.toLowerCase());
      if (lowerTags.some((t) => SKIP_SENSE_TAGS.has(t))) continue;

      const explicitlyMandarin =
        lowerTags.includes("mandarin") ||
        lowerTags.includes("standard-chinese");
      const hasDialectTag = lowerTags.some((t) => DIALECT_ONLY_TAGS.has(t));
      if (hasDialectTag && !explicitlyMandarin) continue;

      if (!sense.glosses || sense.glosses.length === 0) continue;
      // Prefer the most specific nested gloss (last element) when present
      const rawGloss = sense.glosses[sense.glosses.length - 1];
      if (!rawGloss) continue;
      const cleaned = cleanKaikkiGloss(rawGloss);
      if (cleaned && !glosses.includes(cleaned)) {
        glosses.push(cleaned);
        validSenseTags.push(sense.tags ?? []);
        if (glosses.length >= 4) break;
      }
    }

    // Never attach a POS tag from a purely dialectal/obsolete record with 0 valid Mandarin senses
    if (glosses.length === 0) continue;

    const normalizedPos =
      obj.pos === "character"
        ? inferCharacterPos(glosses, validSenseTags)
        : obj.pos
          ? POS_NORMALIZATION[obj.pos]
          : undefined;

    for (const target of matchedTargets) {
      const existing = entries[target];
      const freq = subtlexRanks.get(target);
      const hsk = hskLevels.get(target);

      if (existing) {
        // Avoid polluting common words with foreign proper-noun entries (e.g. 高兴 -> Korean county Goheung)
        if (
          obj.pos === "name" &&
          (hsk !== undefined || (freq !== undefined && freq <= 10_000))
        ) {
          continue;
        }

        // 1. Merge normalized POS tags (tiny footprint, high pedagogical value)
        if (normalizedPos) {
          if (!existing.p) existing.p = [];
          if (!existing.p.includes(normalizedPos) && existing.p.length < 3) {
            existing.p.push(normalizedPos);
            posAdded++;
          }
        }

        // 2. Pool Kaikki glosses for HSK / top 20k frequent words / single-char core Hanzi
        const charLen = Array.from(target).length;
        const isHighValueWord =
          hsk !== undefined ||
          (freq !== undefined && freq <= 20_000) ||
          charLen === 1;
        if (isHighValueWord && glosses.length > 0) {
          let pool = kaikkiGlossPool.get(target);
          if (!pool) {
            pool = [];
            kaikkiGlossPool.set(target, pool);
          }
          for (const g of glosses) {
            if (pool.length >= 8) break;
            if (!pool.includes(g)) pool.push(g);
          }
        }
      } else if (mandarinPinyin && glosses.length > 0) {
        // New modern word present in SUBTLEX-CH / HSK + Kaikki but absent from CC-CEDICT
        entries[target] = {
          r: [[mandarinPinyin, deduplicateGlossList(glosses, 4)]],
          ...(freq !== undefined ? { f: freq } : {}),
          ...(hsk !== undefined ? { h: hsk } : {}),
          ...(normalizedPos ? { p: [normalizedPos] } : {}),
        };
        addedNew++;
      }
    }
  }

  // Finalize Kaikki glosses per entry using sub-gloss overlap deduplication:
  // - Single-reading entries (r.length === 1): store clean, complete Kaikki glosses in `k`
  //   whenever Kaikki adds genuinely novel senses (< 65% overlap) or substantially richer wording,
  //   so UI can show Kaikki as the clean primary block and collapse CC-CEDICT under <details>.
  // - Polyphone entries (r.length > 1): keep CC-CEDICT grouped by Pinyin as primary, and store
  //   in `k` ONLY non-redundant supplemental Kaikki glosses (< 65% overlap) for <details>.
  let singlePrimaryCount = 0;
  let polySupplementalCount = 0;

  for (const [target, rawPool] of kaikkiGlossPool.entries()) {
    const existing = entries[target];
    if (!existing || rawPool.length === 0) continue;

    const cedictDefs = existing.r.flatMap(([, defs]) => defs);
    const cedictSubglosses = cedictDefs.flatMap(extractNormalizedSubglosses);
    const uniqueKaikki = deduplicateGlossList(rawPool, 4);
    if (uniqueKaikki.length === 0) continue;

    const novelKaikki = uniqueKaikki.filter(
      (g) => computeSubglossOverlap(g, cedictSubglosses) < SUBGLOSS_OVERLAP_THRESHOLD
    );

    if (existing.r.length === 1) {
      // Check if Kaikki brings novel meaning or meaningfully fuller phrasing
      const cedictCharLen = cedictDefs.join("; ").replace(/\([^)]*\)/g, "").trim().length;
      const kaikkiCharLen = uniqueKaikki.slice(0, 3).join("; ").length;
      const hasRicherPhrasing =
        kaikkiCharLen >= cedictCharLen + 18 && uniqueKaikki[0].length >= 12;

      if (novelKaikki.length > 0 || hasRicherPhrasing) {
        // Keep complete top Kaikki senses (max 3) so primary display never loses the core meaning
        existing.k = uniqueKaikki.slice(0, 3);
        enrichedExisting++;
        singlePrimaryCount++;
      }
    } else {
      // Polyphone: only keep genuinely non-redundant supplemental glosses
      if (novelKaikki.length > 0) {
        existing.k = novelKaikki.slice(0, 3);
        enrichedExisting++;
        polySupplementalCount++;
      }
    }
  }

  console.log(
    `[kaikki] Streamed ${totalLines.toLocaleString("en-US")} lines -> POS tags added: ${posAdded.toLocaleString("en-US")}, enriched entries: ${enrichedExisting.toLocaleString("en-US")} (${singlePrimaryCount.toLocaleString("en-US")} single-reading primary, ${polySupplementalCount.toLocaleString("en-US")} polyphone supplemental), new entries added: ${addedNew.toLocaleString("en-US")}`
  );
}

function parseMakeMeAHanzi(txtPath: string): Record<string, CompactHanziEntry> {
  interface RawHanzi {
    character: string;
    definition?: string;
    pinyin?: string[];
    decomposition?: string;
    etymology?: {
      type?: string;
      hint?: string;
      phonetic?: string;
      semantic?: string;
    };
    radical?: string;
  }

  const lines = readFileSync(txtPath, "utf8").split(/\r?\n/);
  const chars: Record<string, CompactHanziEntry> = {};

  for (const line of lines) {
    if (!line.trim()) continue;
    const raw = JSON.parse(line) as RawHanzi;
    if (!raw.character) continue;

    const componentSet = new Set<string>();
    const addComponents = (str?: string) => {
      if (!str) return;
      const matches = str.match(HAN_CHAR_REGEX);
      if (!matches) return;
      for (const ch of matches) {
        if (ch !== raw.character) {
          componentSet.add(ch);
        }
      }
    };

    addComponents(raw.decomposition);
    addComponents(raw.radical);
    addComponents(raw.etymology?.phonetic);
    addComponents(raw.etymology?.semantic);

    const entry: CompactHanziEntry = {};
    if (raw.definition) entry.d = raw.definition;
    if (raw.pinyin && raw.pinyin.length > 0) entry.p = raw.pinyin;
    if (raw.radical) entry.r = raw.radical;
    if (raw.decomposition && raw.decomposition !== "？") {
      entry.dc = raw.decomposition;
    }
    if (componentSet.size > 0) {
      entry.c = Array.from(componentSet);
    }
    if (raw.etymology) {
      const e: CompactHanziEntry["e"] = {};
      if (raw.etymology.type) e.t = raw.etymology.type;
      if (raw.etymology.hint) e.h = raw.etymology.hint;
      if (raw.etymology.phonetic) e.ph = raw.etymology.phonetic;
      if (raw.etymology.semantic) e.se = raw.etymology.semantic;
      if (Object.keys(e).length > 0) entry.e = e;
    }

    chars[raw.character] = entry;
  }

  console.log(
    `[makemeahanzi] Parsed ${Object.keys(chars).length} Hanzi decomposition records`
  );
  return chars;
}

function buildStarterKit(hsk1Words: string[]) {
  const documents = [
    {
      title: "A0 · 你好，我是新朋友 (Première rencontre)",
      content:
        "你好！我叫小明，我是学生。你叫什么名字？\n今天天气很好，我很高兴认识你。\n我喜欢喝茶，也喜欢看中国电影。你喜欢看电影吗？\n周末我们一起去喝咖啡，好吗？",
    },
    {
      title: "A0 · 在咖啡馆 (Au café)",
      content:
        "今天下午我去了一家很安静的咖啡馆。\n服务员问我：“先生，您想喝点什么？”\n我说：“请给我一杯热茶和一块蛋糕，谢谢。”\n茶很香，蛋糕也不太甜。我在那里看书看了一个小时，觉得非常舒服。",
    },
    {
      title: "A1 · 看中国电影 (Regarder un film chinois)",
      content:
        "昨天晚上，我和朋友在家看了一部很有意思的中国电影。\n电影讲的是一个年轻人在北京生活的故事。虽然他们说话有点快，但是我觉得声音很好听。\n有些词语我还不明白，所以我一边看，一边把重要的新词记下来。\n下次我还想看更多中国电影和电视剧。",
    },
    {
      title: "A1 · 晴天和好心情 (Famille du composant 青)",
      content:
        "今天是晴天，天空很蓝，空气非常清新。\n请进来坐吧！你的心情怎么样？\n清晨我喜欢去公园散步，看看清楚的远山，让自己的精神更好。\n学汉字的时候，如果仔细看部件，很多事情就会慢慢变得清楚。",
    },
  ];

  return {
    version: DICT_VERSION,
    hsk1Words: hsk1Words.slice(0, 150),
    documents,
  };
}

async function main() {
  const skipKaikki = process.argv.includes("--skip-kaikki");
  mkdirSync(OUT_DIR, { recursive: true });

  const [cedictPath, hskPath, hanziPath] = await Promise.all([
    downloadToCache(SOURCES.cedictGz, "cedict.txt.gz"),
    downloadToCache(SOURCES.hskJson, "complete-hsk.min.json"),
    downloadToCache(SOURCES.makeMeAHanzi, "makemeahanzi-dictionary.txt"),
  ]);

  let subtlexRanks = new Map<string, number>();
  try {
    const subtlexZipPath = await downloadToCache(
      SOURCES.subtlexZip,
      "subtlex-ch-wf.zip"
    );
    subtlexRanks = parseSubtlex(subtlexZipPath);
  } catch (err) {
    console.warn(
      "[subtlex] Warning: could not load SUBTLEX-CH-WF, falling back to HSK frequency ranks.",
      err
    );
  }

  const { hskLevels, hskFallbackFreq, hsk1Words } = parseHsk(hskPath);
  const { entries: dictEntries, tradToSimp } = parseCedict(
    cedictPath,
    subtlexRanks,
    hskLevels,
    hskFallbackFreq
  );

  if (!skipKaikki) {
    try {
      const kaikkiPath = await downloadToCache(
        SOURCES.kaikkiZhGz,
        "kaikki-chinese.jsonl.gz"
      );
      await mergeKaikkiIntoDict(
        kaikkiPath,
        dictEntries,
        tradToSimp,
        subtlexRanks,
        hskLevels
      );
    } catch (err) {
      console.warn(
        "[kaikki] Warning: could not merge Kaikki Wiktionary dump, continuing with CC-CEDICT only.",
        err
      );
    }
  } else {
    console.log("[kaikki] Skipped via --skip-kaikki");
  }

  const hanziChars = parseMakeMeAHanzi(hanziPath);

  const dictOut = join(OUT_DIR, "dict-zh.json");
  const hanziOut = join(OUT_DIR, "hanzi-meta.json");
  const starterOut = join(OUT_DIR, "starter-kit.json");

  const dictJson = JSON.stringify({
    version: DICT_VERSION,
    entries: dictEntries,
  });
  const hanziJson = JSON.stringify({
    version: DICT_VERSION,
    chars: hanziChars,
  });

  writeFileSync(dictOut, dictJson);
  writeFileSync(hanziOut, hanziJson);
  writeFileSync(
    starterOut,
    JSON.stringify(buildStarterKit(hsk1Words), null, 2)
  );

  const dictRawMB = (Buffer.byteLength(dictJson) / 1024 / 1024).toFixed(2);
  const dictGzMB = (gzipSync(dictJson).byteLength / 1024 / 1024).toFixed(2);
  const hanziRawMB = (Buffer.byteLength(hanziJson) / 1024 / 1024).toFixed(2);
  const hanziGzKB = Math.round(gzipSync(hanziJson).byteLength / 1024);

  console.log(
    `[done] Wrote dict-zh.json (${dictRawMB} MB raw / ${dictGzMB} MB gzip, ${Object.keys(dictEntries).length.toLocaleString("en-US")} entries), hanzi-meta.json (${hanziRawMB} MB raw / ${hanziGzKB} KB gzip), starter-kit.json`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
