export type MandarinTone = 1 | 2 | 3 | 4;

export interface TonePairItem {
  word: string;
  pinyin: string;
  gloss: string;
  tone1: MandarinTone;
  tone2: MandarinTone;
  /** True when lexical 3+3 is pronounced 2+3 via third-tone sandhi */
  hasSandhi?: boolean;
}

export interface SingleSyllableItem {
  base: string;
  pinyin: string;
  tone: MandarinTone;
}

// Serve directly from GitHub Raw because jsDelivr rejects files when the repo exceeds 50 MB
const CDN_BASE =
  "https://raw.githubusercontent.com/hugolpz/audio-cmn/master/64k";

export function getHskAudioUrl(word: string): string {
  return `${CDN_BASE}/hsk/${encodeURIComponent(`cmn-${word}.mp3`)}`;
}

export function getSyllableAudioUrl(base: string, tone: MandarinTone): string {
  return `${CDN_BASE}/syllabs/cmn-${base}${tone}.mp3`;
}

export const TONE_LABELS: Record<
  MandarinTone,
  { name: string; contour: string; short: string }
> = {
  1: { name: "1er ton (haut plat)", contour: "55 ˉ", short: "T1 ˉ" },
  2: { name: "2e ton (montant)", contour: "35 ˊ", short: "T2 ˊ" },
  3: { name: "3e ton (bas)", contour: "214 ˇ", short: "T3 ˇ" },
  4: { name: "4e ton (descendant)", contour: "51 ˋ", short: "T4 ˋ" },
};

export const TONE_PAIR_ITEMS: TonePairItem[] = [
  // 1-1
  { word: "今天", pinyin: "jīn tiān", gloss: "today", tone1: 1, tone2: 1 },
  { word: "飞机", pinyin: "fēi jī", gloss: "airplane", tone1: 1, tone2: 1 },
  { word: "咖啡", pinyin: "kā fēi", gloss: "coffee", tone1: 1, tone2: 1 },

  // 1-2
  { word: "非常", pinyin: "fēi cháng", gloss: "very; extremely", tone1: 1, tone2: 2 },
  { word: "欢迎", pinyin: "huān yíng", gloss: "welcome", tone1: 1, tone2: 2 },
  { word: "新闻", pinyin: "xīn wén", gloss: "news", tone1: 1, tone2: 2 },

  // 1-3
  { word: "开始", pinyin: "kāi shǐ", gloss: "to begin", tone1: 1, tone2: 3 },
  { word: "黑板", pinyin: "hēi bǎn", gloss: "blackboard", tone1: 1, tone2: 3 },
  { word: "身体", pinyin: "shēn tǐ", gloss: "body; health", tone1: 1, tone2: 3 },

  // 1-4
  { word: "高兴", pinyin: "gāo xìng", gloss: "happy", tone1: 1, tone2: 4 },
  { word: "天气", pinyin: "tiān qì", gloss: "weather", tone1: 1, tone2: 4 },
  { word: "工作", pinyin: "gōng zuò", gloss: "work", tone1: 1, tone2: 4 },

  // 2-1
  { word: "明天", pinyin: "míng tiān", gloss: "tomorrow", tone1: 2, tone2: 1 },
  { word: "时间", pinyin: "shí jiān", gloss: "time", tone1: 2, tone2: 1 },
  { word: "国家", pinyin: "guó jiā", gloss: "country", tone1: 2, tone2: 1 },

  // 2-2
  { word: "学习", pinyin: "xué xí", gloss: "to study", tone1: 2, tone2: 2 },
  { word: "同学", pinyin: "tóng xué", gloss: "classmate", tone1: 2, tone2: 2 },
  { word: "回答", pinyin: "huí dá", gloss: "to answer", tone1: 2, tone2: 2 },

  // 2-3
  { word: "牛奶", pinyin: "niú nǎi", gloss: "milk", tone1: 2, tone2: 3 },
  { word: "苹果", pinyin: "píng guǒ", gloss: "apple", tone1: 2, tone2: 3 },
  { word: "啤酒", pinyin: "pí jiǔ", gloss: "beer", tone1: 2, tone2: 3 },

  // 2-4
  { word: "学校", pinyin: "xué xiào", gloss: "school", tone1: 2, tone2: 4 },
  { word: "文化", pinyin: "wén huà", gloss: "culture", tone1: 2, tone2: 4 },
  { word: "环境", pinyin: "huán jìng", gloss: "environment", tone1: 2, tone2: 4 },

  // 3-1
  { word: "老师", pinyin: "lǎo shī", gloss: "teacher", tone1: 3, tone2: 1 },
  { word: "简单", pinyin: "jiǎn dān", gloss: "simple", tone1: 3, tone2: 1 },
  { word: "火车", pinyin: "huǒ chē", gloss: "train", tone1: 3, tone2: 1 },

  // 3-2
  { word: "美国", pinyin: "měi guó", gloss: "USA", tone1: 3, tone2: 2 },
  { word: "语言", pinyin: "yǔ yán", gloss: "language", tone1: 3, tone2: 2 },
  { word: "旅游", pinyin: "lǚ yóu", gloss: "to travel", tone1: 3, tone2: 2 },

  // 3-3 (lexical 3-3 -> sandhi 2-3 in speech)
  {
    word: "所以",
    pinyin: "suǒ yǐ",
    gloss: "therefore (spoken 2-3 sandhi)",
    tone1: 3,
    tone2: 3,
    hasSandhi: true,
  },
  {
    word: "水果",
    pinyin: "shuǐ guǒ",
    gloss: "fruit (spoken 2-3 sandhi)",
    tone1: 3,
    tone2: 3,
    hasSandhi: true,
  },
  {
    word: "可以",
    pinyin: "kě yǐ",
    gloss: "can; may (spoken 2-3 sandhi)",
    tone1: 3,
    tone2: 3,
    hasSandhi: true,
  },

  // 3-4
  { word: "米饭", pinyin: "mǐ fàn", gloss: "cooked rice", tone1: 3, tone2: 4 },
  { word: "考试", pinyin: "kǎo shì", gloss: "exam", tone1: 3, tone2: 4 },
  { word: "准备", pinyin: "zhǔn bèi", gloss: "to prepare", tone1: 3, tone2: 4 },

  // 4-1
  { word: "面包", pinyin: "miàn bāo", gloss: "bread", tone1: 4, tone2: 1 },
  { word: "认真", pinyin: "rèn zhēn", gloss: "serious", tone1: 4, tone2: 1 },
  { word: "健康", pinyin: "jiàn kāng", gloss: "health", tone1: 4, tone2: 1 },

  // 4-2
  { word: "问题", pinyin: "wèn tí", gloss: "question", tone1: 4, tone2: 2 },
  { word: "练习", pinyin: "liàn xí", gloss: "to practice", tone1: 4, tone2: 2 },
  { word: "地图", pinyin: "dì tú", gloss: "map", tone1: 4, tone2: 2 },

  // 4-3
  { word: "电影", pinyin: "diàn yǐng", gloss: "movie", tone1: 4, tone2: 3 },
  { word: "电脑", pinyin: "diàn nǎo", gloss: "computer", tone1: 4, tone2: 3 },
  { word: "自己", pinyin: "zì jǐ", gloss: "oneself", tone1: 4, tone2: 3 },

  // 4-4
  { word: "现在", pinyin: "xiàn zài", gloss: "now", tone1: 4, tone2: 4 },
  { word: "世界", pinyin: "shì jiè", gloss: "world", tone1: 4, tone2: 4 },
  { word: "再见", pinyin: "zài jiàn", gloss: "goodbye", tone1: 4, tone2: 4 },
];

