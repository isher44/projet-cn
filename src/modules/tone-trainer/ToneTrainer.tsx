"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toneClassName } from "@/core/nlp-zh";
import {
  getHskAudioUrl,
  getSyllableAudioUrl,
  MandarinTone,
  SINGLE_SYLLABLE_ITEMS,
  SingleSyllableItem,
  TONE_LABELS,
  TONE_PAIR_ITEMS,
  TonePairItem,
} from "./tonePairsData";
import {
  ArrowRight,
  CheckCircle2,
  RotateCcw,
  SkipForward,
  Volume2,
  XCircle,
} from "lucide-react";

type DrillMode = "pairs" | "single";

interface PairStat {
  correct: number;
  total: number;
}

const STATS_STORAGE_KEY = "hanziflow-tone-pair-stats-v1";
const TONES: MandarinTone[] = [1, 2, 3, 4];

function loadSavedStats(): Record<string, PairStat> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STATS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, PairStat>) : {};
  } catch {
    return {};
  }
}

function pickWeightedPair(
  stats: Record<string, PairStat>,
  excludeWord?: string
): TonePairItem {
  const pool = TONE_PAIR_ITEMS.filter((item) => item.word !== excludeWord);
  // Slightly favor tone pairs with lower accuracy or fewer attempts
  const weights = pool.map((item) => {
    const key = `${item.tone1}-${item.tone2}`;
    const st = stats[key];
    if (!st || st.total === 0) return 3;
    const acc = st.correct / st.total;
    return 1 + (1 - acc) * 3;
  });

  const sum = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * sum;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r <= 0) return pool[i];
  }
  return pool[0];
}

function pickRandomSingle(exclude?: SingleSyllableItem): SingleSyllableItem {
  const pool = SINGLE_SYLLABLE_ITEMS.filter(
    (s) => !exclude || s.pinyin !== exclude.pinyin
  );
  return pool[Math.floor(Math.random() * pool.length)];
}

