# ADR 0005 — Authentification SSR, sessions et limitation de débit

Statut : **accepté le 2026-12-11** par le propriétaire. Précision demandée : une limite de tentatives **par adresse IP en plus de la limite par compte**, dès le lancement (déjà en place : deux plafonds par action, voir point 6 ; seules les valeurs se règlent par variables d'environnement).

## Contexte
Le web et le back-office sont servis par Next.js (rendu serveur). Les sessions doivent être invisibles du JavaScript client, vérifiées côté serveur, révocables immédiatement, et la protection contre les abus ne doit pas dépendre de la mémoire d'une instance.

## Décision
1. **Cookies de session** gérés par `@supabase/ssr`, réécrits par `@mentouji/auth-ssr` avec `HttpOnly`, `Secure` (production), `SameSite=Lax`, `path=/`.
2. **Identité vérifiée auprès du serveur d'authentification** (`getUser`), jamais lue du seul cookie. Le proxy Next (`proxy.ts`) renouvelle la session à chaque requête ; indisponibilité du service d'auth ⇒ refus, jamais accès.
3. **Droits évalués par requête en base** (cf. ADR 0002), pas dans le jeton : une révocation est immédiate. MFA `aal2` exigée par la garde pour les rôles internes.
4. **Déconnexion** : `POST` seulement, même origine (`NEXT_PUBLIC_SITE_URL`), portée globale (toutes les sessions du compte).
5. **Liens e-mail** (confirmation, réinitialisation) : route `/auth/confirm`, flux PKCE (`code`) ou `token_hash`, type de lien en liste blanche, redirection `next` limitée à un chemin relatif du site.
6. **Limitation de débit** : état en base (`public.rate_limit_hit`, compteur atomique par fenêtre fixe), appelable uniquement par le rôle serveur ; **deux plafonds** par action (par compte, indépendant de l'IP falsifiable, et par IP). Magasin indisponible ⇒ refus. Mémoire de processus tolérée seulement hors production. Valeurs paramétrables par variables d'environnement (aucune règle commerciale).
7. **Mobile** : `@mentouji/auth-native` — session dans le coffre natif (Keychain/Keystore) fragmentée sous la limite de taille, PKCE, clé publique uniquement.

## Alternatives écartées
Cookies lisibles par le client (vol par XSS) ; rôles dans le jeton (révocation retardée) ; limiteur en mémoire seule (contournable en multi-instances) ; clé de service dans le navigateur (jamais).

## Conséquences et limites
- Le plafond par compte permet à un tiers de verrouiller temporairement un compte (déni de service ciblé) : arbitrage assumé, fenêtre courte, à réévaluer (CAPTCHA, alertes) en E2.
- L'identifiant serveur (`SUPABASE_SERVICE_ROLE_KEY`) est requis côté serveur pour le limiteur : variable secrète d'hébergement, jamais `NEXT_PUBLIC`.
- Les modèles d'e-mail de production (liens `token_hash`) se configurent dans l'hébergeur d'authentification ; en local ils n'ont pas été appliqués par la CLI : seul le flux PKCE par défaut est prouvé.
- Aucune IP fiable sans proxy de confiance : `X-Forwarded-For` n'est utilisé qu'en complément.
