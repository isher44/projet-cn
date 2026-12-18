"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuthActions } from "@convex-dev/auth/react";
import { useQuery } from "convex/react";
import { BookOpen, Headphones, Layers, LogOut } from "lucide-react";
import { ReactNode, useMemo, useState } from "react";
import { api } from "../../convex/_generated/api";

const CJK_CHAR_REGEX = /\p{Script=Han}/gu;

function getLocalDayStartMs(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { signOut } = useAuthActions();
  const terms = useQuery(api.terms.listMine);
  const [dayStartMs] = useState(() => getLocalDayStartMs());
  const srsSummary = useQuery(api.srs.getQueueSummary, { dayStartMs });

  const vocabStats = useMemo(() => {
    if (!terms) return { knownWords: 0, learningWords: 0, uniqueHanzi: 0 };
    let knownWords = 0;
    let learningWords = 0;
    const hanziSet = new Set<string>();

    for (const term of terms) {
      if (term.status === 5) {
        knownWords++;
        const matches = term.word.match(CJK_CHAR_REGEX);
        if (matches) {
          for (const ch of matches) hanziSet.add(ch);
        }
      } else if (term.status >= 1 && term.status <= 4) {
        learningWords++;
      }
    }

    return { knownWords, learningWords, uniqueHanzi: hanziSet.size };
  }, [terms]);

  const dueCount = srsSummary?.dueNowCount ?? 0;

  const navItems = [
    { href: "/", label: "Lecteur", icon: BookOpen, badge: 0 },
    { href: "/srs", label: "SRS", icon: Layers, badge: dueCount },
    { href: "/tones", label: "Tone Trainer", icon: Headphones, badge: 0 },
  ];

  return (
    <div className="min-h-dvh flex flex-col bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border bg-surface/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex items-center gap-4">
            <Link
              href="/"
              className="flex items-center gap-2 font-semibold tracking-tight"
            >
              <span
                className="grid size-8 place-items-center rounded-lg bg-slate-900 text-sm font-bold text-white dark:bg-sky-500/20 dark:text-sky-300"
                aria-hidden="true"
              >
                读
              </span>
              <span className="text-base">HanziFlow</span>
            </Link>

            <nav aria-label="Principal" className="flex items-center gap-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === "/"
                    ? pathname === "/" || pathname.startsWith("/reader")
                    : pathname.startsWith(item.href);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition ${
                      active
                        ? "bg-slate-900 text-white dark:bg-sky-500/20 dark:text-sky-200"
                        : "text-muted hover:bg-surface-muted hover:text-foreground"
                    }`}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                    <span>{item.label}</span>
                    {item.badge > 0 && (
                      <span
                        className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-bold leading-none ${
                          active
                            ? "bg-white/20 text-white dark:bg-sky-400/25 dark:text-sky-100"
                            : "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <div
              className="hidden md:flex items-center gap-2 rounded-lg border border-border bg-surface-muted px-3 py-1.5 text-xs"
              aria-label="Statistiques de vocabulaire"
            >
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {vocabStats.knownWords} mots connus
              </span>
              <span className="text-muted" aria-hidden="true">
                ·
              </span>
              <span className="font-semibold text-sky-700 dark:text-sky-400">
                {vocabStats.uniqueHanzi} Hanzi uniques
              </span>
              <span className="text-muted" aria-hidden="true">
                ·
              </span>
              <span className="text-amber-700 dark:text-amber-400">
                {vocabStats.learningWords} en cours
              </span>
            </div>

            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-medium text-muted transition hover:bg-surface-muted hover:text-foreground"
              aria-label="Se déconnecter"
            >
              <LogOut className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Déconnexion</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col min-w-0">{children}</main>
    </div>
  );
}
