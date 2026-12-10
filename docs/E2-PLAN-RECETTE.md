# E2 — plan de recette (préparation, non implémenté)

Document de **planification** uniquement : E1 n'implémente ni l'authentification applicative ni le commerce réel. Les ADR restent « proposé ».

## Auth SSR (Next.js + Supabase)
- Cookies : `HttpOnly`, `Secure`, `SameSite` ; aucun jeton en stockage accessible au JS.
- Renouvellement de session (refresh) côté serveur, concurrence de deux onglets, expiration.
- Déconnexion : invalidation côté serveur, cookie purgé, accès protégé refusé ensuite.
- Accès serveur : Server Components / route handlers valident l'utilisateur via `getUser`/`getClaims`, jamais sur un cookie non vérifié.
- Négatifs : cookie falsifié, expiré, révoqué ; rôle retiré en cours de session (effet immédiat, droits évalués par requête).

## Parcours de compte
- Confirmation e-mail (lien valide, expiré, rejoué) ; réinitialisation de mot de passe (idem + invalidation des sessions).
- Limitation de débit : connexion, inscription, reset, MFA ; messages non énumérants.
- MFA obligatoire pour rôles internes (aal2) : couvert côté base en E1, à rejouer de bout en bout.

## Attribution ADMIN renforcée
- Double approbation (ou équivalent) pour toute attribution/révocation ADMIN ; refus de l'auto-attribution ; journalisation.
- Audit externe de la sécurité avant production ; tests négatifs par rôle repris sur la pile réelle.

## Qualité avant production
- Charge : scénarios de lecture/écriture, plafonds de requêtes, dimensionnement base.
- Accessibilité : WCAG 2.2 AA, clavier, lecteur d'écran FR/AR, RTL, contrastes.
- Mobile : smoke tests Android en CI (voir `RECETTE-MOBILE.md`), iOS manuel tant que non budgété.
- Sauvegarde/restauration, journaux, procédures de retour arrière.
