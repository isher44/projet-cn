/**
 * Centralized Mandarin Chinese audio playback helper (Reader + SRS).
 * Playback priority:
 * 1. Stored audio URL (e.g. Azure TTS cached in Convex File Storage, Sprint 3)
 * 2. Native human audio from audio-cmn for isolated short HSK words (no OS voice needed)
 * 3. Browser Web Speech API with explicit zh-CN / zh voice selection
 */

const AUDIO_CMN_HSK_BASE =
  "https://raw.githubusercontent.com/hugolpz/audio-cmn/master/64k/hsk";

const SHORT_HAN_WORD_REGEX = /^\p{Script=Han}{1,4}$/u;

export interface SpeakResult {
  ok: boolean;
  source?: "stored" | "audio-cmn" | "web-speech";
  reason?: "no_zh_voice" | "unsupported" | "playback_error";
  message?: string;
}

export interface SpeakOptions {
  /** Optional stored audio URL (Convex File Storage / Azure TTS) */
  audioUrl?: string | null;
  /** Allow native human HSK word lookup via audio-cmn (best for single words) */
  allowNativeWordLookup?: boolean;
  /** Speech rate for Web Speech API (default 0.88) */
  rate?: number;
  onStart?: () => void;
  onEnd?: () => void;
}

let activeAudioEl: HTMLAudioElement | null = null;
// Keep a module-level reference to avoid Chromium's SpeechSynthesisUtterance GC bug
let activeUtterance: SpeechSynthesisUtterance | null = null;
const missingAudioCmnWords = new Set<string>();

export function stopChineseAudio(): void {
  if (activeAudioEl) {
    activeAudioEl.pause();
    activeAudioEl.currentTime = 0;
    activeAudioEl = null;
  }
  activeUtterance = null;
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors
    }
  }
}

function playHtmlAudio(
  url: string,
  onStart?: () => void,
  onEnd?: () => void
): Promise<boolean> {
  return new Promise((resolve) => {
    const audio = new Audio(url);
    activeAudioEl = audio;
    let settled = false;

    const cleanupAndResolve = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    audio.onplaying = () => {
      onStart?.();
      cleanupAndResolve(true);
    };
    audio.onended = () => {
      if (activeAudioEl === audio) activeAudioEl = null;
      onEnd?.();
      cleanupAndResolve(true);
    };
    audio.onerror = () => {
      if (activeAudioEl === audio) activeAudioEl = null;
      onEnd?.();
      cleanupAndResolve(false);
    };

    void audio.play().catch(() => {
      if (activeAudioEl === audio) activeAudioEl = null;
      onEnd?.();
      cleanupAndResolve(false);
    });
  });
}

function getVoicesWithWait(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return Promise.resolve([]);
  }

  const existing = window.speechSynthesis.getVoices();
  if (existing.length > 0) return Promise.resolve(existing);

  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      window.speechSynthesis.removeEventListener("voiceschanged", onChange);
      resolve(window.speechSynthesis.getVoices());
    };
    const onChange = () => finish();
    const timer = window.setTimeout(finish, 350);
    window.speechSynthesis.addEventListener("voiceschanged", onChange);
  });
}

function pickChineseVoice(
  voices: SpeechSynthesisVoice[]
): SpeechSynthesisVoice | null {
  const zhVoices = voices.filter((v) =>
    v.lang.toLowerCase().replace("_", "-").startsWith("zh")
  );
  if (zhVoices.length === 0) return null;

  const scoreVoice = (v: SpeechSynthesisVoice): number => {
    const lang = v.lang.toLowerCase().replace("_", "-");
    const name = v.name.toLowerCase();
    let score = 0;
    if (lang === "zh-cn" || lang.startsWith("zh-hans")) score += 50;
    else if (lang.startsWith("zh-tw") || lang.startsWith("zh-sg")) score += 20;
    if (
      name.includes("xiaoxiao") ||
      name.includes("yunxi") ||
      name.includes("natural") ||
      name.includes("google")
    ) {
      score += 30;
    }
    if (!v.localService) score += 10;
    return score;
  };

  zhVoices.sort((a, b) => scoreVoice(b) - scoreVoice(a));
  return zhVoices[0] ?? null;
}

export async function speakChineseText(
  rawText: string,
  options: SpeakOptions = {}
): Promise<SpeakResult> {
  if (typeof window === "undefined") {
    return { ok: false, reason: "unsupported" };
  }

  const text = rawText.trim();
  if (!text) return { ok: false, reason: "unsupported" };

  stopChineseAudio();

  // 1. Stored audio URL (Convex File Storage / Azure TTS)
  if (options.audioUrl) {
    const played = await playHtmlAudio(
      options.audioUrl,
      options.onStart,
      options.onEnd
    );
    if (played) {
      return { ok: true, source: "stored" };
    }
  }

  // 2. Native human audio-cmn lookup for isolated HSK words (works even without OS zh voice)
  if (
    options.allowNativeWordLookup &&
    SHORT_HAN_WORD_REGEX.test(text) &&
    !missingAudioCmnWords.has(text)
  ) {
    const url = `${AUDIO_CMN_HSK_BASE}/${encodeURIComponent(`cmn-${text}.mp3`)}`;
    const played = await playHtmlAudio(url, options.onStart, options.onEnd);
    if (played) {
      return { ok: true, source: "audio-cmn" };
    }
    missingAudioCmnWords.add(text);
  }

  // 3. Browser Web Speech API with explicit zh-CN voice check
  if (!("speechSynthesis" in window)) {
    return {
      ok: false,
      reason: "unsupported",
      message: "Synthèse vocale indisponible sur ce navigateur.",
    };
  }

  const voices = await getVoicesWithWait();
  const zhVoice = pickChineseVoice(voices);
  if (!zhVoice) {
    options.onEnd?.();
    return {
      ok: false,
      reason: "no_zh_voice",
      message:
        "Aucune voix chinoise (zh-CN) détectée sur Windows/ce navigateur. Installe la voix « Chinois (simplifié) » dans Paramètres Windows > Voix (ou attends Azure TTS au Sprint 3).",
    };
  }

  // Small delay after cancel() avoids a well-known Chromium silent-drop bug
  await new Promise((res) => window.setTimeout(res, 25));

  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = zhVoice;
    utterance.lang = zhVoice.lang || "zh-CN";
    utterance.rate = options.rate ?? 0.88;
    activeUtterance = utterance;

    let settled = false;
    const settle = (result: SpeakResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    utterance.onstart = () => {
      options.onStart?.();
      settle({ ok: true, source: "web-speech" });
    };
    utterance.onend = () => {
      if (activeUtterance === utterance) activeUtterance = null;
      options.onEnd?.();
      settle({ ok: true, source: "web-speech" });
    };
    utterance.onerror = () => {
      if (activeUtterance === utterance) activeUtterance = null;
      options.onEnd?.();
      settle({
        ok: false,
        reason: "playback_error",
        message: "La synthèse vocale du navigateur a échoué.",
      });
    };

    window.speechSynthesis.resume();
    window.speechSynthesis.speak(utterance);

    // Fallback settle in case onstart doesn't fire promptly
    window.setTimeout(() => {
      if (!settled && window.speechSynthesis.speaking) {
        options.onStart?.();
        settle({ ok: true, source: "web-speech" });
      }
    }, 400);
  });
}
