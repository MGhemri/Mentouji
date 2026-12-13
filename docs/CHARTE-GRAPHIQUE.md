# Charte graphique Mentouji v1.0
## Direction approuvée
Terroir algérien contemporain, authentique, chaleureux, premium accessible. Identité commune aux expériences Public, Pro, Business, web et back-office. Palette olive, terre cuite, or du terroir, crème et sable; photos de produits et paysages réels; typographie éditoriale à empattements, interface sans empattements. Conserver l'esprit des trois mockups approuvés.
## Identité officielle — décision du 10 décembre 2026
Les PNG fournis par le propriétaire dans [design/logos](../design/logos/) remplacent le symbole paysager initial: M stylisé, feuille et champs. Public vert, Pro or, Business bleu. L'ambiance olive/terre cuite/crème des interfaces demeure; les accents de marque ne remplacent pas les couleurs sémantiques. Utiliser les fichiers officiels sans redessin ni déformation : les applications embarquent depuis le 2026-12-11 leurs versions nettoyées (sans voile vert, fond transparent) de `design/proposals/logos-propres/`, validées par le propriétaire ; les originaux de `design/logos/` restent conservés et verrouillés par empreinte. Les anciennes illustrations sont des références de composition UI, pas de logo. Business demeure un espace du client acheteur, pas une troisième app obligatoire. Les couleurs exactes des logos, transparence, marges, résolution et adaptation stores doivent être contrôlées avant intégration; aucun SVG final n'est présumé disponible.

## Palette normalisée proposée
| Token | HEX | Usage |
|---|---|---|
| olive | #3D4C24 | primaire, CTA, navigation active |
| terracotta | #A64B25 | marque secondaire, accents |
| gold | #D99532 | accent décoratif, récoltes |
| cream | #FAF4E8 | fond chaleureux |
| sand | #E6D5BC | surface secondaire |
| charcoal | #252A21 | texte |
Couleurs sémantiques distinctes: succès #35633D, avertissement #815006, erreur #A52D32, information #315D80. Blanc sur olive/terre cuite; or non utilisé comme texte clair sur crème. Vérifier contraste WCAG AA (4,5:1 texte normal, 3:1 grand texte et composants pertinents). Ne jamais coder les états par couleur seule.
## Typographie et grille
Lora titres éditoriaux, Inter interface FR, Noto Sans Arabic AR (propositions à valider et licences à contrôler). Corps 16, légende 12, petits textes 14, sous-titre 18, titre 24, hero 32–40; hauteur ligne 1,5 corps et 1,7 arabe. Unités en dp/sp sur mobile et rem/CSS sur web. Grille 4/8, espacements 4–64, rayons 8/12/16, cible tactile 48. Mobile marge 16, tablette 24, desktop 32; tester 320–1440+ et texte agrandi.
## Composants
Boutons primaire olive, secondaire contour olive, tertiaire texte, destructif rouge avec confirmation; disabled et loading visibles. Champs avec libellé persistant, aide et erreur. Cartes produit: photo 4:3 ou 1:1, origine, nom, prix/unité, stock, favori. Cartes KPI: valeur, période, définition, variation contextualisée. Badges: statut textuel + icône. Stepper commande: états confirmés uniquement, date et incident explicite. Tables: filtres, tri, pagination, colonnes prioritaires mobile, export contrôlé. Dialogues: action claire, annulation, focus. Navigation basse 5 entrées maximum. Icônes linéaires cohérentes; éviter mélange de styles. Skeleton, empty, offline, error, retry et forbidden pour chaque écran.
## Photographie
Lumière naturelle, couleurs fidèles, provenance réelle, paysages algériens identifiés correctement, pas de stock trompeur. Images produits avec fond neutre et détails utiles; pas de texte incrusté essentiel. Consentement et droits des visuels à vérifier; alt text FR/AR.
## Déclinaisons
Public: découverte immersive, grandes photos et narration. Pro: priorité aux tâches, alertes et chiffres, décoration réduite. Business: sourcing et prix professionnels, comparatifs et documents. Back-office: densité contrôlée, tableau de bord et actions traçables, même palette. Mode sombre non obligatoire v1.
## Gouvernance
Source tokens JSON et inventaire écrans dans design/. Les valeurs précises, polices et composants constituent la normalisation proposée de la direction approuvée, à tester sur prototypes. Aucun logo final ni maquette pixel-perfect n'est encore livré. Toute modification majeure doit être validée.
