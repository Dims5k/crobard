# Crobard

Un dessine, les autres devinent. Chacun sur son téléphone, avec un code de partie. De 2 à 10 joueurs, plus de 1 300 mots.

Jouer : https://dims5k.github.io/crobard/

## Règles

- Le dessinateur choisit un mot parmi trois (facile, moyen x1,25, difficile x1,5) et le dessine, sans lettres ni chiffres.
- Les autres tapent leurs réponses : de 100 à 20 points selon la vitesse. Le dessinateur gagne la moyenne des autres.
- Des lettres apparaissent à la moitié puis aux trois quarts du temps.
- Réglages : 1 à 3 dessins par joueur, 60, 80 ou 120 secondes.

## Français et néerlandais

Chacun choisit sa langue sur son téléphone. Le dessinateur et les joueurs voient le mot dans leur langue, et une réponse dans l'une ou l'autre langue compte. Les expressions sans équivalent (`-` dans `mots-nl.js`) ne sortent que si personne ne joue en néerlandais.

## Mode salon (télé)

Ouvrir la même adresse sur le navigateur de la télé, puis « Nouvelle partie » : chacun scanne le QR code. La télé montre le dessin, jamais le mot.

## Mettre en ligne

Settings → Pages → Deploy from a branch → `main`, dossier `/ (root)`. La base en ligne est celle d'Intrus (`config.js`), rien à régler ; les salles ont le préfixe `C-`.

## Fichiers

- `mots.js` : les mots, par difficulté. Pour en ajouter : une virgule et le mot, puis sa traduction au même endroit dans `mots-nl.js`.
- `moteur.js` : les règles, les points et la vérification des réponses
- `app.js`, `style.css` : écrans, dessin et jeu en ligne
- `tests/regles.js` : `node tests/regles.js` ; `tests/partie.js` : parties complètes à plusieurs navigateurs (demande Playwright)

QR code : `qrcode.js`, Kazuhiko Arase, licence MIT.
