# GestSP 3

Gestion documentaire du SharePoint **CEA Collab** (`https://aaccea.cea.fr`, connexion « I2I Partenaires ») depuis Windows :
explorateur avec aperçu, indicateurs (comme GestDoc) avec suggestions, recherche selon les droits d'accès, archivage
PC → SharePoint, droits et accès, diffusion, validation, conservation, table de suivi, tableau de bord, alertes.

La version 3 est l'évolution de GestSP 2 (Python + PySide6) vers le moteur **Electron**, sur le même principe que
**SPRE Terrain** et **CNC Studio** : application portable sans installation, programme `GestSP.exe` = electron.exe officiel
non modifié, mises à jour par `resources\app.asar` seul, signé.

## Nouveautés 3.2

- L'explorateur montre **tout le CEA Collab** : site, **sous-sites** (à tous les niveaux), leurs bibliothèques et dossiers, et « **Autres sites accessibles** » (sites auxquels votre compte a accès, trouvés par la recherche SharePoint).
- Toutes les bibliothèques de documents sont reconnues ; une adresse de page ou de bibliothèque collée comme adresse du site est corrigée ; message clair si le compte n'a pas accès au site indiqué.
- **Diagnostic** (Paramètres › Connexion) : ce que GestSP voit avec votre compte (listes, bibliothèques, dossiers, sous-sites, sites accessibles), rapport à copier.

## Nouveautés 3.1

- **Glisser-déposer** dans l'explorateur : la sélection glissée sur un dossier (liste, arborescence ou fil d'Ariane) est déplacée, ou copiée avec `Ctrl` ; « Annuler » remet tout en place. Depuis Windows, on peut déposer des **dossiers entiers** (arborescence recréée).
- **Sélection multiple** par cases à cocher (nombre et taille affichés) ; suppression, déplacement, copie, téléchargement, indicateurs de toute la sélection.
- **Couper / copier / coller** entre dossiers et bibliothèques, **renommage en série** (`{nom}`, `{n}`, `{date}`, rechercher / remplacer), propriétés, copier le chemin, extraire / archiver en un clic, Précédent / Suivant / Parent.
- **Menus du clic droit** partout (éléments, vide de la liste, arborescence, validation, journal, personnes) et **raccourcis clavier** (`Suppr`, `F2`, `Ctrl+X/C/V`, `Ctrl+A`, `Ctrl+F`, `Alt+←`…).

## Installation (Windows 10 / 11)

