# Recette E1 — fondations techniques (bilan réel)

Code validé : branche `claude/e1-fondations-techniques`, PR #5 (brouillon). Les résultats ci-dessous sont ceux des exécutions **GitHub Actions** sur le SHA indiqué dans la PR (« SHA de preuve ») ; les commits suivants ne modifient que la documentation. Ce qui n'a pas été exécuté est dit comme tel.

## 1. Résultats exécutés
| Domaine | Exécution réelle | Résultat |
|---|---|---|
| Qualité | secrets, tokens, lint, typecheck (14 projets), tests unitaires (domaine, i18n, tokens, logos, UI, **auth-ssr 21**, **auth-native 6**) | vert |
| Base de données | migrations 0001→0005 sur base vierge ; **RBAC/RLS 35, durcissement 12, invariants 14, limiteur de débit 6, robustesse 14**, HTTP PostgREST réel 14 | vert |
| **Pile Supabase réelle** (CLI, GoTrue, PostgREST, PostgreSQL, courrier de test) | `stack.test.ts` 5 : inscription, **MFA TOTP aal1→aal2**, RPC HTTP, révocation. `ssr-stack.test.ts` 9 : **cookies HttpOnly/Secure/SameSite**, session serveur, cookies falsifiés refusés, renouvellement, **déconnexion globale qui invalide un cookie volé**, **réinitialisation par e-mail (PKCE) à usage unique**, session mobile en coffre sécurisé (fragments ≤ 2 Ko), limiteur de débit réel à 40 requêtes concurrentes | vert |
| Navigateur (Playwright/Chromium) | FR/AR + RTL, six états, navigation, logo, 375 px, aucun appel externe, **surface d'authentification** (échec fermé sans configuration, CSRF déconnexion, liens e-mail, redirections ouvertes), **CSP/HSTS**, **axe-core WCAG A/AA** (aucune violation critique/sérieuse sur 16 pages) | vert |
| Builds web / back-office | `next build` des deux apps (routes dynamiques d'authentification + pages statiques) | vert |
| **Android (émulateur API 34, runner GitHub gratuit)**, 2 apps | permissions (INTERNET, VIBRATE seulement), démarrage sans crash, bandeau démonstrateur, logo, navigation FR, passage en arabe, **RTL natif** (1re entrée à droite), **persistance de la langue après relance**, petit écran 540×960 + police 130 % sans débordement, retour FR, aucun crash/ANR | vert (13 contrôles × 2) |
| **iOS (simulateur, runner macOS GitHub gratuit pour dépôt public)**, 2 apps | **compilation native Release**, installation, démarrage, application toujours active après 12 s sur deux tailles d'iPhone (17 Pro, 17 Pro Max), captures | vert |

## 2. Robustesse métier prouvée (base réelle)
- 20 attributions simultanées du même rôle : une seule réussit, un seul audit ; 20 retraits simultanés : un seul.
- Validation et rejet simultanés d'un dossier : un seul gagne, état final = unique audit.
- Échec en milieu de transaction et **processus tué avant commit** : aucune écriture partielle.
- Audit non modifiable ni supprimable par un utilisateur applicatif.
- Isolation : balayage exhaustif vendeurs / acheteurs pro / commerciaux sur toutes les organisations et boutiques ; écritures inter-organisations refusées.
- Anti-escalade : aucun rôle non-ADMIN ne s'attribue ni n'attribue de rôle (insertion directe, mise à jour directe, auto-attribution) ; compte désactivé coupé avec le même jeton.
- Charge raisonnable (base locale isolée, 20 connexions, 2 000 lectures RLS) : 0 erreur, p95 ≈ 90 ms en local, ≈ 150 ms en CI. Ce n'est **pas** un test de capacité de production.

## 3. Défauts trouvés pendant la validation (tous corrigés)
| Défaut | Correction |
|---|---|
| `react-native` 0.89 hors matrice Expo SDK 58 : échecs de compilation Android (`fabricEnabled`) et iOS (`AppDelegate`) | alignement sur 0.88.2 / react 19.3.0 / async-storage 2.2.0 (cause racine, pas de contournement) |
| Limiteur de débit contournable par rotation d'IP (clé = compte + IP) | deux plafonds indépendants : par compte et par IP |
| Route `/auth/confirm` en erreur 500 sans configuration | refus explicite (échec fermé) |
| Origine de déconnexion dépendante de l'hôte interne derrière un proxy | `NEXT_PUBLIC_SITE_URL` |
| Absence de CSP/HSTS/COOP | ajoutés (limite : `'unsafe-inline'`, voir risques) |
| Cache `no-store` appliqué aussi aux pages anonymes | limité aux requêtes portant un cookie de session |
| Smoke iOS pouvait passer sans rien exécuter | garde-fou : un SKIP n'est jamais un succès |
| Tests de concurrence entrelacés sur une même connexion | une connexion par requête concurrente |
| `INSERT … RETURNING` d'un vendeur refusé, compte désactivé encore lisible (trouvés plus tôt par la pile réelle) | politiques corrigées, tests de non-régression |

## 4. Non exécuté / limites (à ne pas lire comme validé)
1. **Appareils physiques** : aucun test sur téléphone réel (performances, clavier, réseau mobile, capteurs).
2. **iOS** : compilation et démarrage prouvés ; **bascule de langue, persistance, RTL natif et navigation non exécutés sur iOS** (pas de pilotage tactile sans outil UI tiers). Tailles testées : iPhone 17 Pro et 17 Pro Max (pas d'iPhone SE disponible sur le runner).
3. **Authentification mobile** : stockage de session sécurisé et PKCE prouvés sur pile réelle, mais **aucun écran de connexion mobile** n'existe encore : parcours utilisateur mobile d'authentification et permissions d'exécution métier non testés.
4. **Authentification web de bout en bout dans un navigateur sur pile réelle** (formulaire → cookies → page protégée) : composants prouvés séparément (SSR sur pile réelle, e2e sans configuration) mais pas encore enchaînés ; aucune page protégée n'existe en E1.
5. **E-mails de production** : modèles `token_hash` configurés dans `supabase/config.toml` mais non appliqués par la CLI locale ; seul le flux PKCE par défaut est prouvé. Confirmation d'e-mail désactivée en local (à activer en production).
6. **Limiteur de débit** : compteur à fenêtre fixe (rafales possibles à la frontière de fenêtre) ; verrouillage temporaire d'un compte par un tiers possible (arbitrage, ADR 0005). `X-Forwarded-For` suppose un proxy de confiance.
7. **CSP** avec `'unsafe-inline'` (scripts/styles) faute de nonce ; à durcir en E2.0.
8. **Audit** : pas inviolable face au propriétaire de la base ; pas d'audit externe ; attribution ADMIN sans double approbation (E2.0).
9. **Charge** : non représentative de la production ; pas de test de capacité ni de bascule. Accessibilité : outillée (axe) mais sans test manuel lecteur d'écran FR/AR.
10. **Logos** : originaux intacts ; dérivés « sans halo » et « fond sombre » = propositions non intégrées, en attente des fichiers haute qualité du propriétaire. Fichiers `design/logos/1` et `logos` conservés.
11. **Identifiants** `dz.mentouji.app` / `.pro` : validés par le propriétaire, cohérents partout, **disponibilité sur les stores non vérifiée** (aucun compte développeur), rien enregistré.
12. **Environnement distant** : aucun projet Supabase/Vercel créé, aucun déploiement ; tout est local ou CI.
13. ADR 0001–0005 restent « proposé ».
14. Hors périmètre volontaire : finance, transport, paiement, CRM, écrans métier.

## 5. Suite
Voir [E2-PROPOSITION.md](E2-PROPOSITION.md) et [E2-PLAN-RECETTE.md](E2-PLAN-RECETTE.md). Protocole mobile : [RECETTE-MOBILE.md](RECETTE-MOBILE.md).

## Addendum — audit Mentouji Business (2026-12-10)
Voir `docs/BUSINESS.md` : couverture du cahier des charges, écarts, corrections (accent d’univers, libellés FR/AR, contrats B2B purs, 9 tests DB Business). Les preuves ci-dessus datent du SHA 86b8fc9 ; la CI du SHA suivant est consignée dans la PR #5.
