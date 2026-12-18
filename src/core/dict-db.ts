export const DICT_VERSION = "2026.02-v5";

export interface DictReading {
  pinyinNumbered: string;
  definitions: string[];
}

export interface DictEntry {
  word: string;
  readings: DictReading[];
  freqRank?: number;
  hskLevel?: number;
  /** Part-of-speech tags merged from Kaikki/Wiktionary */
  pos?: string[];
  /** Supplemental concise English glosses from Kaikki/Wiktionary */
  kaikkiDefs?: string[];
}

export interface HanziEtymology {
  type?: string;
  hint?: string;
  phonetic?: string;
  semantic?: string;
}

export interface HanziMeta {
  char: string;
  definition?: string;
  pinyin: string[];
  radical?: string;
  decomposition?: string;
  components: string[];
  etymology?: HanziEtymology;
}

export interface StarterKit {
  version: string;
  hsk1Words: string[];
  documents: Array<{
    title: string;
    content: string;
  }>;
}

interface RawDictFile {
  version: string;
  entries: Record<
    string,
    {
      r: Array<[string, string[]]>;
      f?: number;
      h?: number;
      p?: string[];
      k?: string[];
    }
  >;
}

interface RawHanziFile {
  version: string;
  chars: Record<
    string,
    {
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
  >;
}

const IDB_NAME = "hanziflow-static-dicts";
const IDB_VERSION = 1;
const IDB_STORE = "datasets";

interface CachedBlob<T> {
  key: string;
  version: string;
  data: T;
}

export type DictLoadStage = "opening" | "fetching" | "indexing" | "ready";

let dictData: RawDictFile | null = null;
let hanziData: RawHanziFile | null = null;
let componentIndex: Map<string, string[]> | null = null;
let loadPromise: Promise<void> | null = null;
let currentStage: DictLoadStage = "opening";
const stageListeners = new Set<(stage: DictLoadStage) => void>();

function emitStage(stage: DictLoadStage): void {
  currentStage = stage;
  for (const listener of stageListeners) {
    listener(stage);
  }
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(db);
    };

    const timer = window.setTimeout(() => finish(null), 3000);

    try {
      const request = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: "key" });
        }
      };
      request.onsuccess = () => finish(request.result);
      request.onerror = () => finish(null);
      request.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

