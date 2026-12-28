# #107 — Un appareil en retard n'écrase plus le cloud

**Statut** : 🧪 À valider · **Points** : 5 · **Catégorie** : ⚙️ Technique · **Taille** : M · ⭐ perte de données

## Objectif
Le 24/12/2026 à 04:31 UTC, thème, favoris, indicateurs, panneaux et collections ont été réécrits en moins de 2 s, et la
collection « Home » est redevenue « MyPortfolios ». Cause probable (logs expirés, mais reproduit en test) : si le cloud met
plus de 2,5 s à répondre, l'app monte sur la vieille copie de l'appareil et la renvoie comme une nouveauté.

## Critères d'acceptation
- [x] Cloud lent ou en erreur à l'ouverture : rien n'est envoyé tant que l'utilisateur n'a pas touché à l'app.
- [x] Modifier une collection depuis une copie en retard ne touche pas aux autres.
- [x] Onglet resté ouvert : les changements faits ailleurs survivent.
- [x] Appareil neuf : la liste par défaut ne s'ajoute pas aux vraies.
- [x] Renommer, supprimer, créer, réordonner fonctionnent toujours.
- [x] `npm run build` passe.
- [x] Migration 0013 appliquée : une collection modifiée laisse son ancienne version dans l'historique.
- [ ] Essai réel sur téléphone et ordinateur.

## Décisions
- **Fusion à trois points** (`frontend/src/lib/fusion.ts`) : on n'envoie que ce que l'app a changé. Couvre une partie du #78.
- **Historique par déclencheur SQL** : 90 jours, hors dessins, non lisible avec la clé publique.

## Notes / risques
- Cloud lent : l'app affiche encore l'ancienne liste jusqu'au rechargement, mais ne l'envoie plus.
- Même collection modifiée des deux côtés : la dernière écriture gagne en entier ; l'autre est dans l'historique.
- Thème, indicateurs et panneaux ne sont pas fusionnés : un réglage changé depuis une copie en retard part en bloc.
- Une modification faite hors ligne puis suivie d'une fermeture de l'app reste perdue si le cloud est plus récent (#78).

## Recette du sprint (2026-12-28)
- 15 tests de fusion (`npm run test:synchro`) et 10 scénarios simulés ; l'ancien code en ratait 6 sur 10.
- App compilée, faux cloud à 4 s : 0 envoi à l'ouverture, « Home » conservée ; renommer ETF depuis la copie en retard ne la touche pas.
- Migration 0013 appliquée le 2026-12-28 : ancienne version gardée à la modification et à la suppression, dessins exclus.
