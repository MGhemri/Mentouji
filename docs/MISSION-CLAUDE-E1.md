# Mission Claude — E1 fondations techniques
## Objectif
Construire le socle technique de Mentouji, sans lancer de commerce réel. Lire AGENTS.md, bible, cahier des charges, configuration, logistique, architecture, roadmap et design avant intervention. Auditer le dépôt, l'issue E0 et les décisions encore ouvertes. Proposer ADR et plan de travail; ne pas considérer une hypothèse comme validée.
## Périmètre
1. Monorepo TypeScript modulaire: marketplace web, back-office, application acheteur (Public + Business), application vendeur Pro, packages partagés. Next.js et React Native/Expo comme orientation; justifier versions et alternatives. Ne pas développer tous les écrans à ce stade.
2. PostgreSQL/Supabase: migrations locales reproductibles, schéma IAM/organisations/boutiques, six rôles et permissions serveur à portée explicite, tests RLS et isolation. Aucun secret ni donnée réelle. Auth de test et comptes fictifs seulement.
3. UI: tokens communs, i18n FR/AR RTL, composants de base, logos officiels vérifiés, navigation squelette par rôle et états erreur/vide/chargement. Ne pas redessiner identité.
4. CI: lint, typecheck, tests unitaires/intégration, builds web et vérification mobile; migrations base vierge, tests négatifs RBAC et documentation démarrage.
5. Préparer architecture portable Vercel/Supabase et config dev/staging/prod séparée. Aucun projet distant payant ni déploiement commercial sans accord. Vercel Hobby exclusivement si usage personnel non commercial; vérifier conditions avant usage. Ne pas engager d'encaissement réel.
6. Prévoir interfaces du moteur de configuration versionné et logistique commune, sans implémenter finance/transport réel en E1. Mono-boutique par défaut, multi-boutiques uniquement sur éligibilité serveur.
## Méthode
Branche dédiée, issue liée, PR petites et revues. Travail autonome dans périmètre, aucune fusion automatique ni régression; signaler les décisions bloquantes, poursuivre les tâches indépendantes. Respecter D01–D08 avant toute activation réelle. Dépendances et licences vérifiées; pas de données confidentielles dans dépôt public.
## Recette
Démarrage local documenté, CI verte, builds reproductibles, six rôles testés, accès croisés refusés, retrait de droits effectif, interfaces FR/AR RTL et logos conformes, aucun secret. Rapport avec commandes et résultats réels, risques, limites, ADR et suite E2. Pas de déclaration de production prête.
