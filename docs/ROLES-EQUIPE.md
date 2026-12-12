# Rôles d'équipe et gouvernance (décisions de Neo, 11/12)

Principe : moindre privilège, contrôle côté serveur (RLS, fonctions SECURITY DEFINER), MFA aal2 pour tous les rôles internes, journal d'audit append-only. Migrations `0032` (gouvernance), `0033` (enum), `0034` (droits). Tests : `config-governance.test.ts`, `staff-roles.test.ts`, `schema-invariants.test.ts`.

| Rôle | Nommé par | Accès | Interdit |
|---|---|---|---|
| ADMIN (superadmin) | bootstrap puis ADMIN | tout, dont les réglages et la nomination des managers, comptables, juristes | — |
| MANAGER (global) | ADMIN | tous les réglages (publication directe après aperçu), facturation, paiements ; nomme commercial, support, modérateur | créer un manager, un comptable, un juriste |
| COMMERCIAL | MANAGER ou ADMIN | dossiers affectés de son territoire | réglages, finances |
| COMPTABLE | ADMIN seul | lecture factures, contrats vendeurs, preuves de paiement, mentions éditeur ; `accounting_journal`, `accounting_export` (audité) ; enregistre le paiement d'une facture (`invoice_mark_paid`) | réglages, commandes, catalogue |
| JURISTE | ADMIN seul | lecture contrats vendeurs, retours et litiges, métadonnées des documents d'inscription ; `return_arbitrate` (motif obligatoire) ; `legal_document_publish` (versions immuables des CGU et contrats types) | finances, réglages |
| SUPPORT | MANAGER ou ADMIN | `support_order(commande, motif)` : commande et coordonnées, un accès motivé et journalisé à la fois | liste des commandes, finances, réglages |
| MODERATEUR | MANAGER ou ADMIN | voit les produits soumis ; valide, refuse (motif) ou masque (archive) un produit | boutiques, finances, commandes |

Limites actuelles : pas encore de table de tickets ni d'avis (support et modération d'avis à venir) ; contrats B2B (devis) et contenu des documents d'inscription non exposés au juriste (métadonnées seulement) ; écrans de back-office pour ces rôles à construire ; le texte des CGU reste à rédiger et à faire valider (seule l'empreinte est enregistrée).

Écran : `/comptabilite` du back-office (lecture seule, MFA).
