import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const CACHE_DIR = join(ROOT, ".cache", "dicts");
const OUT_DIR = join(ROOT, "public", "data");
const DICT_VERSION = "2026.01-v1";

const SOURCES = {
  cedictGz:
    "https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz",
  subtlexZip:
    "https://www.ugent.be/pp/experimentele-psychologie/en/research/documents/subtlexch/subtlexchwf.zip",
  hskJson:
    "https://raw.githubusercontent.com/drkameleon/complete-hsk-vocabulary/main/complete.min.json",
  makeMeAHanzi:
    "https://raw.githubusercontent.com/skishore/makemeahanzi/master/dictionary.txt",
};

interface CompactDictEntry {
  /** Readings: [numberedOrMarkPinyin, englishDefinitions[]] */
  r: Array<[string, string[]]>;
  /** SUBTLEX-CH frequency rank (1 = most frequent) */
  f?: number;
  /** HSK level 1..6 */
  h?: number;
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

async function downloadToCache(url: string, filename: string): Promise<string> {
  mkdirSync(CACHE_DIR, { recursive: true });
  const target = join(CACHE_DIR, filename);
  if (existsSync(target)) {
    console.log(`[cache] Using ${filename}`);
    return target;
  }

  console.log(`[download] Fetching ${url} ...`);
  const res = await fetch(url, {
    headers: { "User-Agent": "HanziFlow-DictBuilder/1.0" },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  const arrayBuffer = await res.arrayBuffer();
  writeFileSync(target, Buffer.from(arrayBuffer));
  console.log(
    `[download] Saved ${filename} (${(arrayBuffer.byteLength / 1024 / 1024).toFixed(2)} MB)`
  );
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

  // Locate extracted data file
  const extractedFiles = readdirSync(extractDir).filter(
    (name) => !name.startsWith(".") && !name.endsWith(".zip")
  );
  const dataFile =
    extractedFiles.length > 0 ? join(extractDir, extractedFiles[0]) : undefined;
  if (!dataFile) {
    throw new Error(`SUBTLEX-CH-WF file not found in ${extractDir}`);
  }

  const rawBuf = readFileSync(dataFile);
  // Official Ghent SUBTLEX-CH-WF is GB18030 / GBK encoded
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
): Record<string, CompactDictEntry> {
  const rawText = gunzipSync(readFileSync(gzPath)).toString("utf8");
  const lines = rawText.split(/\r?\n/);
  const lineRegex = /^(\S+)\s+(\S+)\s+\[([^\]]+)\]\s+\/(.+)\/\s*$/;

  const entries: Record<string, CompactDictEntry> = {};

  for (const line of lines) {
    if (!line || line.startsWith("#")) continue;
    const match = lineRegex.exec(line);
    if (!match) continue;

    const simplified = match[2];
    const pinyin = match[3].trim();
    const defs = match[4]
      .split("/")
      .map((d) => d.trim())
      .filter(Boolean);

    if (defs.length === 0) continue;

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
    `[cedict] Built ${Object.keys(entries).length} simplified dictionary entries`
  );
  return entries;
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
  const dictEntries = parseCedict(
    cedictPath,
    subtlexRanks,
    hskLevels,
    hskFallbackFreq
  );
  const hanziChars = parseMakeMeAHanzi(hanziPath);

  const dictOut = join(OUT_DIR, "dict-zh.json");
  const hanziOut = join(OUT_DIR, "hanzi-meta.json");
  const starterOut = join(OUT_DIR, "starter-kit.json");

  writeFileSync(
    dictOut,
    JSON.stringify({ version: DICT_VERSION, entries: dictEntries })
  );
  writeFileSync(
    hanziOut,
    JSON.stringify({ version: DICT_VERSION, chars: hanziChars })
  );
  writeFileSync(
    starterOut,
    JSON.stringify(buildStarterKit(hsk1Words), null, 2)
  );

  const dictSizeMB = (readFileSync(dictOut).byteLength / 1024 / 1024).toFixed(2);
  const hanziSizeMB = (readFileSync(hanziOut).byteLength / 1024 / 1024).toFixed(
    2
  );
  console.log(
    `[done] Wrote dict-zh.json (${dictSizeMB} MB raw), hanzi-meta.json (${hanziSizeMB} MB raw), starter-kit.json`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
