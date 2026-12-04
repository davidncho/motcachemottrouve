# Mot Caché, Mot Trouvé

Jeu de mots multijoueur en temps réel, entièrement en français, pour 2 à 8 joueurs sur téléphone ou ordinateur, sans compte. Tout le salon cherche le même mot en même temps. Chacun décide seul s'il demande des lettres, qui l'aident à trouver plus vite mais lui coûtent des points d'autonomie.

## Déroulement

Une partie compte 5 manches de 60 secondes, avec un mot différent à chaque manche.

1. L'organisateur choisit un pseudo, crée un salon et partage le lien.
2. Il choisit un thème et un niveau, ou garde « Tous les thèmes » et « Tous les niveaux ».
3. Avant chaque manche, un décompte commun « 3, 2, 1… » s'affiche.
4. Les 60 secondes démarrent au moment où le plateau apparaît.
   - Tout le monde voit la même **énigme**, le nombre de lettres et la même lettre offerte, révélée à toutes ses positions. L'énigme remplace l'ancien affichage du thème ; le thème choisi par l'organisateur sert seulement à filtrer les mots.
   - Exemple pour BASKETBALL : « Je me joue en dribblant vers un cercle suspendu ; Michael Jordan en fut le roi. »
   - Le champ « Écris le mot ici » est actif dès la première seconde.

**Indices.** Le bouton « Révéler une lettre » affiche son coût réel, par exemple « autonomie 10 → 8,3 ».

- La lettre révélée apparaît à toutes ses positions, mais seulement sur l'écran du joueur qui l'a demandée. Elle compte pour un seul indice.
- L'ordre des indices est le même pour tous : le premier indice de chacun est toujours la même lettre.
- Il reste toujours au moins une lettre distincte à deviner. Pour un mot comme PAPA avec le A offert, le bouton est désactivé.
- Le texte déjà saisi est conservé quand on demande un indice.

**Tentatives.** Chaque joueur a 2 tentatives par manche et valide avec « J'ai trouvé ! » ou la touche Entrée.

- Après une première erreur, le joueur voit « Mot incorrect. Il te reste une tentative. » et doit attendre 3 secondes avant de valider à nouveau.
- Une deuxième erreur termine sa manche avec 0 point.

La manche s'arrête à 60 secondes, ou plus tôt si tout le monde a trouvé le mot ou épuisé ses tentatives.

**Barème.** Une bonne réponse rapporte au maximum 20 points :

- **Mot trouvé :** 5 points.
- **Autonomie :** 10 × (1 − I / D), où I est le nombre d'indices utilisés et D le nombre de lettres distinctes encore cachées après la lettre offerte.
- **Rapidité :** 5 × (60 − t) / 60, où t est le temps de validation mesuré par le serveur.

Le calcul se fait avec le temps précis et le résultat est arrondi une seule fois, après l'addition, à une décimale. Exemple de référence, BASKETBALL avec le A offert (D = 6) :

- David trouve en 12 s avec 1 indice : 5 + 8,3 + 4,0 = 17,3.
- Aïcha trouve en 36 s sans indice : 5 + 10,0 + 2,0 = 17,0.
- Joël ne trouve pas : 0.

Ce calcul est dans `lib/regles.js` et vérifié par `tests/bareme.js`.

**Bilans.** Les réponses, indices et statistiques de chacun restent secrets jusqu'à la fin de la manche.

- **Bilan de manche.** Il révèle le mot, sa définition et rappelle l'énigme. Pour chaque joueur, il indique :
  - le résultat et le temps de validation ;
  - les tentatives et les indices utilisés ;
  - les points d'autonomie et de rapidité ;
  - le score de la manche et le total cumulé.
- **Sur téléphone,** chaque joueur occupe une ligne dépliable.
- **Après les manches 1 à 4,** le bilan reste affiché 12 secondes, avec le décompte « Prochaine manche dans… ». Si tout le monde appuie sur « Prêt », la manche suivante démarre aussitôt.
- **Classement final, après la 5e manche.** Il affiche, pour chaque joueur :
  - le total sur 100 et les scores des 5 manches ;
  - le nombre de mots trouvés et le total des indices ;
  - le temps moyen de ses bonnes réponses.
- **Égalité au meilleur total :** les joueurs sont déclarés ex æquo.
- **« Revanche » :** elle relance 5 manches dans le même salon, scores remis à zéro.

**Accents.** Les accents sont conservés à l'affichage et ignorés à la saisie, comme les majuscules : ECUREUIL est accepté pour ÉCUREUIL. Les indices et le calcul de D suivent les mêmes familles de lettres : un indice E révèle aussi É, È, Ê et Ë.

## Multijoueur

Le serveur Node.js (WebSocket) garde le mot secret, synchronise les manches et envoie à chaque joueur uniquement son propre plateau. Il calcule tous les scores.

