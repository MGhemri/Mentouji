# Règles de contribution Mentouji
Lire README et docs avant toute mission. La bible fixe la vision; le cahier des charges fixe les exigences; DECISIONS distingue propositions et décisions approuvées. En cas de contradiction, documenter et demander arbitrage au propriétaire, ne pas inventer une validation.
1. Inspecter le dépôt, les issues et l'existant avant modification; identifier dépendances et risques.
2. Travailler par branche/PR liée à une issue; changements ciblés, pas de régression ni refonte hors mission. Ne pas fusionner ni déployer en production sans autorisation appropriée.
3. Maintenir deux apps mobiles, web et back-office sur domaine partagé; aucune duplication des règles financières ou permissions dans les clients.
4. Default deny, contrôle serveur objet/périmètre, tests négatifs pour chaque rôle. Les données privées ne vont jamais dans logs, fixtures, dépôt public ou prompts externes.
5. Argent exact, écritures immuables, idempotence, transactions stock et paiements; ne jamais simuler un encaissement réel.
6. FR/AR RTL, accessibilité, états erreurs et réseau lent dès les parcours P0.
7. Tests unitaires, intégration DB, E2E, migrations vierges et upgrade, CI; rapporter preuves et limitations honnêtement. Pas de déclaration de succès sans test.
8. Aucun secret, abonnement, fournisseur, collecte de fonds, contrat ou déploiement réel engagé sans validation. Respecter propriété et licences des médias/dépendances.
9. Mettre à jour docs/ADR/roadmap et rapport de PR (objectif, changements, tests, risques, rollback, reste à faire).
10. Pas d'écriture NOMADE ni autre mémoire externe sans consentement distinct. Aucun développement applicatif avant issue et cadrage de la phase correspondante.

11. Respecter le panier mono-boutique par défaut et l'éligibilité serveur de toute commande multi-boutiques; ne jamais inventer de partenaire, tarif ni capacité. Lire docs/LOGISTIQUE.md avant toute mission logistique.

12. Utiliser exclusivement les logos officiels de design/logos; ne pas recréer les marques. Lire docs/CHARTE-GRAPHIQUE.md et design/tokens.json. Lancer uniquement les missions approuvées; aucun service payant ou production sans accord.