1. Créez un dossier, par exemple `C:\Outils\GestSP`, et excluez-le de l'antivirus **avant** d'y télécharger le zip si votre
   antivirus est strict (le même dossier que SPRE Terrain convient : c'est le même programme).
2. Téléchargez `GestSP-<version>-windows-x64.zip` depuis la release « GestSP » du dépôt
   [AAC-Gestion-Suite](https://github.com/decmike91/AAC-Gestion-Suite/releases), décompressez-le sur place.
3. Lancez `GestSP\GestSP.exe`, puis **Paramètres › Données › Raccourci sur le Bureau**.
4. Les données sont dans `GestSP_donnees`, à côté du programme (ou dans le profil Windows si le dossier est protégé) :
   `config.json` (réglages), `secret.bin` (mot de passe chiffré par Windows), `journal_operations.jsonl`, `journal.log`,
   `apprentissage.json`, `rapports\` (rapports d'archivage), `profil\` (session SharePoint).

Les réglages de GestSP 2 ne sont pas repris automatiquement : ressaisissez l'adresse du site et l'identifiant ; les
indicateurs et le tableau des profils partagés sur le site (listes `GestSP_Configuration` et `GestSP_Journal`) sont
retrouvés tels quels.

## Connexion

- **Identifiant / mot de passe** : GestSP essaie le service `/_vti_bin/Authentication.asmx`, puis le formulaire de la page
  `/_layouts/15/i2i/SignInFBA.aspx` ; il obtient le cookie `FedAuth` et se reconnecte seul si la session expire.
- **Se connecter par la page du site…** : la vraie page de connexion s'ouvre dans une fenêtre GestSP ; dès que la connexion
  est faite, GestSP reprend la session (cocher « Rester connecté » pour la garder d'un jour à l'autre).
- **Mode démonstration** : SharePoint simulé sur le poste (aucun réseau), comptes Contrôle total / Utilisateur / Lecteur.

Le réseau passe par Chromium : **proxy et certificats de Windows** sont utilisés comme dans Edge, sans réglage.

## Fonctions

| Vue | Contenu |
|---|---|
| Explorateur | bibliothèques et dossiers, aperçu PDF / images / texte, glisser-déposer (déplacer / copier avec Ctrl entre dossiers, avec Annuler ; fichiers et dossiers depuis Windows), sélection multiple par cases, couper / copier / coller, renommage en série, menus du clic droit et raccourcis clavier, dépôt dans plusieurs dossiers, télécharger / tout télécharger, renommer, déplacer, copier (entre bibliothèques), corbeille, versions et extraction, droits, diffusion, alertes, favoris |
| Recherche | mots clés, `"expression"`, `#indicateur`, `-exclure`, `.pdf`, filtres par indicateur, plusieurs bibliothèques, contenu des documents (recherche SharePoint), recherches enregistrées, export Excel |
| Archivage | dossier du PC → SharePoint avec classement `{annee}/{type}/…`, simulation, conflits, indicateurs, rapport CSV ; structure de dossiers ; effacer et réarchiver (sauvegarde complète vérifiée, indicateurs et relecteurs restaurés) |
| Table de suivi | tous les documents (au-delà du seuil de 5 000), indicateurs, extraction, conservation ; filtres ; export Excel |
| Validation | Brouillon → En relecture → Validé / refus, relecteur et échéance |
| Droits | personnes et niveaux, accès d'une personne par bibliothèque, groupes (membres), droits des bibliothèques, autorisations propres ; héritage, accorder / retirer |
| Tableau de bord | indicateurs clés, statuts, types, activité sur 12 mois, contributeurs |
| Journal | opérations de ce poste ou journal partagé du site |
| Paramètres | connexion, indicateurs, profils, archivage, diffusion et validation, conservation, alertes, réglages partagés, mise à jour, données |

Les profils (Lecteur, Utilisateur, Contrôle total) sont déduits des droits SharePoint réels de chaque bibliothèque ; le
tableau des fonctions par profil est modifiable (et partageable sur le site). Aide : touche **F1** (aide intégrée et
fichier `GestSP.chm`).

## Mise à jour

**Paramètres › Mise à jour** : recherche sur GitHub (releases `gestsp-vX.Y.Z`) ou dans un dossier réseau contenant
`GestSP-X.Y.Z-mise-a-jour.zip` (+ `.sha256` et `GestSP-X.Y.Z-app.asar.sig`), ou zip choisi à la main. Contrôles : empreinte
SHA-256, **signature Ed25519**, nom de l'application, version du moteur Electron. À l'installation, GestSP se ferme, un
script remplace `resources\app.asar` (copie de l'ancien en `app.asar.bak`) puis relance `GestSP.exe` ; si la nouvelle
version ne démarre pas dans les 2 minutes, l'ancienne est remise. **Le programme `GestSP.exe` n'est jamais remplacé.**

### Signature des mises à jour

La clé publique intégrée (`src/main/updater.js`) est celle du dépôt AAC-Gestion-Suite, la même que AAC Gestion. La CI
signe `app.asar` avec le secret **`AAC_SIGN_KEY`** du dépôt (*Settings › Secrets and variables › Actions*). Sans lui, le zip
complet fonctionne mais la mise à jour depuis l'application refuse la version (« mise à jour non signée »). Signer à la
main : `AAC_SIGN_KEY_FILE=cle_privee.pem node tools/sign_asar.js app.asar GestSP-x.y.z-app.asar.sig`.

## Développement

```
cd GestSP
npm ci
npm run demo            # lance GestSP en mode démonstration
npm test                # logique, client REST et opérations sur SharePoint simulé, mises à jour, aide
npm run test:ui         # interface (Electron sous Xvfb, Linux)
npm run lint
npm run aide            # aide intégrée + GestSP.chm (chmcmd : sudo apt-get install fp-utils)
AIDE_IMAGES=1 npm run test:ui && npm run aide   # captures de l'aide
node src/main/mocksp.js 8765                    # SharePoint simulé seul (jdupont / demo)
```

Structure : `src/main` (processus principal : `sp.js` client REST, `service.js` opérations, `core.js` logique, `mocksp.js`
SharePoint simulé, `transport.js` réseau Electron, `updater.js` mises à jour), `src/renderer` (interface), `src/aide`
(contenu de l'aide, pages HTML, `GestSP.chm`), `test`, `tools`. La CI (`.github/workflows/gestsp.yml`) teste sous Linux, puis
construit sous Windows, vérifie que `GestSP.exe` est l'electron.exe officiel, démarre réellement le programme et publie la
release pour un tag `gestsp-vX.Y.Z`.

Limites connues : testé sur le SharePoint simulé (mêmes appels REST que SharePoint 2013 à SE) et sous Linux ; pas encore
sur le CEA Collab réel ni sur un poste Windows réel. Commencez par le mode démonstration, puis par une bibliothèque de test.
