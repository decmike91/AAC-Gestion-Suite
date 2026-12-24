# AAC Gestion 1.1.0

Application Electron portable pour Windows : gestion des adhésions de l'Association artistique et culturelle du CEA Saclay. Elle remplace le classeur `HelloAsso_Interface_Excel.xlsm` (macros VBA) et reprend le même principe que SPRE Terrain : programme Electron officiel non modifié, code dans `resources\app.asar`, données à côté du programme, mises à jour signées.

## Ce que fait l'application

- **Import HelloAsso** de la saison (formulaire d'adhésion choisi, ou tous les formulaires entre le 1er juillet et le 30 juin) : commandes, paiements, tarifs, coordonnées saisies dans le formulaire, options (sections).
- **Justificatifs de paiement** téléchargés en PDF dans `AAC_Gestion_donnees\justificatifs\<saison>\` (`date_NOM_Prénom_commande.pdf`), ouverts d'un clic depuis la commande ou la fiche de l'adhérent.
- **Adhérents** : une ligne par personne avec son statut (ouvrant-droit, ayant-droit, extérieur), sa catégorie (moins de 18 ans, conjoint…), l'ouvrant-droit de rattachement, ses coordonnées, le payeur et ses sections. Recherche, filtres, PDF de la liste, suivi par l'association (carte remise, certificat, remarque) conservé d'un import à l'autre.
- **Sections** : inscrits par section et par statut, montants, liste d'émargement en PDF.
- **Export Excel** : onglets `Adhesions` (montant ventilé adhésions / sections / dons), `Personnes` (colonnes choisies), `Sections`, `Synthese`, `Mois` (sommes par mois), `Dons`.
- **Toutes les saisons dans la même base** (sélecteur en haut de l'écran) : plus d'onglets à archiver.
- **Statistiques** (1.1.0) : sommes versées par mois (graphique empilé adhésions / sections / dons et tableau), répartition par section (inscrits par statut ou montants), adhérents par statut, liste des dons ; sur toute la saison ou une période de mois ; PDF.
- **Dons distingués des adhésions** (1.1.0) : un tarif HelloAsso « Donation » (ou « Don… », « Soutien… ») n'est pas un adhérent ; son montant est séparé partout (commandes, statistiques, export). Les commandes remboursées, refusées ou annulées sont exclues des sommes versées.
- **Sélection par mois** (1.1.0) : filtre par mois dans Adhérents et Commandes, période de mois pour les statistiques et l'export Excel.
- **Colonnes au choix** (1.1.0) : Configuration → Colonnes, pour la liste des adhérents (écran et PDF) et l'onglet Personnes de l'export (cocher, ordonner avec ↑ ↓).

Corrections par rapport à l'interface Excel :
- l'erreur **HTTP 401** pendant les imports longs : le jeton HelloAsso est renouvelé avant son expiration et après un refus 401 ;
- les erreurs **HTTP 429 / 5xx** : pause puis nouvel essai ;
- les paramètres « vides » quand l'onglet Parametres était masqué ou protégé : les réglages sont dans l'application ;
- le **client_secret** n'est plus stocké en clair : il est chiffré par Windows (DPAPI) pour l'utilisateur du poste ;
- les accents abîmés (« ValidÃ© ») et les coquilles des options (« Biodividersité ») sont corrigés à l'affichage.

## Installation

1. Téléchargez `AAC_Gestion-<version>-windows-x64.zip` depuis les **Releases** du dépôt https://github.com/decmike91/AAC-Gestion-Suite (tag `aac-vX.Y.Z`).
2. Décompressez-le dans un dossier modifiable, par exemple `C:\Outils\AAC_Gestion`. Aucun droit administrateur n'est nécessaire.
3. Lancez `AAC_Gestion\AAC_Gestion.exe`, puis Configuration → Poste & journal → **Créer un raccourci sur le Bureau**.
4. Le dossier `AAC_Gestion_donnees` est créé à côté du programme : `config.json`, base `aac_gestion.sqlite` (et sa copie `.bak`), justificatifs, journal.

`AAC_Gestion.exe` est le programme Electron officiel v45.6.0, **identique à `SPRE_Terrain.exe`** : si l'antivirus l'a déjà autorisé pour SPRE Terrain, il le reconnaît. Si un antivirus le bloque (Norton « Unproven », SmartScreen), excluez le dossier **avant** d'y décompresser le zip.

## Première utilisation

1. **Importer → Ancien classeur Excel** : choisissez `HelloAsso_Interface_Excel.xlsm`. Les onglets `Adhesions` et `Adhesions 2025-2026` deviennent des saisons (saison proposée d'après le nom de l'onglet ou les dates). Cochez « Reprendre l'organisation et les identifiants » pour récupérer le slug, le client_id et le client_secret de l'onglet Parametres.
2. **Configuration → Saison et justificatifs** : saison `2026-2027` (proposée par défaut d'après la date du jour).
3. **Importer → Lister les formulaires**, puis « Utiliser pour la saison » sur le formulaire d'adhésion 2026-2027.
4. **Importer → Actualiser la saison 2026-2027**.

Les ayants-droit de l'ancien classeur n'ont pas de nom (l'onglet ne contenait que le payeur) : un import HelloAsso de la même saison les remplace par les données complètes.

## Mise à jour

Configuration → **Mise à jour** : recherche sur GitHub (ou dans un dossier réseau contenant les `AAC_Gestion-x.y.z-mise-a-jour.zip`), téléchargement, contrôle (empreinte SHA-256, **signature Ed25519**, application, version, même moteur Electron), puis installation : l'application se ferme, un script remplace `resources\app.asar` (l'ancien est gardé en `app.asar.bak`) et relance le programme. Si la nouvelle version ne confirme pas son démarrage dans les 2 minutes (`demarrage_ok.txt`), l'ancienne est rétablie. « Revenir à la version précédente » restaure `app.asar.bak`.

À la main : quittez l'application, copiez `AAC_Gestion\resources\app.asar` du zip de mise à jour dans le dossier `resources` de l'installation. Le programme et les données ne changent pas.

## Développement

- `npm ci`, `npm start` (application), `npm test` (règles d'adhésion, base, client HelloAsso contre un faux serveur, mises à jour), `npm run lint`, `npm run test:ui` (Electron sous Xvfb : reprise d'un classeur synthétique, import, filtres, fiche, sections, PDF, export Excel, configuration, aide).
- `node test/fake_helloasso.js` démarre le faux serveur HelloAsso ; `AAC_HELLOASSO_BASE=http://127.0.0.1:<port> AAC_DATA_DIR=<dossier> npm start` lance l'application contre lui.
- Structure : `src/main` (processus principal : base sql.js, client HelloAsso, Excel dans un processus isolé, mise à jour), `src/renderer` (interface, page isolée sans accès à Node, API limitée par `preload.js`), `src/shared/adhesions.js` (règles métier, testées), `src/aide` (pages d'aide, F1).

## Publier une nouvelle version

Changer `version` dans `package.json`, pousser sur `main`, puis pousser le tag `aac-vX.Y.Z` (ou Actions → **AAC Gestion — build et release** → Run workflow avec ce tag). Le workflow lance ESLint, les tests, le test d'interface, le test réel du script d'installation sous Windows, compile (electron-builder), **signe `app.asar`** avec le secret `AAC_SIGN_KEY`, remplace l'exécutable par le `electron.exe` officiel vérifié (SHA256SUMS d'Electron), puis publie le zip complet, le zip de mise à jour, les `.sha256` et `AAC_Gestion-x.y.z-app.asar.sig`.

### Clé de signature des mises à jour

- La clé **publique** est dans `src/main/updater.js`. La clé **privée** (PEM Ed25519) n'est jamais versionnée : conservez-la hors du dépôt et copiez-la dans le secret GitHub **`AAC_SIGN_KEY`** (Settings → Secrets and variables → Actions → New repository secret).
- Sans ce secret, la release est publiée sans `.sig` et la mise à jour intégrée la refuse ; signer à la main : `AAC_SIGN_KEY_FILE=cle_privee.pem node tools/sign_asar.js app.asar AAC_Gestion-x.y.z-app.asar.sig`.

### Moteur Electron

Electron est figé (45.6.0, comme SPRE Terrain) car la mise à jour intégrée ne remplace que `app.asar`. Pour en changer : modifier `electron` et `aac.electron` dans `package.json`, tester, et publier la version comme installation complète (la mise à jour intégrée la refuse d'elle-même avec un message).
