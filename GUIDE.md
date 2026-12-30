# Bobine : guide de mise en route

## 1. L'export Snapchat
- Garde ton abonnement Snapchat jusqu'à ce que tout soit vérifié (étape 6).
- Quand l'e-mail arrive, télécharge **tous** les ZIP sur un ordinateur. Le lien expire.
- Ne les décompresse pas : l'heure exacte de chaque souvenir est inscrite dans le ZIP.
- Garde aussi une copie des ZIP sur Google Drive : ce sont tes originaux.

## 2. Préparer les souvenirs (sur l'ordinateur)
1. Installe Python depuis python.org. Sur Windows, coche « Add python.exe to PATH » au début de l'installation.
2. Mets tous les ZIP dans un même dossier, avec le fichier `outils/preparer_memories.py`.
3. Ouvre un terminal dans ce dossier.
   - Windows : clic droit dans le dossier, puis « Ouvrir dans le Terminal ».
   - Mac : clic droit sur le dossier, puis « Nouveau terminal au dossier ».
4. Installe les deux composants nécessaires (sur Mac, écris `python3` au lieu de `python`) :
   ```bash
   python -m pip install pillow imageio-ffmpeg
   ```
5. Lance la préparation :
   ```bash
   python preparer_memories.py
   ```

Tu obtiens un dossier `MesMemories` et un fichier `rapport.txt`. Si ça s'arrête en route, relance la même commande : ça reprend là où c'était.

## 3. Envoyer sur Google Drive
Sur drive.google.com, fais glisser le dossier `MesMemories` entier dans « Mon Drive ».
Pour un gros dossier, l'appli « Google Drive pour ordinateur » est plus fiable.

Pour un premier essai avant l'export : renomme une copie du dossier `docs/demo` en `MesMemories` et envoie-la. Supprime-la avant d'envoyer la vraie.

## 4. Mettre l'appli en ligne avec GitHub
1. Crée un dépôt nommé `bobine`, en visibilité **Public** (GitHub Pages est gratuit seulement pour les dépôts publics).
2. Une fois le code envoyé : onglet **Settings** > **Pages** > Source « Deploy from a branch » > branche `main`, dossier `/docs` > **Save**.
3. Après une ou deux minutes, l'adresse s'affiche en haut de cette page, par exemple `https://ton-nom.github.io/bobine/`. Note-la.

### Ce qui est public, ce qui ne l'est pas
- Public : le code, les images de test dessinées, l'ID client Google. Cet ID n'est pas un secret et ne donne accès à rien sans ta connexion.
- Privé : tes photos, tes vidéos, `index.json`. Ils restent sur ton Drive et ton téléphone.
- N'envoie jamais sur GitHub : les ZIP Snapchat, le dossier `MesMemories`, `rapport.txt`, le « code secret » Google. Le fichier `.gitignore` bloque déjà les trois premiers.
- Sur Drive, ne partage pas le dossier `MesMemories` : il doit rester en accès « Limité ».
- Pour masquer ton adresse e-mail dans l'historique : photo de profil > **Settings** > **Emails** > coche « Keep my email addresses private ».
- Choisis un nom d'utilisateur GitHub neutre si tu ne veux pas que ton nom apparaisse dans l'adresse de l'appli.

## 5. Autoriser l'appli à lire ton Drive
Google propose un « mode personnel » : seul ton compte peut se connecter, sans écran d'avertissement ni autorisation à refaire tous les 7 jours (ce qui est le cas du mode test).

1. Ouvre https://console.cloud.google.com/auth/overview/personal avec le compte Google qui a les 2 To.
2. Choisis de créer un nouveau projet.
3. Type d'application : **Application Web**.
4. Origines JavaScript autorisées : le début de l'adresse de l'appli, sans rien après, par exemple `https://ton-nom.github.io`. Si ce champ n'apparaît pas, continue : il se trouve ensuite dans « Clients ».
5. Accepte les conditions, puis « Continuer ».
6. Copie l'**ID client** (il finit par `.apps.googleusercontent.com`). Le « code secret » ne sert pas : ne l'envoie à personne.
7. Ouvre https://console.cloud.google.com/apis/library/drive.googleapis.com, vérifie que le bon projet est choisi en haut, et clique sur « Activer ».
8. Colle l'ID client dans `docs/config.js`, entre les guillemets de `clientId`.

## 6. Installer et vérifier
1. Sur le téléphone, ouvre l'adresse dans Chrome, puis menu ⋮ > « Ajouter à l'écran d'accueil » > « Installer ».
2. Touche « Continuer avec Google ».
3. Compare le nombre de souvenirs (menu de l'appli) avec `rapport.txt`, et ouvre quelques photos et vidéos anciennes.
4. Seulement après, résilie l'abonnement Snapchat.

La connexion Google dure environ 1 h. Ensuite, la grille reste visible et un toucher suffit pour se reconnecter.

## Pour modifier l'appli
Le code est dans `src` (TypeScript). `npm install`, puis `npm run construire` vérifie tout et met à jour `docs/appli.js`. `npm run tester` lance les tests.
