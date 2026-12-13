# Mentouji Business — couverture dans l'architecture (audit du 2026-12-10)

Demande du propriétaire : vérifier que Mentouji Business (acheteurs professionnels B2B, identité bleue) n'a pas été oublié à côté de Mentouji (particuliers, vert) et Mentouji Pro (producteurs/artisans/vendeurs, or), et que Mentouji n'est pas réduit à une marketplace B2C avec un espace vendeur.

## 1. Ce que dit le cahier des charges
- `INTERFACES.md` : « Deux applications mobiles, **Business comme expérience du compte professionnel dans l'application acheteur**. Web responsive et back-office partagé. » Parcours Business : validation entreprise > sourcing > devis > comparatif > acceptation de version > commande > facture > réapprovisionnement. Données Business : organisation, prix privés, devis destinataires.
- `CAHIER-DES-CHARGES.md` B2B-01 (P0) dossier professionnel, catalogue autorisé, devis simple, commande, justificatifs ; B2B-02 (P1) prix dégressifs, réapprovisionnement, appels d'offres, comparatif ; B2B-03 (P2) contrats périodiques, groupements, coffrets. Détail : `B2B.md`.
- Identité : `CHARTE-GRAPHIQUE.md` / `INTERFACES.md` « conserver les accents Public vert, Pro or, Business bleu » ; jetons `design/tokens.json` `color.experience.{public #397D24, pro #B87500, business #086B99}` ; logos officiels `design/logos` (dont `logo-business`).

Conséquence d'architecture : **trois univers, deux applications mobiles** (acheteur = Public + Business ; vendeur = Pro), un web et un back-office partagés. Il n'existe donc pas de troisième application Business : c'est une expérience (navigation, accent, parcours) activée par le rôle.

## 2. Matrice de couverture (état réel après E1)
| Exigence | Où dans le dépôt | Statut |
|---|---|---|
| Rôle `BUSINESS_BUYER` distinct de `BUYER` et `SELLER` | `supabase/migrations/…0001_iam_core.sql` (enum, permissions `org.read`, `org.members.manage`) | Fait |
| Organisation de type `BUSINESS`, rôle borné à l'organisation, incompatibilité dans les deux sens (SELLER/BUSINESS) | trigger `iam.validate_role_assignment` | Fait, **testé** (`supabase/tests/business.test.ts`) |
| Isolation entre organisations Business ; invisibilité pour l'acheteur particulier ; retrait de membre immédiat | politiques RLS `organizations`, `memberships` | Fait, testé (rbac, robustness, business) |
| Dossier professionnel et validation (soumis → instruction → validé/rejeté, motif, audit, commercial limité à ses affectations) | `set_organization_status`, `dossier_assignments` | Fait, testé pour une organisation Business (business.test.ts) |
| Expérience Business dans l'app acheteur (bascule Public ⇄ Business, navigation Accueil/Explorer/Devis/Commandes/Compte) | `packages/domain` (`experiencesForRoles`, navigation), `apps/buyer-mobile/App.tsx`, `/espace/BUSINESS_BUYER` (web, back-office) | Squelette, **testé** (unitaires + e2e + smoke natif) |
| Identité bleue | jeton `color.experience.business`, logo officiel ; **application de l'accent dans l'UI : ajoutée dans cet audit** (liseré de l'onglet actif, `data-experience`) | Corrigé (décoratif, voir §4) |
| Libellés des univers FR/AR | clés `experience.*` (avant : identifiants bruts « public/business » affichés) | Corrigé ; libellés AR (« منتوجي برو », « منتوجي بيزنس », « لوحة الإدارة ») à valider par le propriétaire |
| Contrats métier B2B purs : visibilité b2c/b2b/both, paliers de prix non chevauchants, MOQ/conditionnement, devis versionné (seule la version courante, envoyée, non expirée, par le destinataire est acceptable), états d'appel d'offres, parcours CRM | `packages/domain/src/b2b.ts` + tests | **Ajouté** (aucune valeur commerciale en dur) |
| Tables et RPC devis, offres B2B, prix privés, appel d'offres, CRM B2B | — | **Absent** : à construire (E2 pour l'offre/visibilité, E4/E7 pour devis et commande) |
| Permissions B2B (`quote.*`, `rfq.*`, rôle « approbateur » de l'organisation) | — | **Absent** (« à terme » dans B2B.md) ; BUSINESS_BUYER n'a que `org.read`/`org.members.manage` |
| Parcours Business de bout en bout (sourcing, comparatif, devis, commande, facture) | — | Non implémenté (roadmap) |

## 3. Roadmap : incohérence à trancher
`ROADMAP.md` place le « B2B simple (offre pro, devis, commande), CRM minimum » en **E4** dans le texte P0, mais le tableau des lots place « B2B MVP » en **E7**. Un des deux est à corriger ; décision demandée au propriétaire (recommandation : E4 pour le devis simple B2B-01, puisque le texte P0 en fait une sortie de pilote, et E7 pour B2B-02). Non modifiée sans validation.

## 4. Identité graphique : ce qui a été touché
Uniquement l'application, déjà prévue par la charte, de l'accent d'univers : un liseré de 4 px sous l'onglet actif de la navigation (couleur du jeton de l'univers). Ambiance olive/terre cuite/crème, logos et jetons inchangés. L'or (contraste blanc 3,76:1) n'est jamais utilisé comme fond de texte. À valider par le propriétaire ; réversible en retirant le bloc `[data-experience]` de `packages/ui/src/ui.css`.

## 5. Proposition pour la suite (sans démarrer E2)
Piste Business explicite dans `E2-PROPOSITION.md` §1 (E2.1 inclut l'onboarding Business ; E2.2 la visibilité B2C/B2B/les deux ; devis simple en incrément dédié après décision §3).