function readFromIdb<T>(
  db: IDBDatabase,
  key: string
): Promise<CachedBlob<T> | null> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as CachedBlob<T>) ?? null);
      req.onerror = () => resolve(null);
      tx.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function writeToIdb<T>(
  db: IDBDatabase,
  record: CachedBlob<T>
): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function fetchOrLoadCached<T extends { version: string }>(
  db: IDBDatabase | null,
  cacheKey: string,
  url: string
): Promise<T> {
  if (db) {
    const cached = await readFromIdb<T>(db, cacheKey);
    if (
      cached &&
      cached.version === DICT_VERSION &&
      cached.data?.version === DICT_VERSION
    ) {
      return cached.data;
    }
  }

  const versionedUrl = `${url}?v=${encodeURIComponent(DICT_VERSION)}`;
  const res = await fetch(versionedUrl, { cache: "no-cache" });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${versionedUrl}: ${res.status}`);
  }
  const data = (await res.json()) as T;

  if (db) {
    await writeToIdb(db, {
      key: cacheKey,
      version: data.version || DICT_VERSION,
      data,
    });
  }

  return data;
}

function buildInvertedComponentIndex(
  hanzi: RawHanziFile,
  dict: RawDictFile
): Map<string, string[]> {
  const index = new Map<string, Set<string>>();

  for (const [char, meta] of Object.entries(hanzi.chars)) {
    const comps = new Set<string>(meta.c ?? []);
    if (meta.r && meta.r !== char) comps.add(meta.r);
    if (meta.e?.ph && meta.e.ph !== char) comps.add(meta.e.ph);
    if (meta.e?.se && meta.e.se !== char) comps.add(meta.e.se);

    for (const comp of comps) {
      let bucket = index.get(comp);
      if (!bucket) {
        bucket = new Set<string>();
        index.set(comp, bucket);
      }
      bucket.add(char);
    }
  }

  // Sort each component family by HSK level first, then SUBTLEX-CH frequency rank
  const sorted = new Map<string, string[]>();
  for (const [comp, set] of index.entries()) {
    const list = Array.from(set).sort((a, b) => {
      const da = dict.entries[a];
      const db = dict.entries[b];
      const freqA = da?.f ?? (da?.h ? da.h * 3000 : 999_999);
      const freqB = db?.f ?? (db?.h ? db.h * 3000 : 999_999);
      return freqA - freqB;
    });
    sorted.set(comp, list);
  }

  return sorted;
}

export function isDictsLoaded(): boolean {
  return dictData !== null && hanziData !== null && componentIndex !== null;
}

export function ensureDictsLoaded(
  onStage?: (stage: DictLoadStage) => void
): Promise<void> {
  if (isDictsLoaded()) {
    onStage?.("ready");
    return Promise.resolve();
  }

  if (onStage) {
    stageListeners.add(onStage);
    if (loadPromise) {
      onStage(currentStage);
    }
  }

  if (!loadPromise) {
    loadPromise = (async () => {
      emitStage("opening");
      const db = await openDb();
      emitStage("fetching");
      const [loadedDict, loadedHanzi] = await Promise.all([
        fetchOrLoadCached<RawDictFile>(db, "dict-zh", "/data/dict-zh.json"),
        fetchOrLoadCached<RawHanziFile>(
          db,
          "hanzi-meta",
          "/data/hanzi-meta.json"
        ),
      ]);

      emitStage("indexing");
      dictData = loadedDict;
      hanziData = loadedHanzi;
      componentIndex = buildInvertedComponentIndex(loadedHanzi, loadedDict);
      emitStage("ready");
    })().catch((err) => {
      loadPromise = null;
      throw err;
    });
  }

  if (!onStage) return loadPromise;

  return loadPromise.finally(() => {
    stageListeners.delete(onStage);
  });
}

export function hasDictEntry(word: string): boolean {
  return Boolean(dictData && dictData.entries[word]);
}

/**
 * Split a multi-character Chinese string into dictionary sub-words using
 * greedy forward longest-match against CC-CEDICT.
 */
export function decomposeIntoDictWords(word: string): string[] {
  const chars = Array.from(word);
  if (chars.length <= 1 || !dictData) return [word];

  const result: string[] = [];
  let i = 0;
  while (i < chars.length) {
    let matchedLen = 1;
    const maxLen = Math.min(chars.length - i, 8);
    for (let len = maxLen; len >= 2; len--) {
      const candidate = chars.slice(i, i + len).join("");
      if (dictData.entries[candidate]) {
        matchedLen = len;
        break;
      }
    }
    result.push(chars.slice(i, i + matchedLen).join(""));
    i += matchedLen;
  }
  return result;
}

export function lookup(word: string): DictEntry | null {
  if (!dictData) return null;
  const raw = dictData.entries[word];
  if (!raw) return null;

  return {
    word,
    readings: raw.r.map(([pinyinNumbered, definitions]) => ({
      pinyinNumbered,
      definitions,
    })),
    freqRank: raw.f,
    hskLevel: raw.h,
    pos: raw.p,
    kaikkiDefs: raw.k,
  };
}

export function lookupChar(char: string): HanziMeta | null {
  if (!hanziData) return null;
  const raw = hanziData.chars[char];
  if (!raw) return null;

  return {
    char,
    definition: raw.d,
    pinyin: raw.p ?? [],
    radical: raw.r,
    decomposition: raw.dc,
    components: raw.c ?? [],
    etymology: raw.e
      ? {
          type: raw.e.t,
          hint: raw.e.h,
          phonetic: raw.e.ph,
          semantic: raw.e.se,
        }
      : undefined,
  };
}

export function lookupComponent(component: string): string[] {
  if (!componentIndex) return [];
  return componentIndex.get(component) ?? [];
}

export function formatFreqBadge(entry: DictEntry | null): {
  freqLabel?: string;
  hskLabel?: string;
  tier?: "core" | "common" | "mid" | "rare";
} {
  if (!entry) return {};

  const hskLabel = entry.hskLevel ? `HSK ${entry.hskLevel}` : undefined;
  const rank = entry.freqRank;
  if (rank === undefined) return { hskLabel };

  if (rank <= 500) {
    return { freqLabel: `Top 500 (#${rank})`, hskLabel, tier: "core" };
  }
  if (rank <= 1500) {
    return { freqLabel: `Top 1.5k (#${rank})`, hskLabel, tier: "core" };
  }
  if (rank <= 3000) {
    return { freqLabel: `Top 3k (#${rank})`, hskLabel, tier: "common" };
  }
  if (rank <= 10000) {
    return { freqLabel: `Top 10k (#${rank})`, hskLabel, tier: "mid" };
  }
  return { freqLabel: `#${rank.toLocaleString("en-US")}`, hskLabel, tier: "rare" };
}

export async function loadStarterKit(): Promise<StarterKit> {
  const res = await fetch("/data/starter-kit.json");
  if (!res.ok) {
    throw new Error(`Failed to fetch starter kit: ${res.status}`);
  }
  return (await res.json()) as StarterKit;
}