- **Ordre de traitement :** les actions sont traitées une par une, dans l'ordre où le serveur les reçoit.
- **Double appui :** un double appui sur l'indice ou sur « J'ai trouvé ! » ne compte qu'une fois.
- **Validation tardive :** une réponse qui arrive après les 60 secondes est refusée.
- **Actualisation :** recharger la page rend au joueur son plateau personnel, ses indices, ses tentatives, le texte déjà écrit et le temps commun restant.
- **Nouvel arrivant :** un joueur qui arrive en cours de partie joue à partir de la manche suivante. Les manches manquées affichent « — ».

## Lancer en local

Il faut Node.js 18 ou plus récent.

```
npm install
npm start
```

Ouvrez ensuite http://localhost:8080.

## Mettre en ligne gratuitement sur Render

1. Créez un dépôt GitHub et envoyez-y le contenu de ce dossier (sans `node_modules`).
2. Sur https://render.com, connectez-vous avec GitHub, cliquez sur **New → Blueprint** et choisissez le dépôt. Le fichier `render.yaml` configure le service (`npm install`, `npm start`, vérification sur `/sante`).
3. Render donne une adresse du type `https://mot-cache-mot-trouve-xxxx.onrender.com`. C'est le lien à partager.

Sur l'offre gratuite, le service s'endort après 15 minutes sans visite ; le premier chargement suivant prend environ 30 secondes. Les salons sont gardés en mémoire : un redéploiement les efface. Un `Dockerfile` est fourni pour Railway, Fly.io ou tout hébergeur compatible Docker. Pages et WebSocket (`/ws`) passent par la même adresse.

## La banque de mots

`banque/mots.json` contient **2 662 mots validés et jouables** (objectif 10 000 : il en reste 7 338 à ajouter). Chaque entrée stocke le mot avec ses accents, sa catégorie, sa difficulté, une définition courte et **une énigme** (2 662 énigmes, une par mot, dans `banque/enigmes/<thème>.txt`). Le script `banque/enigmes.py` vérifie que chaque mot a son énigme et qu'aucune énigme ne contient le mot ni son radical.

| Thème | Mots |
|---|---|
| Animaux | 395 |
| Cuisine | 368 |
| Objets | 332 |
| Vie quotidienne | 308 |
| Sciences | 291 |
| Nature | 284 |
| Métiers | 269 |
| Arts | 153 |
| Sports | 134 |
| Transports | 128 |

Par niveau : 1 136 faciles, 1 221 moyens, 305 difficiles.

Le script de validation écarte :

- les mots refusés par le dictionnaire Hunspell français ;
- les pluriels et les variantes d'un même mot ;
- les doublons après suppression des accents ;
- les mots de moins de 4 ou plus de 14 lettres ;
- les mots qui ne s'écrivent pas en un seul bloc ;
- les mots sans définition.

Tous les mots gardés ont au moins deux lettres distinctes. Dans un salon, un mot ne revient pas tant qu'il reste des mots jamais vus pour les réglages choisis. Le lancement est refusé si ces réglages ne permettent pas 5 mots différents.

### Ajouter des mots

1. Créez un fichier dans `banque/themes/`, nommé d'après le thème avec un numéro, par exemple `sports4.txt`. Thèmes possibles : animaux, cuisine, nature, metiers, objets, sports, arts, sciences, transports, quotidien.
2. Écrivez un mot par ligne, au singulier et avec ses accents, suivi de deux-points et d'une définition courte :
   ```
   badminton:Sport de raquette qui se joue avec un volant
   ```
   Ajoutez aussi son énigme dans `banque/enigmes/<thème>.txt`, au même format :
   ```
   badminton:Je ne rebondis jamais : on me frappe en plein vol, plumes au vent, par-dessus un filet.
   ```
3. Installez une fois les outils de validation : `npm install dictionary-fr` et `pip install spylls wordfreq`.
4. Reconstruisez la banque :
   ```
   python3 banque/construire.py node_modules/dictionary-fr/index.dic
   ```
   Le nombre de mots validés s'affiche ; les rejets et leur raison sont listés dans `banque/rapport.json`.
   Puis ajoutez les énigmes : `python3 banque/enigmes.py`. Le script liste les mots sans énigme et les énigmes qui révèlent le mot ; un mot sans énigme n'est pas proposé en jeu.
5. Redémarrez le serveur, ou poussez sur GitHub pour redéployer.

## Tests

```
node tests/bareme.js                      # barème et exemple BASKETBALL (7 vérifications)
MCMT_TEST=1 PORT=8097 node server.js      # dans un autre terminal
python3 tests/e2e.py http://localhost:8097
```

`tests/e2e.py` fait jouer une partie complète de 5 manches, puis une revanche, avec trois navigateurs indépendants : un ordinateur, un téléphone Pixel 7 émulé et un second ordinateur. Il fait 54 vérifications. Le test lance Playwright avec Chrome installé dans `/usr/bin/google-chrome` ; modifiez ce chemin dans le script si besoin. Les durées sont les vraies (60 s, décompte de 3 s, bilan de 12 s).

`MCMT_TEST=1` active des adresses réservées aux tests, qui imposent les mots, la lettre offerte et l'ordre des indices et simulent le temps écoulé (12 s, 36 s, 59,6 s…). Ne l'activez jamais en production.
