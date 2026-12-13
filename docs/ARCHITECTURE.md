# Architecture et sécurité — proposition à arbitrer
## Architecture cible
Monorepo possible: apps/web, apps/buyer-mobile, apps/seller-mobile, apps/backoffice, packages/domain, packages/api-client, packages/i18n, packages/ui, infra. Monolithe modulaire API + PostgreSQL transactionnel, stockage objet, jobs/outbox; éviter microservices prématurés. TypeScript web/API et React Native/Expo envisagés, alternatives à comparer avec Flutter et hébergement disponible. Aucun fournisseur ni abonnement engagé. Décision ADR avant implémentation.
## Modules
Identity, organizations, catalog, inventory, pricing, checkout, orders, payments, ledger, settlements, shipping, reviews, support, CRM, B2B/RFQ/contracts, notifications, audit. Modules partagent identifiants et contrats versionnés, pas d'écriture hors service propriétaire.
## Modèle logique
User, RoleAssignment(scope), Organization, Membership, SellerProfile, BusinessProfile, VerificationDocument, Region, Store, Category, Product, Variant/SKU, Lot, InventoryMovement, Reservation, PriceTier, Cart, Order, SellerOrder, OrderLineSnapshot, Shipment, Payment, Refund, CommissionRuleVersion, LedgerEntry/Line, Settlement, Ticket, Prospect, Activity, RFQ, QuoteVersion, SupplyContract, Notification, AuditEvent. UUID, FK, timestamps UTC, contraintes d'unicité et intégrité; archivage plutôt que suppression de transactions; conservation conforme. Ne pas exposer les pièces justificatives dans le catalogue.
## RBAC
| Action | BUYER | BUSINESS_BUYER | SELLER | COMMERCIAL | MANAGER | ADMIN |
|---|---|---|---|---|---|---|
| Achat / suivi | propre | organisation | non | non | non | lecture justifiée |
| Devis/RFQ B2B | non | organisation | offres propres | assisté limité | supervisé | gestion |
| Catalogue/stock | lecture | lecture éligible | boutique propre | assistance déléguée | supervision | modération |
| Tickets | propres | organisation | propres | attribués | équipe | global |
| CRM | non | non | non | portefeuille | équipe/territoire | global |
| Validation dossiers | non | non | non | préparation | délégation | oui |
| Commissions / reversements | non | non | relevés propres | non | lecture déléguée | permission finance séparée |
| Attribution rôles | non | non | non | non | non | permission spécifique |
| Logistique (hubs, réception, preuves) | non | non | non | non | lecture | configuration ; opérateur logistique : son organisation |
Default deny; vérification objet+action+scope à chaque endpoint, y compris exports, médias, jobs et webhooks. Les permissions admin sensibles sont séparées (préparation/approbation finance); aucun accès global justifié par le seul besoin de support. Interdire auto-escalade et impersonation silencieuse. Tester accès croisé vendeur, organisation et territoire, retrait de rôle en session.
## API
REST versionnée /v1 avec OpenAPI, pagination, filtres allowlist, validation schéma, erreurs stables, request ID. POST commande/collecte/refund/settlement idempotent; clé liée à acteur et empreinte requête. Auth session/token sécurisé, refresh rotation si applicable; mobile stockage système sécurisé. Aucun secret serveur dans apps. Transaction DB pour stock/commande/ledger; outbox pour notifications et intégrations; retries avec dead-letter.
## Sécurité
MFA employés, rate limit, CSRF si cookies, XSS/CSP, SQL paramétré, contrôle MIME/taille et scan uploads, URLs signées courtes pour fichiers privés, chiffrement transport et sauvegarde, secrets en coffre environnement. Logs minimisés; audit append-only des accès sensibles et mutations avec acteur/périmètre/motif; tests SAST/dépendances/secret scanning. Modèle de menace: IDOR, fraude COD, faux producteurs, abus coupons, double commande, données privées et webhooks forgés.
## Exploitation
Dev/staging/prod séparés; migrations testées sur base vierge et mise à niveau, sauvegarde et rollback documentés. CI lint/typecheck/unit/intégration/E2E/build sur PR; release mobile signée et compatibilité API ancienne version. Observabilité p95, erreurs, files, écarts finance; exercices restauration, incident et révocation. Pas de déploiement production sans contrôle d'accès et validation propriétaire.

## Domaine logistique commun
Ajouter LogisticsProvider, Hub, CoverageRuleVersion, LogisticsQuote, FulfillmentPlan, Pickup, InboundParcel, ReceiptLine, ConsolidationBatch, OutboundShipment, DeliverySlot, LogisticsIncident, CostAllocation. Une commande globale référence des sous-commandes boutique; relations colis-lignes-lots et quantités conservées, aucun mélange d'origine. Éligibilité recalculée transactionnellement au checkout, devis expirables, réservation de capacité, idempotence et audit. Feature flags B2C/B2B indépendants; défaut sûr mono-boutique. Les événements des partenaires ne peuvent contourner les transitions métier.
