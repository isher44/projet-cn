export const DICT_VERSION = "2026.01-v1";

export interface DictReading {
  pinyinNumbered: string;
  definitions: string[];
}

export interface DictEntry {
  word: string;
  readings: DictReading[];
  freqRank?: number;
  hskLevel?: number;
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

let dictData: RawDictFile | null = null;
let hanziData: RawHanziFile | null = null;
let componentIndex: Map<string, string[]> | null = null;
let loadPromise: Promise<void> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: "key" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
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
    if (cached && cached.version === DICT_VERSION && cached.data) {
      return cached.data;
    }
  }

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status}`);
  }
  const data = (await res.json()) as T;

  if (db) {
    await writeToIdb(db, {
      key: cacheKey,
      version: DICT_VERSION,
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
  onStage?: (stage: "opening" | "fetching" | "indexing" | "ready") => void
): Promise<void> {
  if (isDictsLoaded()) {
    onStage?.("ready");
    return Promise.resolve();
  }
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    onStage?.("opening");
    const db = await openDb();
    onStage?.("fetching");
    const [loadedDict, loadedHanzi] = await Promise.all([
      fetchOrLoadCached<RawDictFile>(db, "dict-zh", "/data/dict-zh.json"),
      fetchOrLoadCached<RawHanziFile>(db, "hanzi-meta", "/data/hanzi-meta.json"),
    ]);

    onStage?.("indexing");
    dictData = loadedDict;
    hanziData = loadedHanzi;
    componentIndex = buildInvertedComponentIndex(loadedHanzi, loadedDict);
    onStage?.("ready");
  })().catch((err) => {
    loadPromise = null;
    throw err;
  });

  return loadPromise;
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
