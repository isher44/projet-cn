"use client";

import { useMemo, useState } from "react";
import {
  decomposeIntoDictWords,
  formatFreqBadge,
  lookup,
  lookupChar,
  lookupComponent,
} from "@/core/dict-db";
import {
  analyzePinyin,
  extractUniqueHanzi,
  parseMarkedPinyin,
  parseNumberedPinyin,
  toneClassName,
} from "@/core/nlp-zh";
import { STATUS_META, TermDoc, TermStatus, toTermStatus } from "./types";
import {
  BookOpen,
  GitBranch,
  Layers,
  Network,
  Plus,
  Sparkles,
  Volume2,
  X,
} from "lucide-react";

interface DictionaryPanelProps {
  word: string | null;
  sentenceContext?: string;
  termsByWord: Map<string, TermDoc>;
  allTerms: TermDoc[];
  toneColorsEnabled: boolean;
  minedModes?: Array<"reading" | "listening">;
  onSetStatus: (
    word: string,
    status: TermStatus,
    extra?: { customPinyin?: string; customNote?: string }
  ) => Promise<void>;
  onSelectWord: (word: string) => void;
  onSpeak: (text: string) => void;
  onTriggerXRay: () => void;
  onOpenCreateCard?: () => void;
  onCloseMobile?: () => void;
}

const ORDERED_STATUSES: TermStatus[] = [0, 1, 2, 3, 4, 5, -1];

