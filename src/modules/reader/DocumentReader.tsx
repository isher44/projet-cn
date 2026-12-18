"use client";

import { useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../../convex/_generated/api";
import { hasDictEntry } from "@/core/dict-db";
import { speakChineseText } from "@/core/speech";
import {
  containsChinese,
  extractSentenceAtOffset,
  extractUniqueHanzi,
  TextToken,
  tokenize,
} from "@/core/nlp-zh";
import { CardSourceType, CreateCardDialog } from "./CreateCardDialog";
import { DictionaryPanel } from "./DictionaryPanel";
import {
  DocumentItem,
  STATUS_META,
  TermDoc,
  TermStatus,
  toTermStatus,
} from "./types";
import {
  ArrowLeft,
  Globe,
  Lock,
  Minus,
  Plus,
  Sparkles,
  Volume2,
} from "lucide-react";

interface DocumentReaderProps {
  document: DocumentItem;
  terms: TermDoc[];
  toneColorsEnabled: boolean;
  onBack: () => void;
}

export function DocumentReader({
  document: doc,
  terms,
  toneColorsEnabled,
  onBack,
}: DocumentReaderProps) {
  const upsertTerm = useMutation(api.terms.upsertTerm);
  const updateKnownRatio = useMutation(api.documents.updateKnownRatio);
  const updateSharing = useMutation(api.documents.updateSharing);
  const minedWords = useQuery(api.srs.listMinedWords);

  const [activeTokenId, setActiveTokenId] = useState<number | null>(null);
  const [customSelection, setCustomSelection] = useState<{
    word: string;
    start: number;
    end: number;
  } | null>(null);
  const [inspectorWordOverride, setInspectorWordOverride] = useState<
    string | null
  >(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [cardDialogOpen, setCardDialogOpen] = useState(false);
  const [fontSizePx, setFontSizePx] = useState(24);
  const [highlightSentence, setHighlightSentence] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const minedModesByWord = useMemo(() => {
    const map = new Map<string, Array<"reading" | "listening">>();
    if (!minedWords) return map;
    for (const item of minedWords) {
      map.set(item.word, item.modes);
    }
    return map;
  }, [minedWords]);

  const cardSourceType: CardSourceType =
    doc.type === "text" ? "reader" : doc.type;

  const lastRatioSavedRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const tokenButtonsRef = useRef<Map<number, HTMLButtonElement>>(new Map());

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const termsByWord = useMemo(() => {
    const map = new Map<string, TermDoc>();
    for (const t of terms) map.set(t.word, t);
    return map;
  }, [terms]);

  const customWordsSet = useMemo(() => {
    const set = new Set<string>();
    for (const t of terms) {
      if (Array.from(t.word).length >= 2) set.add(t.word);
    }
    return set;
  }, [terms]);

  const tokens = useMemo(
    () => tokenize(doc.content, customWordsSet, hasDictEntry),
    [doc.content, customWordsSet]
  );

  const chineseTokens = useMemo(
    () => tokens.filter((t) => t.isChinese),
    [tokens]
  );

  const tokenById = useMemo(() => {
    const map = new Map<number, TextToken>();
    for (const t of tokens) map.set(t.id, t);
    return map;
  }, [tokens]);

  // Document coverage & global unique Hanzi metrics
  const docStats = useMemo(() => {
    let totalTracked = 0;
    let knownTokens = 0;
    const uniqueDocWords = new Set<string>();

    for (const tok of chineseTokens) {
      const st = toTermStatus(termsByWord.get(tok.text)?.status);
      if (st === -1) continue;
      totalTracked++;
      uniqueDocWords.add(tok.text);
      if (st === 5) knownTokens++;
    }

    const ratio = totalTracked > 0 ? knownTokens / totalTracked : 0;

    // Global known words & unique Hanzi
    let totalKnownWords = 0;
    const knownHanzi = new Set<string>();
    for (const t of terms) {
      if (t.status === 5) {
        totalKnownWords++;
        for (const ch of extractUniqueHanzi(t.word)) knownHanzi.add(ch);
      }
    }

    return {
      knownPercent: Math.round(ratio * 100),
      ratio,
      uniqueDocWords: uniqueDocWords.size,
      totalKnownWords,
      uniqueKnownHanzi: knownHanzi.size,
    };
  }, [chineseTokens, termsByWord, terms]);

  // Persist knownRatio on owner document when it changes meaningfully
  useEffect(() => {
    if (!doc.isOwner) return;
    const rounded = Math.round(docStats.ratio * 1000) / 1000;
    if (
      lastRatioSavedRef.current !== null &&
      Math.abs(lastRatioSavedRef.current - rounded) < 0.005
    ) {
      return;
    }
    if (
      doc.knownRatio !== undefined &&
      Math.abs(doc.knownRatio - rounded) < 0.005
    ) {
      lastRatioSavedRef.current = rounded;
      return;
    }
    lastRatioSavedRef.current = rounded;
    void updateKnownRatio({ id: doc._id, knownRatio: rounded });
  }, [doc._id, doc.isOwner, doc.knownRatio, docStats.ratio, updateKnownRatio]);

  const activeToken =
    activeTokenId !== null ? (tokenById.get(activeTokenId) ?? null) : null;

  const selectedWord =
    inspectorWordOverride ?? customSelection?.word ?? activeToken?.text ?? null;

  const activeSpan = useMemo(() => {
    if (customSelection) {
      return { start: customSelection.start, end: customSelection.end };
    }
    if (activeToken) {
      return { start: activeToken.start, end: activeToken.end };
    }
    return null;
  }, [customSelection, activeToken]);

  const activeSentence = useMemo(() => {
    if (!activeSpan) return undefined;
    return extractSentenceAtOffset(doc.content, activeSpan.start, activeSpan.end);
  }, [doc.content, activeSpan]);

  const speakChinese = useCallback(
    (text: string) => {
      void speakChineseText(text, {
        allowNativeWordLookup: true,
        rate: 0.9,
      }).then((res) => {
        if (!res.ok && res.message) {
          showToast(res.message);
        }
      });
    },
    [showToast]
  );

  const handleSetStatus = useCallback(
    async (
      word: string,
      status: TermStatus,
      extra?: { customPinyin?: string; customNote?: string }
    ) => {
      await upsertTerm({
        word,
        status,
        ...(extra?.customPinyin !== undefined
          ? { customPinyin: extra.customPinyin }
          : {}),
        ...(extra?.customNote !== undefined
          ? { customNote: extra.customNote }
          : {}),
      });
    },
    [upsertTerm]
  );

  const handleTokenClick = useCallback(
    (
      token: TextToken,
      mergeModifier: boolean,
      event: React.MouseEvent<HTMLButtonElement>
    ) => {
      if (mergeModifier) {
        event.preventDefault();
      }
      setInspectorWordOverride(null);
      setMobileSheetOpen(true);

      if (mergeModifier && activeToken) {
        const start = Math.min(activeToken.start, token.start);
        const end = Math.max(activeToken.end, token.end);
        const merged = doc.content.slice(start, end).replace(/\s+/g, "");
        if (merged && containsChinese(merged) && Array.from(merged).length <= 12) {
          setCustomSelection({ word: merged, start, end });
          showToast(`Expression fusionnée : ${merged}`);
          return;
        }
      }

      setCustomSelection(null);
      setActiveTokenId(token.id);
    },
    [activeToken, doc.content, showToast]
  );

  const handleTextSelectionMouseUp = useCallback(() => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const raw = sel.toString().trim().replace(/\s+/g, "");
    const charCount = Array.from(raw).length;
    if (charCount >= 2 && charCount <= 12 && containsChinese(raw)) {
      const idx = doc.content.indexOf(raw);
      setInspectorWordOverride(null);
      setCustomSelection({
        word: raw,
        start: idx >= 0 ? idx : 0,
        end: idx >= 0 ? idx + raw.length : raw.length,
      });
      setMobileSheetOpen(true);
      showToast(`Sélection multi-caractères : ${raw}`);
    }
  }, [doc.content, showToast]);

  const handleTriggerXRay = useCallback(() => {
    setHighlightSentence((prev) => !prev);
    showToast(
      "Sentence X-Ray IA (alignement syntaxique) arrive au Sprint 3 — phrase surlignée."
    );
  }, [showToast]);

  const focusToken = useCallback((tokenId: number) => {
    setActiveTokenId(tokenId);
    const btn = tokenButtonsRef.current.get(tokenId);
    if (btn) {
      btn.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, []);

  const findVerticalTokenId = useCallback(
    (direction: "up" | "down"): number | null => {
      if (chineseTokens.length === 0) return null;
      if (activeTokenId === null) {
        return direction === "down"
          ? chineseTokens[0].id
          : chineseTokens[chineseTokens.length - 1].id;
      }

      const currentBtn = tokenButtonsRef.current.get(activeTokenId);
      if (!currentBtn) return null;

      const currentRect = currentBtn.getBoundingClientRect();
      const currentCenterX = currentRect.left + currentRect.width / 2;
      const currentTop = currentRect.top;
      const lineThresholdPx = Math.max(8, currentRect.height * 0.45);

      const candidates: Array<{
        id: number;
        dy: number;
        dx: number;
      }> = [];

      for (const tok of chineseTokens) {
        if (tok.id === activeTokenId) continue;
        const btn = tokenButtonsRef.current.get(tok.id);
        if (!btn) continue;
        const rect = btn.getBoundingClientRect();
        const dy =
          direction === "down"
            ? rect.top - currentTop
            : currentTop - rect.top;
        if (dy > lineThresholdPx) {
          const centerX = rect.left + rect.width / 2;
          candidates.push({
            id: tok.id,
            dy,
            dx: Math.abs(centerX - currentCenterX),
          });
        }
      }

      if (candidates.length === 0) return null;

      // Pick the visually closest row first, then closest horizontal center on that row
      const minDy = Math.min(...candidates.map((c) => c.dy));
      const sameRowTolerance = Math.max(10, currentRect.height * 0.5);
      const nearestRow = candidates.filter(
        (c) => c.dy - minDy <= sameRowTolerance
      );
      nearestRow.sort((a, b) => a.dx - b.dx);
      return nearestRow[0]?.id ?? null;
    },
    [chineseTokens, activeTokenId]
  );

  const handleOpenCreateCard = useCallback(() => {
    if (!selectedWord) return;
    setCardDialogOpen(true);
  }, [selectedWord]);

  // PC Keyboard Shortcuts: Left/Right/Up/Down, 0-5, -, s, a, x, Escape
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (cardDialogOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        if (chineseTokens.length === 0) return;
        e.preventDefault();
        setCustomSelection(null);
        setInspectorWordOverride(null);

        const currentIdx = chineseTokens.findIndex(
          (t) => t.id === activeTokenId
        );
        const nextIdx =
          e.key === "ArrowRight"
            ? currentIdx < 0
              ? 0
              : Math.min(chineseTokens.length - 1, currentIdx + 1)
            : currentIdx <= 0
              ? 0
              : currentIdx - 1;
        focusToken(chineseTokens[nextIdx].id);
        return;
      }

      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (chineseTokens.length === 0) return;
        e.preventDefault();
        setCustomSelection(null);
        setInspectorWordOverride(null);

        const nextId = findVerticalTokenId(
          e.key === "ArrowDown" ? "down" : "up"
        );
        if (nextId !== null) {
          focusToken(nextId);
        }
        return;
      }

      if (
        selectedWord &&
        ["0", "1", "2", "3", "4", "5"].includes(e.key) &&
        !e.ctrlKey &&
        !e.metaKey
      ) {
        e.preventDefault();
        const nextStatus = Number(e.key) as TermStatus;
        void handleSetStatus(selectedWord, nextStatus);
        showToast(
          `${selectedWord} → ${STATUS_META[nextStatus].label} (${nextStatus})`
        );
        return;
      }

      if (selectedWord && (e.key === "-" || e.key.toLowerCase() === "i")) {
        e.preventDefault();
        void handleSetStatus(selectedWord, -1);
        showToast(`${selectedWord} → Ignoré`);
        return;
      }

      if (e.key.toLowerCase() === "a" && !e.ctrlKey && !e.metaKey) {
        const toSpeak = e.shiftKey ? activeSentence : selectedWord;
        if (toSpeak) {
          e.preventDefault();
          speakChinese(toSpeak);
        }
        return;
      }

      if (e.key.toLowerCase() === "s" && !e.ctrlKey && !e.metaKey) {
        if (selectedWord) {
          e.preventDefault();
          setCardDialogOpen(true);
        }
        return;
      }

      if (e.key.toLowerCase() === "x" && !e.ctrlKey && !e.metaKey) {
        if (activeSentence) {
          e.preventDefault();
          handleTriggerXRay();
        }
        return;
      }

      if (e.key === "Escape") {
        setMobileSheetOpen(false);
        setCustomSelection(null);
        setInspectorWordOverride(null);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    cardDialogOpen,
    chineseTokens,
    activeTokenId,
    selectedWord,
    activeSentence,
    focusToken,
    findVerticalTokenId,
    handleSetStatus,
    speakChinese,
    handleTriggerXRay,
    showToast,
  ]);

  // Group tokens into paragraphs for clean reading flow
  const paragraphs = useMemo(() => {
    const groups: TextToken[][] = [[]];
    for (const tok of tokens) {
      if (tok.isNewline) {
        groups.push([]);
      } else {
        groups[groups.length - 1].push(tok);
      }
    }
    return groups;
  }, [tokens]);

  return (
    <div className="flex-1 flex flex-col min-w-0">
      {/* Sub-header: document title, coverage stats, controls */}
      <div className="border-b border-border bg-surface px-4 py-2.5">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border px-2.5 text-xs font-medium text-muted hover:bg-surface-muted hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              <span>Bibliothèque</span>
            </button>

            <h1 className="truncate text-sm font-semibold sm:text-base">
              {doc.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-2 rounded-lg border border-border bg-surface-muted px-2.5 py-1.5">
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {docStats.knownPercent}% connu
              </span>
              <span className="text-muted" aria-hidden="true">
                ·
              </span>
              <span className="text-muted md:hidden">
                {docStats.totalKnownWords} mots / {docStats.uniqueKnownHanzi} Hanzi
              </span>
              <span className="hidden md:inline text-muted">
                {docStats.uniqueDocWords} mots uniques
              </span>
            </div>

            {doc.isOwner && (
              <button
                type="button"
                onClick={() =>
                  void updateSharing({ id: doc._id, isShared: !doc.isShared })
                }
                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-border px-2.5 text-muted hover:bg-surface-muted hover:text-foreground"
                title={
                  doc.isShared
                    ? "Partagé avec les autres utilisateurs (clique pour rendre privé)"
                    : "Privé (clique pour partager)"
                }
              >
                {doc.isShared ? (
                  <>
                    <Globe className="size-3.5 text-sky-600" aria-hidden="true" />
                    <span>Partagé</span>
                  </>
                ) : (
                  <>
                    <Lock className="size-3.5" aria-hidden="true" />
                    <span>Privé</span>
                  </>
                )}
              </button>
            )}

            <div
              className="flex items-center rounded-lg border border-border"
              role="group"
              aria-label="Taille du texte"
            >
              <button
                type="button"
                onClick={() => setFontSizePx((s) => Math.max(18, s - 2))}
                className="grid size-8 place-items-center text-muted hover:bg-surface-muted hover:text-foreground"
                aria-label="Réduire la taille du texte"
              >
                <Minus className="size-3.5" aria-hidden="true" />
              </button>
              <span className="px-1.5 font-mono text-[11px] text-muted">
                {fontSizePx}
              </span>
              <button
                type="button"
                onClick={() => setFontSizePx((s) => Math.min(36, s + 2))}
                className="grid size-8 place-items-center text-muted hover:bg-surface-muted hover:text-foreground"
                aria-label="Agrandir la taille du texte"
              >
                <Plus className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main 2-column grid (PC-first) */}
      <div className="mx-auto grid w-full max-w-7xl flex-1 lg:grid-cols-[minmax(0,1fr)_400px]">
        {/* Left: Reading Canvas */}
        <article
          className="min-w-0 px-5 py-7 sm:px-10 sm:py-10"
          onMouseUp={handleTextSelectionMouseUp}
        >
          {/* Optional active sentence preview bar */}
          {highlightSentence && activeSentence && (
            <div className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-sky-400/40 bg-sky-500/8 px-4 py-3 text-sm">
              <div className="min-w-0">
                <div className="mb-0.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                  <Sparkles className="size-3" aria-hidden="true" />
                  <span>Phrase sélectionnée (Sentence X-Ray au Sprint 3)</span>
                </div>
                <p className="zh-text text-lg text-foreground">
                  {activeSentence}
                </p>
              </div>
              <button
                type="button"
                onClick={() => speakChinese(activeSentence)}
                className="grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-surface text-muted hover:text-foreground"
                aria-label="Lire la phrase"
              >
                <Volume2 className="size-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Reading paragraphs — NO permanent Pinyin above text per pedagogical rule */}
          <div
            lang="zh-Hans"
            className="zh-text space-y-5 select-text"
            style={{ fontSize: `${fontSizePx}px` }}
          >
            {paragraphs.map((para, pIdx) => {
              if (para.length === 0) {
                return <div key={`empty-${pIdx}`} className="h-2" />;
              }
              return (
                <p key={`p-${pIdx}`} className="leading-[2.15]">
                  {para.map((tok) => {
                    if (!tok.isChinese) {
                      return (
                        <span key={tok.id} className="text-foreground/85">
                          {tok.text}
                        </span>
                      );
                    }

                    const status = toTermStatus(
                      termsByWord.get(tok.text)?.status
                    );
                    const isActive =
                      customSelection !== null
                        ? tok.start >= customSelection.start &&
                          tok.end <= customSelection.end
                        : tok.id === activeTokenId;

                    return (
                      <button
                        key={tok.id}
                        ref={(el) => {
                          if (el) {
                            tokenButtonsRef.current.set(tok.id, el);
                          } else {
                            tokenButtonsRef.current.delete(tok.id);
                          }
                        }}
                        type="button"
                        onClick={(e) =>
                          handleTokenClick(tok, e.ctrlKey || e.metaKey, e)
                        }
                        className={`mx-[1px] inline rounded-md px-0.5 transition-colors cursor-pointer ${
                          STATUS_META[status].tokenClass
                        } ${
                          isActive
                            ? "ring-2 ring-slate-900 dark:ring-sky-400 bg-sky-500/20"
                            : ""
                        }`}
                      >
                        {tok.text}
                      </button>
                    );
                  })}
                </p>
              );
            })}
          </div>

          {/* Subtle keyboard hint footer on desktop */}
          <footer className="mt-10 hidden border-t border-border pt-4 text-xs text-muted lg:flex lg:flex-wrap lg:items-center lg:gap-x-4 lg:gap-y-1">
            <span>
              <kbd className="rounded border border-border px-1">←</kbd>{" "}
              <kbd className="rounded border border-border px-1">→</kbd>{" "}
              <kbd className="rounded border border-border px-1">↑</kbd>{" "}
              <kbd className="rounded border border-border px-1">↓</kbd> naviguer
            </span>
            <span>
              <kbd className="rounded border border-border px-1">0</kbd>–
              <kbd className="rounded border border-border px-1">5</kbd> statut
            </span>
            <span>
              <kbd className="rounded border border-border px-1">-</kbd> ignorer
            </span>
            <span>
              <kbd className="rounded border border-border px-1">s</kbd> carte SRS
            </span>
            <span>
              <kbd className="rounded border border-border px-1">a</kbd> audio
            </span>
            <span>
              <kbd className="rounded border border-border px-1">x</kbd> phrase
            </span>
            <span>
              <kbd className="rounded border border-border px-1">
                Ctrl+Clic
              </kbd>{" "}
              ou surligner → fusionner un mot
            </span>
          </footer>
        </article>

        {/* Right: Sticky Desktop Dictionary Sidebar */}
        <aside
          aria-label="Panneau dictionnaire et décomposition Hanzi"
          className="hidden border-l border-border bg-surface lg:block lg:sticky lg:top-[57px] lg:h-[calc(100dvh-57px)]"
        >
          <DictionaryPanel
            key={selectedWord ?? "empty"}
            word={selectedWord}
            sentenceContext={activeSentence}
            termsByWord={termsByWord}
            allTerms={terms}
            toneColorsEnabled={toneColorsEnabled}
            minedModes={
              selectedWord ? (minedModesByWord.get(selectedWord) ?? []) : []
            }
            onSetStatus={handleSetStatus}
            onSelectWord={(nextWord) => setInspectorWordOverride(nextWord)}
            onSpeak={speakChinese}
            onTriggerXRay={handleTriggerXRay}
            onOpenCreateCard={handleOpenCreateCard}
          />
        </aside>
      </div>

      {/* Mobile Bottom Sheet */}
      {mobileSheetOpen && selectedWord && (
        <div className="fixed inset-x-0 bottom-0 z-40 lg:hidden">
          <div
            className="fixed inset-0 bg-black/35 backdrop-blur-[1px]"
            onClick={() => setMobileSheetOpen(false)}
            aria-hidden="true"
          />
          <aside
            aria-label="Panneau dictionnaire mobile"
            className="relative z-10 flex max-h-[78dvh] flex-col rounded-t-2xl border-t border-border bg-surface shadow-2xl"
          >
            <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-border" />
            <div className="min-h-0 flex-1 overflow-hidden">
              <DictionaryPanel
                key={selectedWord}
                word={selectedWord}
                sentenceContext={activeSentence}
                termsByWord={termsByWord}
                allTerms={terms}
                toneColorsEnabled={toneColorsEnabled}
                minedModes={minedModesByWord.get(selectedWord) ?? []}
                onSetStatus={handleSetStatus}
                onSelectWord={(nextWord) => setInspectorWordOverride(nextWord)}
                onSpeak={speakChinese}
                onTriggerXRay={handleTriggerXRay}
                onOpenCreateCard={handleOpenCreateCard}
                onCloseMobile={() => setMobileSheetOpen(false)}
              />
            </div>
          </aside>
        </div>
      )}

      {/* SRS Card Creation Modal */}
      {selectedWord && (
        <CreateCardDialog
          key={`${selectedWord}-${cardDialogOpen ? "open" : "closed"}`}
          open={cardDialogOpen}
          word={selectedWord}
          initialSentence={activeSentence || selectedWord}
          sourceType={cardSourceType}
          sourceDocId={doc._id}
          existingModes={minedModesByWord.get(selectedWord) ?? []}
          toneColorsEnabled={toneColorsEnabled}
          onClose={() => setCardDialogOpen(false)}
          onCreated={showToast}
        />
      )}

      {/* Toast feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-xs font-medium text-white shadow-lg dark:bg-sky-500 dark:text-slate-950"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