export const SINGLE_SYLLABLE_ITEMS: SingleSyllableItem[] = [
  { base: "ma", pinyin: "mā", tone: 1 },
  { base: "ma", pinyin: "má", tone: 2 },
  { base: "ma", pinyin: "mǎ", tone: 3 },
  { base: "ma", pinyin: "mà", tone: 4 },
  { base: "ba", pinyin: "bā", tone: 1 },
  { base: "ba", pinyin: "bá", tone: 2 },
  { base: "ba", pinyin: "bǎ", tone: 3 },
  { base: "ba", pinyin: "bà", tone: 4 },
  { base: "da", pinyin: "dā", tone: 1 },
  { base: "da", pinyin: "dá", tone: 2 },
  { base: "da", pinyin: "dǎ", tone: 3 },
  { base: "da", pinyin: "dà", tone: 4 },
  { base: "shi", pinyin: "shī", tone: 1 },
  { base: "shi", pinyin: "shí", tone: 2 },
  { base: "shi", pinyin: "shǐ", tone: 3 },
  { base: "shi", pinyin: "shì", tone: 4 },
  { base: "yi", pinyin: "yī", tone: 1 },
  { base: "yi", pinyin: "yí", tone: 2 },
  { base: "yi", pinyin: "yǐ", tone: 3 },
  { base: "yi", pinyin: "yì", tone: 4 },
  { base: "wu", pinyin: "wū", tone: 1 },
  { base: "wu", pinyin: "wú", tone: 2 },
  { base: "wu", pinyin: "wǔ", tone: 3 },
  { base: "wu", pinyin: "wù", tone: 4 },
  { base: "fa", pinyin: "fā", tone: 1 },
  { base: "fa", pinyin: "fá", tone: 2 },
  { base: "fa", pinyin: "fǎ", tone: 3 },
  { base: "fa", pinyin: "fà", tone: 4 },
  { base: "qing", pinyin: "qīng", tone: 1 },
  { base: "qing", pinyin: "qíng", tone: 2 },
  { base: "qing", pinyin: "qǐng", tone: 3 },
  { base: "qing", pinyin: "qìng", tone: 4 },
];