export function DictionaryPanel({
  word,
  sentenceContext,
  termsByWord,
  allTerms,
  toneColorsEnabled,
  minedModes = [],
  onSetStatus,
  onSelectWord,
  onSpeak,
  onTriggerXRay,
  onOpenCreateCard,
  onCloseMobile,
}: DictionaryPanelProps) {
  const [selectedCharIndex, setSelectedCharIndex] = useState(0);
  const [activeComponent, setActiveComponent] = useState<string | null>(null);
  const [editingPinyin, setEditingPinyin] = useState(false);
  const [pinyinDraft, setPinyinDraft] = useState("");
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const term = word ? termsByWord.get(word) : undefined;
  const currentStatus: TermStatus = toTermStatus(term?.status);

  const dictEntry = useMemo(() => (word ? lookup(word) : null), [word]);
  const subWordEntries = useMemo(() => {
    if (!word || dictEntry || Array.from(word).length < 2) return [];
    return decomposeIntoDictWords(word)
      .map((part) => ({ part, entry: lookup(part) }))
      .filter((item) => item.entry !== null);
  }, [word, dictEntry]);
  const freqBadge = useMemo(() => formatFreqBadge(dictEntry), [dictEntry]);

  const pinyinInfo = useMemo(() => {
    if (!word) return null;
    return analyzePinyin(word, sentenceContext);
  }, [word, sentenceContext]);

  const customPinyin = term?.customPinyin;

  const displayedSyllables = useMemo(() => {
    if (!word) return [];
    if (customPinyin) {
      return parseMarkedPinyin(customPinyin);
    }
    if (pinyinInfo) {
      return pinyinInfo.syllables.map((s) => ({
        syllable: s.pinyin,
        tone: s.tone,
      }));
    }
    return [];
  }, [word, customPinyin, pinyinInfo]);

  const isPolyphone = useMemo(() => {
    if (!word) return false;
    return Boolean(
      pinyinInfo?.isPolyphone || (dictEntry && dictEntry.readings.length > 1)
    );
  }, [word, pinyinInfo, dictEntry]);

  const alternativeReadings = useMemo(() => {
    const set = new Set<string>();
    if (dictEntry) {
      for (const reading of dictEntry.readings) {
        const formatted = parseNumberedPinyin(reading.pinyinNumbered)
          .map((s) => s.syllable)
          .join(" ");
        if (formatted) set.add(formatted);
      }
    }
    if (pinyinInfo) {
      for (const alt of pinyinInfo.alternatives) {
        set.add(alt);
      }
    }
    return Array.from(set).slice(0, 6);
  }, [dictEntry, pinyinInfo]);

  const hanziChars = useMemo(
    () => (word ? extractUniqueHanzi(word) : []),
    [word]
  );

  const safeCharIndex =
    hanziChars.length > 0
      ? Math.min(selectedCharIndex, hanziChars.length - 1)
      : 0;
  const activeChar = hanziChars[safeCharIndex] ?? null;
  const charMeta = useMemo(
    () => (activeChar ? lookupChar(activeChar) : null),
    [activeChar]
  );

  // Associative network: user's known/learning words containing activeChar
  const associativeWords = useMemo(() => {
    if (!activeChar) return [];
    return allTerms
      .filter(
        (t) =>
          t.status >= 1 &&
          t.word !== word &&
          t.word.includes(activeChar)
      )
      .sort((a, b) => b.status - a.status || b.updatedAt - a.updatedAt)
      .slice(0, 18);
  }, [activeChar, allTerms, word]);

  // Component family characters for clicked component
  const componentFamily = useMemo(() => {
    if (!activeComponent) return [];
    return lookupComponent(activeComponent).slice(0, 48);
  }, [activeComponent]);

  const currentNoteValue = noteDraft !== null ? noteDraft : (term?.customNote ?? "");

  async function handleStatusClick(nextStatus: TermStatus) {
    if (!word) return;
    setSaving(true);
    try {
      await onSetStatus(word, nextStatus);
    } finally {
      setSaving(false);
    }
  }

  async function handleSavePinyin(nextPinyin: string) {
    if (!word) return;
    setSaving(true);
    try {
      await onSetStatus(word, currentStatus, { customPinyin: nextPinyin.trim() });
      setEditingPinyin(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveNote() {
    if (!word) return;
    setSaving(true);
    try {
      await onSetStatus(word, currentStatus, {
        customNote: currentNoteValue.trim(),
      });
      setNoteDraft(null);
    } finally {
      setSaving(false);
    }
  }

  if (!word) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center text-muted">
        <BookOpen className="mb-3 size-8 opacity-40" aria-hidden="true" />
        <p className="text-sm font-medium text-foreground">
          Clique sur un mot du texte
        </p>
        <p className="mt-1 max-w-xs text-xs leading-relaxed">
          Raccourcis PC : <kbd className="rounded border border-border px-1">←</kbd>{" "}
          <kbd className="rounded border border-border px-1">→</kbd>{" "}
          <kbd className="rounded border border-border px-1">↑</kbd>{" "}
          <kbd className="rounded border border-border px-1">↓</kbd> naviguer ·{" "}
          <kbd className="rounded border border-border px-1">0</kbd>–
          <kbd className="rounded border border-border px-1">5</kbd> statut ·{" "}
          <kbd className="rounded border border-border px-1">a</kbd> audio ·{" "}
          <kbd className="rounded border border-border px-1">Ctrl+Clic</kbd>{" "}
          fusionner plusieurs mots
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="border-b border-border p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h2 className="zh-text text-3xl font-bold leading-none tracking-wide">
                {word}
              </h2>

              <div className="flex flex-wrap items-center gap-1.5 text-lg font-medium">
                {displayedSyllables.map((syl, idx) => (
                  <span
                    key={`${syl.syllable}-${idx}`}
                    className={toneColorsEnabled ? toneClassName(syl.tone) : ""}
                  >
                    {syl.syllable}
                  </span>
                ))}
              </div>
            </div>

            {/* Frequency, HSK, Polyphone badges */}
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
              {freqBadge.freqLabel && (
                <span className="rounded-md bg-sky-500/12 px-2 py-0.5 font-medium text-sky-700 dark:text-sky-300">
                  {freqBadge.freqLabel}
                </span>
              )}
              {freqBadge.hskLabel && (
                <span className="rounded-md bg-violet-500/12 px-2 py-0.5 font-medium text-violet-700 dark:text-violet-300">
                  {freqBadge.hskLabel}
                </span>
              )}
              {dictEntry?.pos?.map((posTag) => (
                <span
                  key={posTag}
                  className="rounded-md bg-surface-muted px-2 py-0.5 font-medium text-muted"
                >
                  {posTag}
                </span>
              ))}
              {isPolyphone && (
                <button
                  type="button"
                  onClick={() => {
                    setPinyinDraft(
                      term?.customPinyin ?? pinyinInfo?.fullPinyin ?? ""
                    );
                    setEditingPinyin((v) => !v);
                  }}
                  className="rounded-md border border-amber-400/60 bg-amber-500/12 px-2 py-0.5 font-medium text-amber-800 hover:bg-amber-500/20 dark:text-amber-300"
                >
                  Polyphone {term?.customPinyin ? "• surchargé" : ""}
                </button>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onSpeak(word)}
              className="grid size-9 place-items-center rounded-lg border border-border text-muted hover:bg-surface-muted hover:text-foreground"
              aria-label={`Écouter ${word}`}
              title="Audio (a)"
            >
              <Volume2 className="size-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onTriggerXRay}
              className="grid size-9 place-items-center rounded-lg border border-border text-muted hover:bg-surface-muted hover:text-foreground"
              aria-label="Sentence X-Ray (Sprint 3)"
              title="Sentence X-Ray (x)"
            >
              <Sparkles className="size-4" aria-hidden="true" />
            </button>
            {onCloseMobile && (
              <button
                type="button"
                onClick={onCloseMobile}
                className="grid size-9 place-items-center rounded-lg border border-border text-muted hover:bg-surface-muted lg:hidden"
                aria-label="Fermer le panneau dictionnaire"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Polyphone alternative picker / manual override */}
        {editingPinyin && (
          <div className="mt-3 rounded-lg border border-border bg-surface-muted p-2.5 text-xs">
            <div className="mb-1.5 font-medium text-foreground">
              Lectures alternatives &amp; surcharge manuelle :
            </div>
            {alternativeReadings.length > 0 && (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {alternativeReadings.map((alt) => (
                  <button
                    key={alt}
                    type="button"
                    onClick={() => void handleSavePinyin(alt)}
                    className="rounded-md border border-border bg-surface px-2 py-1 hover:border-sky-500"
                  >
                    {alt}
                  </button>
                ))}
              </div>
            )}
            <div className="flex gap-1.5">
              <input
                type="text"
                value={pinyinDraft}
                onChange={(e) => setPinyinDraft(e.target.value)}
                placeholder="ex: háng ou hang2"
                aria-label="Surcharge manuelle du Pinyin"
                className="min-h-8 flex-1 rounded-md border border-border bg-surface px-2 text-xs"
              />
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSavePinyin(pinyinDraft)}
                className="rounded-md bg-slate-900 px-2.5 text-xs font-medium text-white dark:bg-sky-500 dark:text-slate-950"
              >
                OK
              </button>
              {term?.customPinyin && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSavePinyin("")}
                  className="rounded-md border border-border px-2 text-xs text-muted hover:text-foreground"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        )}

        {/* Status selector 0..5 + -1 */}
        <div
          className="mt-3 grid grid-cols-7 gap-1"
          role="group"
          aria-label="Statut de connaissance du mot"
        >
          {ORDERED_STATUSES.map((st) => {
            const meta = STATUS_META[st];
            const active = currentStatus === st;
            return (
              <button
                key={st}
                type="button"
                disabled={saving}
                onClick={() => void handleStatusClick(st)}
                title={`${meta.label} (${st === -1 ? "-" : st})`}
                aria-pressed={active}
                className={`min-h-9 rounded-lg border text-xs font-semibold transition ${
                  active
                    ? `${meta.pillClass} ring-2 ring-slate-900/20 dark:ring-sky-400/50`
                    : "border-border bg-background text-muted hover:bg-surface-muted hover:text-foreground"
                }`}
              >
                {meta.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Mine SRS card action */}
        {onOpenCreateCard && (
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onOpenCreateCard}
              className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 text-xs font-semibold text-sky-800 transition hover:bg-sky-500/20 dark:text-sky-200"
              title="Créer une carte SRS avec la phrase en contexte (raccourci s)"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>Créer carte SRS</span>
              <kbd className="hidden rounded border border-sky-500/30 px-1 text-[10px] font-normal sm:inline">
                s
              </kbd>
            </button>
            {minedModes.length > 0 && (
              <span
                className="shrink-0 rounded-md bg-emerald-500/12 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300"
                title="Cartes SRS déjà créées pour ce mot"
              >
                ✓{" "}
                {minedModes
                  .map((m) => (m === "reading" ? "Lect." : "Écoute"))
                  .join("+")}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Scrollable body */}
      <div className="panel-scroll flex-1 space-y-5 p-4 text-sm">
        {/* English Definitions (CC-CEDICT) */}
        <section aria-label="Définitions dictionnaire">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
            Definitions (English)
          </h3>
          {dictEntry ? (
            <div className="space-y-2.5">
              {dictEntry.readings.length === 1 &&
              dictEntry.kaikkiDefs &&
              dictEntry.kaikkiDefs.length > 0 ? (
                <>
                  {/* Single-reading word with Kaikki glosses: Wiktionary as clean primary block */}
                  <div className="rounded-lg border border-border bg-surface-muted/60 p-2.5">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1 text-xs font-semibold">
                        {parseMarkedPinyin(
                          dictEntry.readings[0].pinyinNumbered
                        ).map((s, i) => (
                          <span
                            key={`${s.syllable}-${i}`}
                            className={
                              toneColorsEnabled ? toneClassName(s.tone) : ""
                            }
                          >
                            {s.syllable}
                          </span>
                        ))}
                      </div>
                      <span className="text-[10px] font-medium uppercase tracking-wider text-muted">
                        Wiktionary
                      </span>
                    </div>
                    <ul className="list-disc space-y-0.5 pl-4 text-xs leading-relaxed text-foreground">
                      {dictEntry.kaikkiDefs.map((def, kIdx) => (
                        <li key={kIdx}>{def}</li>
                      ))}
                    </ul>
                  </div>

                  {/* CC-CEDICT collapsed by default (classifiers, alternative phrasings) */}
                  <details className="group rounded-lg border border-border/70 bg-background px-2.5 py-2 text-xs">
                    <summary className="cursor-pointer select-none font-medium text-muted hover:text-foreground">
                      Voir CC-CEDICT ({dictEntry.readings[0].definitions.length})
                    </summary>
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-4 leading-relaxed text-foreground/90">
                      {dictEntry.readings[0].definitions.map((def, dIdx) => (
                        <li key={dIdx}>{def}</li>
                      ))}
                    </ul>
                  </details>
                </>
              ) : (
                <>
                  {/* Polyphones or words without Kaikki: CC-CEDICT grouped by Pinyin reading */}
                  {dictEntry.readings.map((reading, rIdx) => {
                    const syls = parseMarkedPinyin(reading.pinyinNumbered);
                    return (
                      <div
                        key={`${reading.pinyinNumbered}-${rIdx}`}
                        className="rounded-lg border border-border bg-surface-muted/60 p-2.5"
                      >
                        <div className="mb-1 flex flex-wrap gap-1 text-xs font-semibold">
                          {syls.map((s, i) => (
                            <span
                              key={`${s.syllable}-${i}`}
                              className={
                                toneColorsEnabled ? toneClassName(s.tone) : ""
                              }
                            >
                              {s.syllable}
                            </span>
                          ))}
                        </div>
                        <ul className="list-disc space-y-0.5 pl-4 text-xs leading-relaxed text-foreground">
                          {reading.definitions.map((def, dIdx) => (
                            <li key={dIdx}>{def}</li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}

                  {/* Non-redundant Kaikki additions collapsed under <details> for polyphones */}
                  {dictEntry.kaikkiDefs && dictEntry.kaikkiDefs.length > 0 && (
                    <details className="group rounded-lg border border-border/70 bg-background px-2.5 py-2 text-xs">
                      <summary className="cursor-pointer select-none font-medium text-muted hover:text-foreground">
                        Voir Wiktionary ({dictEntry.kaikkiDefs.length})
                      </summary>
                      <ul className="mt-1.5 list-disc space-y-0.5 pl-4 leading-relaxed text-foreground/90">
                        {dictEntry.kaikkiDefs.map((def, kIdx) => (
                          <li key={kIdx}>{def}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </>
              )}
            </div>
          ) : subWordEntries.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs text-muted">
                Pas d&apos;entrée exacte pour « {word} » — découpage par
                sous-mots CC-CEDICT :
              </p>
              {subWordEntries.map(({ part, entry }, idx) => {
                const reading = entry?.readings[0];
                const syls = reading
                  ? parseNumberedPinyin(reading.pinyinNumbered)
                  : [];
                return (
                  <button
                    key={`${part}-${idx}`}
                    type="button"
                    onClick={() => onSelectWord(part)}
                    className="block w-full rounded-lg border border-border bg-surface-muted/60 p-2.5 text-left transition hover:border-sky-400"
                  >
                    <div className="mb-0.5 flex items-baseline gap-2">
                      <span className="zh-text text-base font-bold text-foreground">
                        {part}
                      </span>
                      <span className="flex flex-wrap gap-1 text-xs font-semibold">
                        {syls.map((s, i) => (
                          <span
                            key={`${s.syllable}-${i}`}
                            className={
                              toneColorsEnabled ? toneClassName(s.tone) : ""
                            }
                          >
                            {s.syllable}
                          </span>
                        ))}
                      </span>
                    </div>
                    {reading && (
                      <p className="text-xs leading-relaxed text-muted">
                        {reading.definitions.slice(0, 3).join("; ")}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-border p-3 text-xs text-muted">
              Aucune entrée exacte dans CC-CEDICT pour « {word} ». Consulte la
              décomposition caractère par caractère ci-dessous.
            </p>
          )}
        </section>

        {/* Personal Note */}
        <section aria-label="Note personnelle">
          <label
            htmlFor="term-custom-note"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted"
          >
            Note personnelle
          </label>
          <div className="flex gap-1.5">
            <input
              id="term-custom-note"
              type="text"
              value={currentNoteValue}
              onChange={(e) => setNoteDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleSaveNote();
                }
              }}
              placeholder="Ajouter une nuance, un moyen mnémotechnique…"
              className="min-h-9 flex-1 rounded-lg border border-border bg-background px-2.5 text-xs"
            />
            {noteDraft !== null && noteDraft !== (term?.customNote ?? "") && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveNote()}
                className="rounded-lg bg-slate-900 px-3 text-xs font-medium text-white dark:bg-sky-500 dark:text-slate-950"
              >
                Sauver
              </button>
            )}
          </div>
        </section>

        {/* Hanzi Decomposition + Component Families */}
        {hanziChars.length > 0 && (
          <section aria-label="Décomposition Hanzi">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                <Layers className="size-3.5" aria-hidden="true" />
                <span>Décomposition Hanzi</span>
              </h3>
              {hanziChars.length > 1 && (
                <div className="flex gap-1">
                  {hanziChars.map((ch, idx) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => {
                        setSelectedCharIndex(idx);
                        setActiveComponent(null);
                      }}
                      className={`grid size-7 place-items-center rounded-md border text-sm font-medium ${
                        idx === safeCharIndex
                          ? "border-slate-900 bg-slate-900 text-white dark:border-sky-400 dark:bg-sky-500/20 dark:text-sky-200"
                          : "border-border bg-background hover:bg-surface-muted"
                      }`}
                    >
                      {ch}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {activeChar && charMeta ? (
              <div className="space-y-3 rounded-xl border border-border bg-surface-muted/50 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-baseline gap-2.5">
                    <span className="zh-text text-3xl font-bold leading-none">
                      {activeChar}
                    </span>
                    <div>
                      <div className="text-xs font-semibold text-foreground">
                        {charMeta.pinyin.join(", ")}
                      </div>
                      {charMeta.definition && (
                        <div className="text-xs text-muted">
                          {charMeta.definition}
                        </div>
                      )}
                    </div>
                  </div>
                  {charMeta.decomposition && (
                    <span
                      className="rounded-md border border-border bg-surface px-2 py-0.5 font-mono text-xs"
                      title="Structure IDS"
                    >
                      {charMeta.decomposition}
                    </span>
                  )}
                </div>

                {charMeta.etymology && (
                  <div className="rounded-lg bg-surface p-2 text-xs text-muted">
                    <span className="font-semibold text-foreground capitalize">
                      {charMeta.etymology.type ?? "etymology"}
                    </span>
                    {charMeta.etymology.semantic && (
                      <span>
                        {" "}
                        · sémantique{" "}
                        <strong className="text-foreground">
                          {charMeta.etymology.semantic}
                        </strong>
                      </span>
                    )}
                    {charMeta.etymology.phonetic && (
                      <span>
                        {" "}
                        · phonétique{" "}
                        <strong className="text-foreground">
                          {charMeta.etymology.phonetic}
                        </strong>
                      </span>
                    )}
                    {charMeta.etymology.hint && (
                      <div className="mt-0.5 italic">
                        “{charMeta.etymology.hint}”
                      </div>
                    )}
                  </div>
                )}

                {/* Clickable components to open Component Family view */}
                {charMeta.components.length > 0 && (
                  <div>
                    <div className="mb-1.5 flex items-center gap-1 text-[11px] font-medium text-muted">
                      <GitBranch className="size-3" aria-hidden="true" />
                      <span>
                        Composants (clique pour explorer la famille) :
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {charMeta.components.map((comp) => {
                        const isSelected = activeComponent === comp;
                        const count = lookupComponent(comp).length;
                        return (
                          <button
                            key={comp}
                            type="button"
                            onClick={() =>
                              setActiveComponent(isSelected ? null : comp)
                            }
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                              isSelected
                                ? "border-sky-500 bg-sky-500/15 text-sky-800 dark:text-sky-200"
                                : "border-border bg-surface hover:border-sky-400"
                            }`}
                          >
                            <span className="text-base leading-none">
                              {comp}
                            </span>
                            {comp === charMeta.radical && (
                              <span className="text-[10px] text-muted">
                                rad.
                              </span>
                            )}
                            <span className="text-[10px] text-muted">
                              ({count})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Component Family Explorer */}
                {activeComponent && componentFamily.length > 0 && (
                  <div className="rounded-lg border border-sky-500/30 bg-surface p-2.5">
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="font-semibold">
                        Famille de « {activeComponent} » (
                        {componentFamily.length} affichés)
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveComponent(null)}
                        className="text-muted hover:text-foreground"
                      >
                        Fermer
                      </button>
                    </div>
                    <div className="grid grid-cols-6 gap-1.5">
                      {componentFamily.map((familyChar) => {
                        const fTerm = termsByWord.get(familyChar);
                        const fStatus = toTermStatus(fTerm?.status);
                        const fEntry = lookup(familyChar);
                        const fPinyin = fEntry?.readings[0]
                          ? parseNumberedPinyin(
                              fEntry.readings[0].pinyinNumbered
                            )[0]?.syllable
                          : "";
                        return (
                          <button
                            key={familyChar}
                            type="button"
                            onClick={() => {
                              onSelectWord(familyChar);
                              setSelectedCharIndex(0);
                            }}
                            title={`${familyChar} ${fPinyin} — ${
                              fEntry?.readings[0]?.definitions[0] ?? ""
                            }`}
                            className={`flex flex-col items-center justify-center rounded-lg border py-1.5 transition hover:scale-[1.03] ${STATUS_META[fStatus].pillClass}`}
                          >
                            <span className="text-lg leading-tight font-medium">
                              {familyChar}
                            </span>
                            <span className="text-[10px] opacity-80 leading-tight">
                              {fPinyin || "·"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-muted">
                Pas de fiche de décomposition pour ce caractère.
              </p>
            )}
          </section>
        )}

        {/* Associative Network: user's known/learning words containing activeChar */}
        {activeChar && (
          <section aria-label="Réseau associatif">
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
              <Network className="size-3.5" aria-hidden="true" />
              <span>Tes mots contenant « {activeChar} »</span>
            </h3>
            {associativeWords.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {associativeWords.map((t) => {
                  const st = toTermStatus(t.status);
                  const entry = lookup(t.word);
                  const gloss = entry?.readings[0]?.definitions[0];
                  return (
                    <button
                      key={t._id}
                      type="button"
                      onClick={() => {
                        onSelectWord(t.word);
                        setSelectedCharIndex(0);
                        setActiveComponent(null);
                      }}
                      title={gloss}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition hover:opacity-85 ${STATUS_META[st].pillClass}`}
                    >
                      <span className="text-sm">{t.word}</span>
                      {gloss && (
                        <span className="max-w-28 truncate text-[11px] opacity-80">
                          {gloss}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-muted">
                Aucun autre mot enregistré contenant « {activeChar} » pour le
                moment.
              </p>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