export function ToneTrainer() {
  const [mode, setMode] = useState<DrillMode>("pairs");
  const [stats, setStats] = useState<Record<string, PairStat>>(() =>
    loadSavedStats()
  );

  const [pairItem, setPairItem] = useState<TonePairItem>(() =>
    typeof window === "undefined"
      ? TONE_PAIR_ITEMS[0]
      : pickWeightedPair(loadSavedStats())
  );
  const [singleItem, setSingleItem] = useState<SingleSyllableItem>(() =>
    typeof window === "undefined"
      ? SINGLE_SYLLABLE_ITEMS[0]
      : pickRandomSingle()
  );

  const [pickedTone1, setPickedTone1] = useState<MandarinTone | null>(null);
  const [pickedTone2, setPickedTone2] = useState<MandarinTone | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [isCorrect, setIsCorrect] = useState<boolean | null>(null);
  const [streak, setStreak] = useState(0);
  const [sessionCount, setSessionCount] = useState(0);
  const [sessionCorrect, setSessionCorrect] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [audioNote, setAudioNote] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  const persistStats = useCallback((next: Record<string, PairStat>) => {
    setStats(next);
    try {
      window.localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const playAudioUrl = useCallback((url: string, fallbackWord?: string) => {
    if (typeof window === "undefined") return;
    setAudioNote(null);

    if (audioRef.current) {
      audioRef.current.pause();
    }

    const audio = new Audio(url);
    audioRef.current = audio;
    setPlaying(true);

    audio.onended = () => setPlaying(false);
    audio.onerror = () => {
      setPlaying(false);
      // Graceful fallback to browser speech synthesis if audio file fails to load
      if ("speechSynthesis" in window && fallbackWord) {
        setAudioNote(
          "Audio natif indisponible — bascule sur synthèse vocale (ou clique sur Passer)."
        );
        const utt = new SpeechSynthesisUtterance(fallbackWord);
        utt.lang = "zh-CN";
        utt.rate = 0.85;
        window.speechSynthesis.speak(utt);
      } else {
        setAudioNote(
          "Impossible de charger l'audio. Tu peux cliquer sur Passer."
        );
      }
    };

    void audio.play().catch(() => {
      setPlaying(false);
    });
  }, []);

  const playCurrentAudio = useCallback(() => {
    const url =
      mode === "pairs"
        ? getHskAudioUrl(pairItem.word)
        : getSyllableAudioUrl(singleItem.base, singleItem.tone);
    playAudioUrl(url, mode === "pairs" ? pairItem.word : undefined);
  }, [mode, pairItem, singleItem, playAudioUrl]);

  const submitPairAnswer = useCallback(
    (t1: MandarinTone, t2: MandarinTone) => {
      // Note: for 3-3 sandhi words, accept either lexical (3-3) or spoken (2-3) as correct
      const exactMatch = t1 === pairItem.tone1 && t2 === pairItem.tone2;
      const sandhiMatch = Boolean(pairItem.hasSandhi && t1 === 2 && t2 === 3);
      const ok = exactMatch || sandhiMatch;

      setPickedTone1(t1);
      setPickedTone2(t2);
      setRevealed(true);
      setIsCorrect(ok);
      setSessionCount((c) => c + 1);
      if (ok) {
        setSessionCorrect((c) => c + 1);
        setStreak((s) => s + 1);
      } else {
        setStreak(0);
      }

      const key = `${pairItem.tone1}-${pairItem.tone2}`;
      const prev = stats[key] ?? { correct: 0, total: 0 };
      persistStats({
        ...stats,
        [key]: {
          correct: prev.correct + (ok ? 1 : 0),
          total: prev.total + 1,
        },
      });
    },
    [pairItem, stats, persistStats]
  );

  const submitSingleAnswer = useCallback(
    (tone: MandarinTone) => {
      const ok = tone === singleItem.tone;
      setPickedTone1(tone);
      setRevealed(true);
      setIsCorrect(ok);
      setSessionCount((c) => c + 1);
      if (ok) {
        setSessionCorrect((c) => c + 1);
        setStreak((s) => s + 1);
      } else {
        setStreak(0);
      }
    },
    [singleItem]
  );

  const handleTonePress = useCallback(
    (tone: MandarinTone) => {
      if (revealed) return;

      if (mode === "single") {
        submitSingleAnswer(tone);
        return;
      }

      if (pickedTone1 === null) {
        setPickedTone1(tone);
      } else {
        submitPairAnswer(pickedTone1, tone);
      }
    },
    [revealed, mode, pickedTone1, submitPairAnswer, submitSingleAnswer]
  );

  const handleNext = useCallback(() => {
    setPickedTone1(null);
    setPickedTone2(null);
    setRevealed(false);
    setIsCorrect(null);
    setAudioNote(null);

    if (mode === "pairs") {
      const next = pickWeightedPair(stats, pairItem.word);
      setPairItem(next);
      window.setTimeout(() => {
        playAudioUrl(getHskAudioUrl(next.word), next.word);
      }, 60);
    } else {
      const next = pickRandomSingle(singleItem);
      setSingleItem(next);
      window.setTimeout(() => {
        playAudioUrl(getSyllableAudioUrl(next.base, next.tone));
      }, 60);
    }
  }, [mode, stats, pairItem.word, singleItem, playAudioUrl]);

  // Keyboard shortcuts: 1-4 pick tone, Space/r replay, Enter next, n skip, Backspace undo first tone
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA")
      ) {
        return;
      }

      if (["1", "2", "3", "4"].includes(e.key) && !revealed) {
        e.preventDefault();
        handleTonePress(Number(e.key) as MandarinTone);
        return;
      }

      if (e.key === "Backspace" && !revealed && pickedTone1 !== null) {
        e.preventDefault();
        setPickedTone1(null);
        return;
      }

      if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        playCurrentAudio();
        return;
      }

      if ((e.key === "n" || e.key === "N") && !revealed) {
        e.preventDefault();
        handleNext();
        return;
      }

      if (e.key === " ") {
        e.preventDefault();
        if (revealed) {
          handleNext();
        } else {
          playCurrentAudio();
        }
        return;
      }

      if (e.key === "Enter" && revealed) {
        e.preventDefault();
        handleNext();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [revealed, pickedTone1, handleTonePress, playCurrentAudio, handleNext]);

  const sessionAccuracy = useMemo(() => {
    if (sessionCount === 0) return null;
    return Math.round((sessionCorrect / sessionCount) * 100);
  }, [sessionCount, sessionCorrect]);

  const pinyinParts = useMemo(
    () => pairItem.pinyin.split(/\s+/),
    [pairItem.pinyin]
  );

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 p-5 sm:p-8">
      {/* Header & Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Tone Trainer</h1>
          <p className="mt-1 text-sm text-muted">
            Entraînement auditif sur vraies voix natives (<code>audio-cmn</code>
            , CC BY-SA).
          </p>
        </div>

        <div
          className="grid grid-cols-2 rounded-xl border border-border bg-surface-muted p-1 text-xs font-medium"
          role="tablist"
          aria-label="Mode d'exercice"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "pairs"}
            onClick={() => {
              setMode("pairs");
              setPickedTone1(null);
              setPickedTone2(null);
              setRevealed(false);
              setIsCorrect(null);
            }}
            className={`min-h-9 rounded-lg px-3 transition ${
              mode === "pairs"
                ? "bg-surface text-foreground shadow-xs"
                : "text-muted hover:text-foreground"
            }`}
          >
            Paires de tons (HSK)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "single"}
            onClick={() => {
              setMode("single");
              setPickedTone1(null);
              setPickedTone2(null);
              setRevealed(false);
              setIsCorrect(null);
            }}
            className={`min-h-9 rounded-lg px-3 transition ${
              mode === "single"
                ? "bg-surface text-foreground shadow-xs"
                : "text-muted hover:text-foreground"
            }`}
          >
            Syllabe simple
          </button>
        </div>
      </div>

      {/* Session KPI Strip */}
      <div className="grid grid-cols-3 gap-3 text-center">
        <div className="rounded-xl border border-border bg-surface p-3">
          <div className="text-xs text-muted">Session</div>
          <div className="mt-0.5 text-lg font-semibold">
            {sessionCorrect}/{sessionCount}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3">
          <div className="text-xs text-muted">Précision</div>
          <div className="mt-0.5 text-lg font-semibold text-emerald-700 dark:text-emerald-400">
            {sessionAccuracy !== null ? `${sessionAccuracy}%` : "—"}
          </div>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3">
          <div className="text-xs text-muted">Série</div>
          <div className="mt-0.5 text-lg font-semibold text-sky-700 dark:text-sky-400">
            {streak}
          </div>
        </div>
      </div>

      {/* Main Quiz Card */}
      <section className="rounded-2xl border border-border bg-surface p-6 sm:p-8 shadow-xs">
        <div className="flex flex-col items-center text-center">
          <button
            type="button"
            onClick={playCurrentAudio}
            className={`grid size-24 place-items-center rounded-full border-2 transition ${
              playing
                ? "border-sky-500 bg-sky-500/15 text-sky-600 scale-105 dark:text-sky-300"
                : "border-slate-900 bg-slate-900 text-white hover:bg-slate-800 dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950"
            }`}
            aria-label="Écouter l'enregistrement audio"
          >
            <Volume2 className="size-10" aria-hidden="true" />
          </button>

          <p className="mt-3 text-xs text-muted">
            Clique ou appuie sur{" "}
            <kbd className="rounded border border-border px-1">Espace</kbd> /{" "}
            <kbd className="rounded border border-border px-1">R</kbd> pour
            réécouter
          </p>

          {audioNote && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
              {audioNote}
            </p>
          )}

          {/* Selection Slots (Pair mode) */}
          {mode === "pairs" && (
            <div className="mt-6 flex items-center gap-3">
              <button
                type="button"
                disabled={revealed || pickedTone1 === null}
                onClick={() => setPickedTone1(null)}
                className={`min-w-24 rounded-xl border-2 px-4 py-2.5 text-sm font-semibold transition ${
                  pickedTone1 !== null
                    ? `border-sky-500 bg-sky-500/10 ${toneClassName(pickedTone1)}`
                    : "border-dashed border-sky-400 bg-surface-muted text-foreground"
                }`}
              >
                {pickedTone1 !== null
                  ? TONE_LABELS[pickedTone1].short
                  : "Ton 1 ?"}
              </button>
              <span className="text-muted" aria-hidden="true">
                +
              </span>
              <div
                className={`min-w-24 rounded-xl border-2 px-4 py-2.5 text-sm font-semibold ${
                  pickedTone2 !== null
                    ? `border-sky-500 bg-sky-500/10 ${toneClassName(pickedTone2)}`
                    : pickedTone1 !== null
                      ? "border-dashed border-sky-400 bg-surface-muted text-foreground"
                      : "border-dashed border-border bg-surface-muted/50 text-muted"
                }`}
              >
                {pickedTone2 !== null
                  ? TONE_LABELS[pickedTone2].short
                  : "Ton 2 ?"}
              </div>
            </div>
          )}

          {/* Tone Answer Buttons (1-4) */}
          <div className="mt-6 grid w-full max-w-lg grid-cols-2 gap-2.5 sm:grid-cols-4">
            {TONES.map((t) => (
              <button
                key={t}
                type="button"
                disabled={revealed}
                onClick={() => handleTonePress(t)}
                className={`flex min-h-16 flex-col items-center justify-center rounded-xl border border-border bg-background px-3 py-2 transition hover:border-sky-500 hover:bg-surface-muted disabled:opacity-50 ${toneClassName(t)}`}
              >
                <span className="text-xl font-bold leading-none">{t}</span>
                <span className="mt-1 text-xs font-medium opacity-85">
                  {TONE_LABELS[t].contour}
                </span>
              </button>
            ))}
          </div>

          {!revealed && (
            <div className="mt-4">
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-muted transition hover:bg-surface-muted hover:text-foreground"
                title="Passer cet audio sans compter d'erreur (touche N)"
              >
                <SkipForward className="size-3.5" aria-hidden="true" />
                <span>Passer (N)</span>
              </button>
            </div>
          )}

          {/* Revealed Answer Feedback */}
          {revealed && (
            <div
              role="status"
              aria-live="polite"
              className={`mt-6 w-full max-w-lg rounded-2xl border p-4 text-left ${
                isCorrect
                  ? "border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/35"
                  : "border-red-300 bg-red-50/70 dark:border-red-900/70 dark:bg-red-950/35"
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {isCorrect ? (
                    <CheckCircle2
                      className="size-5 text-emerald-600 dark:text-emerald-400"
                      aria-hidden="true"
                    />
                  ) : (
                    <XCircle
                      className="size-5 text-red-600 dark:text-red-400"
                      aria-hidden="true"
                    />
                  )}
                  <span className="text-sm font-semibold">
                    {isCorrect ? "Bien joué !" : "Pas tout à fait"}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleNext}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 dark:bg-sky-500 dark:text-slate-950"
                >
                  <span>Suivant</span>
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </button>
              </div>

              {mode === "pairs" ? (
                <div className="mt-3 flex flex-wrap items-baseline gap-3">
                  <span className="zh-text text-3xl font-bold leading-none">
                    {pairItem.word}
                  </span>
                  <span className="text-lg font-semibold">
                    <span className={toneClassName(pairItem.tone1)}>
                      {pinyinParts[0]}
                    </span>{" "}
                    <span className={toneClassName(pairItem.tone2)}>
                      {pinyinParts[1]}
                    </span>
                  </span>
                  <span className="text-xs text-muted">
                    ({pairItem.tone1}-{pairItem.tone2}) · {pairItem.gloss}
                  </span>
                </div>
              ) : (
                <div className="mt-3 flex items-baseline gap-3">
                  <span
                    className={`text-2xl font-bold ${toneClassName(singleItem.tone)}`}
                  >
                    {singleItem.pinyin}
                  </span>
                  <span className="text-xs text-muted">
                    {TONE_LABELS[singleItem.tone].name}
                  </span>
                </div>
              )}

              {mode === "pairs" && pairItem.hasSandhi && (
                <p className="mt-2 text-xs text-muted">
                  Astuce sandhi : deux 3es tons consécutifs (3-3) se prononcent
                  comme un 2e + 3e ton (2-3). Les deux réponses (3-3 et 2-3) sont
                  acceptées.
                </p>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 4x4 Tone-Pair Accuracy Matrix */}
      {mode === "pairs" && (
        <section className="rounded-2xl border border-border bg-surface p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              Matrice de précision par paire de tons (Ton 1 × Ton 2)
            </h2>
            <button
              type="button"
              onClick={() => persistStats({})}
              className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs text-muted hover:bg-surface-muted hover:text-foreground"
            >
              <RotateCcw className="size-3" aria-hidden="true" />
              <span>Réinitialiser</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-center text-xs">
              <caption className="sr-only">
                Précision par combinaison de deux tons mandarin
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="p-2 text-muted font-medium">
                    T1 \ T2
                  </th>
                  {TONES.map((t2) => (
                    <th
                      key={t2}
                      scope="col"
                      className={`p-2 font-semibold ${toneClassName(t2)}`}
                    >
                      {TONE_LABELS[t2].short}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {TONES.map((t1) => (
                  <tr key={t1} className="border-t border-border">
                    <th
                      scope="row"
                      className={`p-2 font-semibold ${toneClassName(t1)}`}
                    >
                      {TONE_LABELS[t1].short}
                    </th>
                    {TONES.map((t2) => {
                      const key = `${t1}-${t2}`;
                      const st = stats[key];
                      const pct =
                        st && st.total > 0
                          ? Math.round((st.correct / st.total) * 100)
                          : null;
                      const cellBg =
                        pct === null
                          ? "bg-surface-muted/40 text-muted"
                          : pct >= 80
                            ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
                            : pct >= 50
                              ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                              : "bg-red-500/15 text-red-800 dark:text-red-300";

                      return (
                        <td key={key} className="p-1.5">
                          <div className={`rounded-lg py-2 ${cellBg}`}>
                            <div className="font-semibold">
                              {pct !== null ? `${pct}%` : "—"}
                            </div>
                            <div className="text-[10px] opacity-75">
                              {st ? `${st.correct}/${st.total}` : "0"}
                            </div>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
