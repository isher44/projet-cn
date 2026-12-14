# AGENTS.md — Règles persistantes du workspace

## Contexte
Application web/mobile (PWA) personnelle d'apprentissage du chinois mandarin simplifié (1 à 5 utilisateurs, non commerciale, budget 0 € / quasi nul).
- **Spécification complète, schéma Convex et roadmap :** lire `PROJECT_SPEC.md` avant de démarrer un sprint ou toute modification d'architecture.
- **Stack :** Next.js (App Router, TypeScript strict, Tailwind CSS, PWA) + Convex + Vercel.

## Invariants architecturaux (NE JAMAIS VIOLER)
1. **Split Convex / Données statiques :** Ne JAMAIS insérer les dictionnaires (CC-CEDICT, Kaikki, SUBTLEX-CH, Make Me a Hanzi) dans Convex. Convex stocke uniquement les données dynamiques utilisateur (`terms`, `cards`, `reviewLogs`, `documents`, `sentenceAnalyses`, `userSettings`). Les dictionnaires sont servis depuis `public/data/*.json` et mis en cache dans `IndexedDB` côté client.
2. **Modularité stricte :** Respecter la séparation `/src/core` (socle stable : `dict-db`, `nlp-zh`, `scheduler`) et `/src/modules` (modules UI indépendants : `reader`, `srs`, `tone-trainer`, `ai-studio`, `media`, `stats`, `output`).
3. **Abstraction SRS (future-proof RWKV-SRS) :** Les composants UI ne doivent JAMAIS importer `ts-fsrs` directement. Toute planification passe par l'interface `IScheduler` (`src/core/scheduler/types.ts`).
4. **Logs de révision immuables :** `reviewLogs` est strictement *append-only* et doit toujours enregistrer `cardId`, `termId`, `cardMode`, `sourceType`, `rating`, `reviewedAt` (ms) et `durationMs` (plafonné à 60 000 ms si onglet en arrière-plan).
5. **Hygiène pédagogique :** Ne jamais afficher le Pinyin en permanence au-dessus des textes ou au recto des cartes par défaut (`showPinyinMode: "never"` par défaut). Coloration des tons réservée au panneau dictionnaire et au verso des cartes. *Sentence X-Ray* activé uniquement à la demande. Définitions dictionnaire en anglais.
6. **Online-first :** L'app est supposée connectée ; ne pas sur-ingénier de moteur de synchro hors-ligne complexe pour Convex (seuls les dictionnaires statiques sont en IndexedDB).

## Règles de travail
- Privilégier un code simple, lisible et strictement typé (pas de sur-ingénierie multi-tenant).
- Ne pas ajouter de dépendance payante ni changer la stack sans demander confirmation.
- Avant de coder une tâche non triviale, proposer un plan concis et expliquer brièvement les choix d'architecture importants (l'utilisateur souhaite superviser et progresser en ingénierie logicielle).
- Vérifier que le typecheck TypeScript (`tsc --noEmit`) et le build passent après chaque étape importante.
- Répondre à l'utilisateur en français ; écrire le code, les identifiants et les commentaires techniques en anglais.

## Commandes du projet
- `npx convex dev` : lance le backend Convex + génère `convex/_generated/` (déploiement local anonyme par défaut ; `npx convex login` puis `npx convex dev --configure=new` pour lier un compte cloud).
- `npm run dev` : lance le serveur Next.js (`http://localhost:3000`).
- `npm run build:dicts` : télécharge et compile les dictionnaires statiques vers `public/data/*.json`.
- `npm run typecheck` : vérifie TypeScript strict (`tsc --noEmit`).
- `npm run lint` : vérifie ESLint.
- `npm run build` : vérifie le build de production Next.js.

## État actuel & décisions techniques (reprise de contexte)
- **Avancement :** Sprint 1 terminé (`src/core/dict-db.ts`, `src/core/nlp-zh.ts`, `src/modules/reader/`, `src/modules/tone-trainer/`, `scripts/build-dicts.ts`, dictionnaires `public/data/*.json` générés). Prochaine étape : tests manuels Sprint 1, puis Sprint 2 (moteur SRS `ts-fsrs` derrière `IScheduler` + fusion Kaikki).
- **Authentification :** `@convex-dev/auth` v2 (architecture composants dans `convex/convex.config.ts` : `auth`, `authUsername`, `authPassword`) en mode **identifiant + mot de passe** (zéro service email/tiers). Toujours dériver `userId` côté serveur via `getAuthUserId(ctx)` (jamais envoyé par le client).
- **Schéma Convex :** table `users` (propriété de l'app) + les 6 tables de `PROJECT_SPEC.md` avec validateurs stricts `v.union(v.literal(...))`.
- **Next.js 16 / React 19 :** `ConvexReactClient` instancié au scope module (`src/components/ConvexClientProvider.tsx`), `cacheComponents` désactivé dans `next.config.ts`, `convex/_generated/**` ignoré dans `eslint.config.mjs`.
- **Audio Tone Trainer :** servi depuis le CDN jsDelivr sur `hugolpz/audio-cmn` (48 mots HSK + 32 syllabes vérifiés, aucun MP3 commité dans le repo).
- **Fichiers locaux ignorés par Git :** `.env.local` (pointe actuellement vers Convex local `http://127.0.0.1:3210`) et `.cache/` (archives brutes téléchargées par `build:dicts`).
