# ADR — décisions d'architecture

Format : contexte, décision, alternatives, conséquences, statut. Statuts : **proposé** (hypothèse de travail, non validée par le propriétaire), **accepté** (validé explicitement), **remplacé**.
Aucun ADR n'est « accepté » tant que Neo ne l'a pas validé : AGENTS.md interdit d'inventer une validation. Les ADR 0001 à 0005 ont été validés par Neo le 2026-12-11 (précisions dans chaque fiche).

| ADR | Sujet | Statut |
|---|---|---|
| [0001](0001-monorepo-et-stack.md) | Monorepo pnpm, Next.js, Expo, TypeScript | accepté (2026-12-11) |
| [0002](0002-iam-rbac-postgres.md) | IAM, RBAC et isolation par PostgreSQL/RLS | accepté (2026-12-11) |
| [0003](0003-ui-i18n-marque.md) | Tokens, i18n FR/AR RTL, logos officiels | accepté (2026-12-11) |
| [0004](0004-environnements-et-portabilite.md) | Environnements, portabilité Vercel/Supabase/VPS, coûts | accepté (2026-12-11) |
| [0005](0005-auth-ssr-sessions-et-debit.md) | Authentification SSR, sessions, limitation de débit | accepté (2026-12-11) |
