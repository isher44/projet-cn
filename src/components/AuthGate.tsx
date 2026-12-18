"use client";

import { useConvexAuth } from "convex/react";
import {
  useSignInWithUsernamePassword,
  useSignUpWithUsernamePassword,
} from "@convex-dev/auth/methods/username-password/react";
import { FormEvent, ReactNode, useState } from "react";
import { api } from "../../convex/_generated/api";
import { Loader2, LogIn, UserPlus } from "lucide-react";

type AuthMode = "signIn" | "signUp";

function formatAuthError(userError: {
  error: string;
  minimumLength?: number;
  maximumLength?: number;
  retryAfterMs?: number;
}): string {
  switch (userError.error) {
    case "INVALID_CREDENTIALS":
      return "Mot de passe incorrect.";
    case "USER_NOT_FOUND":
      return "Aucun compte trouvé avec cet identifiant.";
    case "USERNAME_TAKEN":
      return "Cet identifiant est déjà utilisé.";
    case "USERNAME_TOO_SHORT":
      return `Identifiant trop court (minimum ${userError.minimumLength ?? 3} caractères).`;
    case "USERNAME_TOO_LONG":
      return `Identifiant trop long (maximum ${userError.maximumLength ?? 32} caractères).`;
    case "USERNAME_HAS_SURROUNDING_WHITESPACE":
      return "L'identifiant ne doit pas commencer ou finir par un espace.";
    case "USERNAME_HAS_INVALID_CHARACTERS":
      return "Utilise uniquement des lettres, chiffres, tirets ou underscores.";
    case "PASSWORD_TOO_SHORT":
      return `Mot de passe trop court (minimum ${userError.minimumLength ?? 10} caractères).`;
    case "PASSWORD_TOO_LONG":
      return `Mot de passe trop long (maximum ${userError.maximumLength ?? 128} caractères).`;
    case "PASSWORD_HAS_SURROUNDING_WHITESPACE":
      return "Le mot de passe ne doit pas commencer ou finir par un espace.";
    case "PASSWORD_TOO_COMMON":
      return "Ce mot de passe est trop courant. Choisis-en un plus robuste.";
    case "RATE_LIMITED": {
      const secs = Math.max(1, Math.ceil((userError.retryAfterMs ?? 5000) / 1000));
      return `Trop de tentatives. Réessaie dans ${secs} s.`;
    }
    default:
      return "Échec de connexion au serveur Convex. Vérifie que `npx convex dev` tourne.";
  }
}

export function AuthGate({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const { signIn, pending: signingIn } = useSignInWithUsernamePassword(api.auth);
  const { signUp, pending: signingUp } = useSignUpWithUsernamePassword(api.auth);

  const [mode, setMode] = useState<AuthMode>("signIn");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (isLoading) {
    return (
      <div className="min-h-dvh grid place-items-center bg-background text-foreground p-6">
        <div className="flex items-center gap-3 text-muted text-sm">
          <Loader2 className="size-5 animate-spin" aria-hidden="true" />
          <span>Chargement de la session…</span>
        </div>
      </div>
    );
  }

  if (isAuthenticated) {
    return <>{children}</>;
  }

  const pending = signingIn || signingUp;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const credentials = { username: username.trim(), password };
    const result =
      mode === "signIn"
        ? await signIn(credentials)
        : await signUp(credentials);

    if (result.status !== "complete") {
      setError(formatAuthError(result.userError));
    }
  }

  return (
    <main className="min-h-dvh grid place-items-center bg-background p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div
            className="grid size-11 place-items-center rounded-xl bg-slate-900 text-xl font-bold text-slate-50 dark:bg-sky-500/20 dark:text-sky-300"
            aria-hidden="true"
          >
            读
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">HanziFlow</h1>
            <p className="text-xs text-muted">
              App personnelle de lecture &amp; compréhension mandarin
            </p>
          </div>
        </div>

        <div
          className="mb-6 grid grid-cols-2 rounded-lg bg-surface-muted p-1 text-sm"
          role="tablist"
          aria-label="Mode d'authentification"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "signIn"}
            onClick={() => {
              setMode("signIn");
              setError(null);
            }}
            className={`min-h-10 rounded-md px-3 font-medium transition ${
              mode === "signIn"
                ? "bg-surface text-foreground shadow-xs"
                : "text-muted hover:text-foreground"
            }`}
          >
            Connexion
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "signUp"}
            onClick={() => {
              setMode("signUp");
              setError(null);
            }}
            className={`min-h-10 rounded-md px-3 font-medium transition ${
              mode === "signUp"
                ? "bg-surface text-foreground shadow-xs"
                : "text-muted hover:text-foreground"
            }`}
          >
            Créer un compte
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="auth-username" className="text-sm font-medium">
              Identifiant
            </label>
            <input
              id="auth-username"
              name="username"
              type="text"
              autoComplete="username"
              required
              minLength={3}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={pending}
              placeholder="ex: romain"
              className="min-h-11 rounded-lg border border-border bg-background px-3.5 text-sm"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="auth-password" className="text-sm font-medium">
              Mot de passe
            </label>
            {mode === "signUp" && (
              <span id="password-hint" className="text-xs text-muted">
                Au moins 10 caractères, évite les mots de passe trop courants.
              </span>
            )}
            <input
              id="auth-password"
              name="password"
              type="password"
              autoComplete={
                mode === "signIn" ? "current-password" : "new-password"
              }
              aria-describedby={mode === "signUp" ? "password-hint" : undefined}
              required
              minLength={10}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={pending}
              className="min-h-11 rounded-lg border border-border bg-background px-3.5 text-sm"
            />
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={pending}
            className="mt-1 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white transition hover:bg-slate-800 disabled:opacity-60 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"
          >
            {pending ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : mode === "signIn" ? (
              <LogIn className="size-4" aria-hidden="true" />
            ) : (
              <UserPlus className="size-4" aria-hidden="true" />
            )}
            <span>
              {pending
                ? "Validation…"
                : mode === "signIn"
                  ? "Se connecter"
                  : "Créer mon compte"}
            </span>
          </button>
        </form>
      </div>
    </main>
  );
}
