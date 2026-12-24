'use strict';
/* Contenu de l'aide GestSP : pages de l'aide intégrée (onglet Aide) et du fichier GestSP.chm (touche F1).
   PAGES = [fichier, titre, mots-clés de l'index, corps HTML] ; les captures viennent de src/aide/images
   (régénérées par le test d'interface : AIDE_IMAGES=1 npm run test:ui). */
const VERSION = require('../../package.json').version;

const PAGES = [
['index.html', 'Bienvenue dans GestSP', ['accueil', 'présentation', 'GestSP'], `
<p class="lead">GestSP gère depuis Windows les documents du SharePoint <b>CEA Collab</b> (aaccea.cea.fr) : classer, indexer,
rechercher, archiver depuis le PC, diffuser, valider et contrôler les accès.</p>
<p>Tout ce que GestSP modifie (dossiers, indicateurs, versions, droits) l'est directement sur le site SharePoint : les autres
personnes le voient aussi dans leur navigateur. GestSP ne garde pas de copie des documents.</p>
<h2>Les vues</h2>
<table>
<tr><th>Vue</th><th>À quoi elle sert</th></tr>
<tr><td><a href="explorateur.html">Explorateur</a></td><td>Parcourir le site avec aperçu ; déposer, organiser, supprimer, télécharger ; <a href="indicateurs.html">indicateurs</a>, <a href="versions.html">versions</a>, <a href="diffusion.html">diffusion</a>, <a href="droits.html">droits</a></td></tr>
<tr><td><a href="recherche.html">Recherche</a></td><td>Retrouver un document par mots clés, indicateurs ou contenu, selon vos droits</td></tr>
<tr><td><a href="archivage.html">Archivage</a></td><td>Envoyer un dossier du PC, rangé automatiquement ; <a href="structure.html">structure de dossiers</a> ; <a href="rearchiver.html">effacer et réarchiver</a></td></tr>
<tr><td><a href="suivi.html">Table de suivi</a></td><td>Tous les documents d'une bibliothèque, avec leurs indicateurs ; export Excel</td></tr>
<tr><td><a href="validation.html">Validation</a></td><td>Documents à relire, valider ou refuser</td></tr>
<tr><td><a href="droits.html">Droits</a></td><td>Qui a accès à quoi, groupes, autorisations propres</td></tr>
<tr><td><a href="tableau_de_bord.html">Tableau de bord</a></td><td>Synthèse d'une bibliothèque</td></tr>
<tr><td><a href="journal.html">Journal</a></td><td>Historique des opérations</td></tr>
<tr><td><a href="parametres.html">Paramètres</a></td><td>Connexion, indicateurs, profils, archivage, conservation, alertes, <a href="mise_a_jour.html">mise à jour</a></td></tr>
</table>
<p class="note">Appuyez sur <kbd>F1</kbd> dans n'importe quelle vue pour ouvrir la page d'aide qui la concerne.</p>
<h2>Pour commencer</h2>
<ol><li><a href="demarrage.html">Installer et se connecter</a></li><li><a href="profils.html">Comprendre les profils</a></li>
<li><a href="explorateur.html">Parcourir le site</a></li><li><a href="nouveautes.html">Nouveautés de la version 3</a></li></ol>`],

['nouveautes.html', 'Nouveautés de la version 3', ['nouveautés', 'version 3', 'Electron', 'évolution', 'glisser-déposer'], `
<h2>Version 3.2 : tout le CEA Collab dans l'arborescence</h2>
<ul><li>L'arborescence montre les <b>sous-sites</b> (et leurs sous-sites) avec leurs bibliothèques et dossiers, ainsi que les <b>autres sites accessibles</b> à votre compte.</li>
<li>Toutes les bibliothèques de documents sont reconnues (pas seulement le modèle standard) ; une adresse de page ou de bibliothèque collée comme adresse du site est corrigée automatiquement.</li>
<li><b>Diagnostic</b> de connexion et de navigation (<i>Paramètres › Connexion</i>), avec rapport à copier.</li></ul>
<h2>Version 3.1 : gestion plus rapide dans l'explorateur</h2>
<ul><li><b>Glisser-déposer</b> pour déplacer (ou copier avec <kbd>Ctrl</kbd>) sur un dossier de la liste, de l'arborescence ou du fil d'Ariane, avec <b>Annuler</b> ; dépôt de <b>dossiers entiers</b> depuis Windows.</li>
<li><b>Sélection multiple</b> par cases à cocher, nombre et taille sélectionnés ; suppression, déplacement, copie, téléchargement de toute la sélection.</li>
<li><b>Couper / copier / coller</b> entre dossiers et bibliothèques, <b>renommage en série</b>, propriétés, copier le chemin, extraire / archiver en un clic, navigation Précédent / Suivant / Parent.</li>
<li><b>Menus du clic droit</b> complets (éléments, vide de la liste, arborescence, validation, journal, personnes) et <a href="explorateur.html">raccourcis clavier</a>.</li></ul>
<h2>Version 3.0</h2>
<p>GestSP 3 est l'évolution de GestSP 2 (Python / Qt) vers le moteur <b>Electron</b>, sur le même principe que <b>SPRE Terrain</b> et <b>CNC Studio</b>.</p>
<h2>Installation et mises à jour</h2>
<ul>
<li><code>GestSP.exe</code> est le programme Electron <b>officiel, non modifié</b> : le même fichier à chaque version (et le même que SPRE Terrain et CNC Studio). Une fois autorisé par l'antivirus, il le reste.</li>
<li>Tout GestSP est dans <code>resources\\app.asar</code>, seul fichier remplacé par les <a href="mise_a_jour.html">mises à jour</a> faites depuis l'application (signature Ed25519 vérifiée, retour automatique à l'ancienne version si la nouvelle ne démarre pas).</li>
<li>Plus besoin de Python ni de compilation sur le poste : on décompresse le zip et on lance <code>GestSP.exe</code>.</li>
</ul>
<h2>Réseau et connexion</h2>
<ul>
<li>GestSP utilise la pile réseau de Windows (comme le navigateur) : <b>proxy et certificats de l'entreprise</b> sont pris en compte sans réglage.</li>
<li>Nouvelle méthode : <b>connexion par la page du site</b>, dans une fenêtre GestSP (utile si la connexion directe est refusée ; « Rester connecté » évite de la refaire).</li>
<li>Le mot de passe mémorisé est chiffré par Windows (DPAPI).</li>
</ul>
<h2>Fonctions</h2>
<p>Toutes les fonctions de la version 2 sont reprises : explorateur avec aperçu (PDF, images, texte), glisser-déposer depuis l'Explorateur Windows, indicateurs avec suggestions et apprentissage, dépôt dans plusieurs dossiers, archivage PC → SharePoint avec simulation et rapport, structure d'archivage, effacer et réarchiver (indicateurs et relecteurs conservés), tout télécharger, versions et extraction, diffusion (brouillon Outlook avec liens ou pièces jointes), validation, conservation, alertes, tableau de bord, table de suivi (export Excel), droits (personnes, groupes, autorisations propres), réglages et journal partagés sur le site, mode démonstration.</p>`],

['demarrage.html', 'Installation et connexion', ['installation', 'connexion', 'mot de passe', 'I2I', 'mode démonstration', 'antivirus', 'zip', 'raccourci'], `
<h2>Installation</h2>
<ol>
<li>Télécharger <code>GestSP-x.y.z-windows-x64.zip</code> (releases du dépôt GitHub <b>AAC-Gestion-Suite</b>) dans un dossier, par exemple <code>C:\\Outils\\GestSP</code>. Si l'antivirus est strict, excluez d'abord ce dossier.</li>
<li>Décompresser le zip sur place, puis lancer <code>GestSP\\GestSP.exe</code>.</li>
<li><i>Paramètres › Données › Raccourci sur le Bureau</i> crée le raccourci.</li>
</ol>
<p>Les réglages sont rangés dans <code>GestSP_donnees</code>, à côté du programme (ou dans votre profil Windows si le dossier du programme est protégé).</p>
<h2>Se connecter</h2>
<img src="images/connexion.png" alt="Fenêtre de connexion">
<ol>
<li><b>Adresse du site</b> : <code>https://aaccea.cea.fr</code> ou l'adresse d'un sous-site. Une adresse de page complète est acceptée : GestSP en garde la racine.</li>
<li><b>Identifiant et mot de passe</b> : votre compte <b>I2I Partenaires</b>.</li>
<li><b>Mémoriser le mot de passe</b> : il est chiffré par Windows (DPAPI) et GestSP se connecte seul au démarrage.</li>
</ol>
<p>GestSP essaie le service d'authentification du site, puis le formulaire de la page de connexion (réglage : <i>Paramètres › Connexion › Méthode</i>). Si la session expire, il se reconnecte sans rien demander.</p>
<h2>Connexion par la page du site</h2>
<p>Le bouton <b>Se connecter par la page du site…</b> ouvre la vraie page de connexion du CEA Collab dans une fenêtre GestSP. Dès que vous êtes connecté, la fenêtre se ferme et GestSP utilise la même session. Cochez « Rester connecté » sur la page pour que la connexion soit gardée d'un jour à l'autre.</p>
<h2>Mode démonstration</h2>
<p>Le bouton <b>Mode démonstration</b> ouvre un SharePoint simulé sur le poste, avec des documents, des personnes et des groupes d'exemple. Choisissez le compte (Contrôle total, Utilisateur ou Lecteur) pour voir l'effet des profils. Rien n'est envoyé au vrai site.</p>
<p>Voir aussi : <a href="depannage.html">Dépannage</a>.</p>`],

['profils.html', 'Profils et droits', ['profil', 'Lecteur', 'Utilisateur', 'Contrôle total', 'droits SharePoint', 'autorisations'], `
<p>GestSP déduit votre <b>profil</b> de vos droits SharePoint réels, bibliothèque par bibliothèque :</p>
<table><tr><th>Profil</th><th>Droits SharePoint</th></tr>
<tr><td><b>Contrôle total</b></td><td>peut gérer les autorisations</td></tr>
<tr><td><b>Utilisateur</b></td><td>peut ajouter ou modifier des documents (Collaboration, Modification, Conception)</td></tr>
<tr><td><b>Lecteur</b></td><td>lecture seule</td></tr></table>
<p>Le profil le plus élevé s'affiche en haut à droite ; la barre d'actions de l'explorateur tient compte du profil de la bibliothèque ouverte.</p>
<h2>Fonctions par profil (par défaut)</h2>
<table><tr><th>Fonction</th><th>Lecteur</th><th>Utilisateur</th><th>Contrôle total</th></tr>
<tr><td>Consulter, télécharger, diffuser, alertes</td><td>✓</td><td>✓</td><td>✓</td></tr>
<tr><td>Indicateurs, recherche par mots clés et indicateurs</td><td></td><td>✓</td><td>✓</td></tr>
<tr><td>Dépôt dans plusieurs dossiers, archivage PC → SharePoint, tout télécharger</td><td></td><td>✓</td><td>✓</td></tr>
<tr><td>Supprimer, effacer et réarchiver</td><td></td><td>✓</td><td>✓</td></tr>
<tr><td>Versions, validation, tableau de bord, voir les droits</td><td></td><td>✓</td><td>✓</td></tr>
<tr><td>Modifier les droits, conservation</td><td></td><td></td><td>✓</td></tr></table>
<p>Le tableau est modifiable dans <i>Paramètres › Profils</i> et peut être <a href="journal.html">partagé sur le site</a>. Quel que soit le réglage, SharePoint vérifie lui-même les droits à chaque opération.</p>`],

['explorateur.html', 'Explorateur', ['explorateur', 'dossier', 'aperçu', 'déposer', 'glisser-déposer', 'renommer', 'déplacer', 'copier', 'supprimer', 'télécharger', 'lien', 'favoris'], `
<img src="images/explorateur.png" alt="Explorateur">
<p>À gauche : l'arborescence du CEA Collab — le <b>site</b> 🏢, ses <b>sous-sites</b> 🌐 (et leurs propres sous-sites), leurs <b>bibliothèques</b> 📚 et leurs <b>dossiers</b> 📁. « 🗺 Autres sites accessibles » liste tous les sites et sous-sites auxquels votre compte a accès (même s'ils ne sont pas sous le site de connexion). Clic droit sur un site : l'ouvrir dans le navigateur, copier son adresse ou l'utiliser comme site de connexion.</p>
<img src="images/sous_sites.png" alt="Sites et sous-sites">
<p>Si un dossier n'apparaît pas, votre compte n'y a pas accès (SharePoint ne montre que ce que vous pouvez lire) ; <i>Paramètres › Connexion › Diagnostic</i> liste ce que GestSP voit avec votre compte.</p>
<p>Au centre : le contenu du dossier. Au centre : le contenu du dossier, avec les <a href="indicateurs.html">indicateurs</a>. À droite : l'aperçu (PDF, images, texte) et les propriétés du document sélectionné.</p>
<h2>Actions</h2>
<dl>
<dt>＋ Dossier, ⤒ Déposer</dt><dd>Créer un dossier ; déposer des fichiers du PC. Vous pouvez aussi <b>glisser des fichiers depuis l'Explorateur Windows</b> dans la liste. Avec le profil Utilisateur ou Contrôle total, « Choisir plusieurs dossiers… » dépose les mêmes fichiers dans plusieurs dossiers en une fois, et des indicateurs peuvent être posés au passage.</dd>
<dt>⤓ Télécharger, ⤓ Tout télécharger</dt><dd>Télécharger la sélection, ou tout le dossier ouvert avec ses sous-dossiers ; « Tout télécharger » enregistre aussi les indicateurs dans <code>_gestsp_indicateurs.json</code>, réutilisé par le <a href="rearchiver.html">réarchivage</a>.</dd>
<dt>✎ Renommer, ➜ Déplacer, ⧉ Copier, 📋 Coller</dt><dd>Déplacer ou copier vers un autre dossier, y compris d'une autre bibliothèque ; ou couper / copier puis coller dans le dossier de destination.</dd>
<dt>🗑 Supprimer</dt><dd>Met à la corbeille du site (récupérable par SharePoint).</dd>
<dt>🕘 Versions, 🔐 Droits, ✉ Diffuser</dt><dd>Voir <a href="versions.html">Versions</a>, <a href="droits.html">Droits</a>, <a href="diffusion.html">Diffusion</a>.</dd>
</dl>
<h2>Sélection multiple</h2>
<p>Cochez les cases devant les éléments (la case de l'en-tête sélectionne tout), ou <kbd>Ctrl</kbd>+clic, <kbd>Maj</kbd>+clic, <kbd>Ctrl</kbd>+<kbd>A</kbd>, <kbd>Maj</kbd>+flèches. Le nombre d'éléments et la taille sélectionnés s'affichent sous la barre d'actions. Toutes les actions (supprimer, déplacer, copier, télécharger, indicateurs, diffuser…) s'appliquent à toute la sélection.</p>
<h2>Glisser-déposer</h2>
<ul><li><b>Déplacer</b> : glissez la sélection sur un dossier de la liste, de l'arborescence de gauche ou du fil d'Ariane (en haut). Avec <kbd>Ctrl</kbd> enfoncé : <b>copier</b>. Un message propose <b>Annuler</b> pour remettre les éléments à leur place.</li>
<li><b>Depuis Windows</b> : glissez des fichiers <b>ou des dossiers</b> de l'Explorateur Windows dans la liste (dossier ouvert) ou sur un dossier. Les dossiers sont déposés avec tout leur contenu et leurs sous-dossiers.</li></ul>
<h2>Menus du clic droit</h2>
<img src="images/menu_clic_droit.png" alt="Menu du clic droit">
<ul><li><b>Sur un ou plusieurs éléments</b> : ouvrir (PC, navigateur, Office en ligne), couper, copier, coller dans un dossier, déplacer vers, copier vers, renommer (ou <b>renommer en série</b>), supprimer, indicateurs, diffuser, demander une relecture, versions, extraire / archiver une version, télécharger, copier le lien ou le chemin, propriétés, droits, surveiller, favoris, effacer et réarchiver.</li>
<li><b>Dans le vide de la liste ou sur un dossier de l'arborescence</b> : nouveau dossier, déposer des fichiers ou des dossiers du PC, coller, tout sélectionner, actualiser, ouvrir dans le navigateur, copier le lien, tout télécharger, surveiller, favoris, droits.</li></ul>
<h2>Renommer en série</h2>
<p>Sélectionnez plusieurs éléments puis <kbd>F2</kbd> : modèle de nom avec <code>{nom}</code> (nom actuel), <code>{n}</code> (numéro), <code>{date}</code> (date de modification), et rechercher / remplacer. L'aperçu montre les nouveaux noms ; l'extension est conservée.</p>
<h2>Raccourcis clavier</h2>
<table><tr><th>Touche</th><th>Action</th></tr>
<tr><td><kbd>Entrée</kbd> / double-clic</td><td>ouvrir</td></tr>
<tr><td><kbd>Suppr</kbd></td><td>supprimer la sélection</td></tr>
<tr><td><kbd>F2</kbd></td><td>renommer (en série si plusieurs)</td></tr>
<tr><td><kbd>Ctrl</kbd>+<kbd>X</kbd> / <kbd>C</kbd> / <kbd>V</kbd></td><td>couper / copier / coller</td></tr>
<tr><td><kbd>Ctrl</kbd>+<kbd>A</kbd>, <kbd>Échap</kbd></td><td>tout sélectionner, désélectionner</td></tr>
<tr><td><kbd>Ctrl</kbd>+<kbd>F</kbd></td><td>filtrer le dossier</td></tr>
<tr><td><kbd>Alt</kbd>+<kbd>←</kbd> / <kbd>→</kbd>, <kbd>Retour arrière</kbd></td><td>précédent / suivant, dossier parent</td></tr>
<tr><td><kbd>F5</kbd></td><td>actualiser</td></tr></table>
<p>Un 🔒 signale des autorisations propres, un ✎ un document extrait.</p>`],

['indicateurs.html', 'Indicateurs', ['indicateurs', 'métadonnées', 'étiquettes', 'GestDoc', 'suggestions', 'apprentissage', 'colonnes', 'Statut'], `
<p>Les indicateurs sont des colonnes SharePoint ajoutées aux bibliothèques ; ils servent à classer et à <a href="recherche.html">rechercher</a>.</p>
<ul><li><b>Indicateurs de métadonnées</b> : Statut, Confidentialité, Type de document, Projet, Mots clés, Date de revue (modifiables dans <i>Paramètres › Indicateurs</i>).</li>
<li><b>Indicateurs de classement</b> (comme GestDoc) : Travail, AAC-CEA, Facture, Devis, RI… dans une colonne « choix multiple », avec une couleur et des mots clés.</li></ul>
<img src="images/indicateurs.png" alt="Fenêtre des indicateurs">
<h2>Attribuer des indicateurs</h2>
<ol><li>Sélectionner un ou plusieurs documents (explorateur, recherche ou table de suivi), puis <b>🏷 Indicateurs</b>.</li>
<li>GestSP propose des <b>suggestions</b> d'après le nom, le dossier et l'extension, et d'après vos choix précédents (apprentissage) : « Appliquer » les ajoute.</li>
<li>Pour plusieurs documents, seuls les champs modifiés sont appliqués ; les indicateurs de classement peuvent être <i>remplacés</i>, <i>ajoutés</i> ou <i>retirés</i>.</li></ol>
<p>Si la bibliothèque n'a pas encore les colonnes, GestSP propose de les créer (droit « Modification » ou « Contrôle total »). Fonction réservée aux profils Utilisateur et Contrôle total.</p>`],

['recherche.html', 'Recherche', ['recherche', 'mots clés', 'filtre', 'plein texte', 'contenu', 'recherches enregistrées', 'favoris'], `
<img src="images/recherche.png" alt="Recherche">
<p>La recherche ne montre que les documents auxquels <b>vous avez accès</b> (SharePoint filtre selon vos droits).</p>
<h2>Syntaxe</h2>
<table><tr><th>Saisie</th><th>Résultat</th></tr>
<tr><td><code>facture 2026</code></td><td>tous les mots (nom, dossier, auteur, valeurs des indicateurs ; accents ignorés)</td></tr>
<tr><td><code>"compte rendu"</code></td><td>expression exacte</td></tr>
<tr><td><code>#facture</code></td><td>documents portant l'indicateur « Facture »</td></tr>
<tr><td><code>-brouillon</code></td><td>exclure un mot</td></tr>
<tr><td><code>.pdf</code></td><td>extension</td></tr></table>
<p>Les listes « Statut : tous », « Indicateurs : tous »… filtrent par valeur ; « (non renseigné) » trouve les documents sans valeur.</p>
<h2>Deux modes</h2>
<ul><li><b>Noms, dossiers et indicateurs</b> : GestSP lit les bibliothèques cochées (gardées en mémoire ; cochez « actualiser » pour relire).</li>
<li><b>Contenu des documents</b> : utilise la recherche de SharePoint, qui cherche aussi dans le texte des fichiers.</li></ul>
<p>« ★ Enregistrer cette recherche » la garde pour plus tard. Les <b>favoris</b> (clic droit sur un dossier de l'explorateur) ouvrent directement un dossier. Les résultats s'exportent dans Excel.</p>`],

['archivage.html', 'Archivage PC → SharePoint', ['archivage', 'envoi', 'classement', 'variables', 'conflits', 'simulation', 'rapport', 'annee', 'arborescence'], `
<img src="images/archivage.png" alt="Archivage">
<ol><li>Choisir le <b>dossier du PC</b> et le <b>dossier SharePoint</b> de destination.</li>
<li>Choisir le <b>classement</b> : modèle de chemin avec des variables.</li>
<li>Choisir quoi faire si un fichier du même nom existe, et après l'envoi.</li>
<li><b>🔎 Analyser (simulation)</b> : rien n'est envoyé ; le tableau montre pour chaque fichier l'action prévue.</li>
<li><b>⤒ Archiver</b> : les dossiers manquants sont créés, les fichiers envoyés (par morceaux au-delà de 50 Mo) et les indicateurs choisis posés. Un rapport CSV est enregistré.</li></ol>
<h2>Variables de classement</h2>
<table><tr><th>Variable</th><th>Valeur</th></tr>
<tr><td><code>{arborescence}</code></td><td>sous-dossiers d'origine</td></tr>
<tr><td><code>{annee}</code>, <code>{annee-1}</code>, <code>{mois}</code>, <code>{mois_nom}</code>, <code>{annee_mois}</code></td><td>date de modification du fichier</td></tr>
<tr><td><code>{type}</code></td><td>PDF, Texte, Tableur… (<i>Paramètres › Archivage</i>)</td></tr>
<tr><td><code>{extension}</code>, <code>{dossier_source}</code>, <code>{projet}</code>, <code>{utilisateur}</code></td><td>extension, nom du dossier du PC, projet saisi, votre nom</td></tr></table>
<p>Exemple : <code>{annee}/{type}</code> range <i>rapport.docx</i> modifié en 2026 dans <code>2026/Texte</code>.</p>
<h2>Si le fichier existe</h2>
<ul><li><b>ignorer les fichiers identiques, renommer les autres</b> (par défaut) : même nom et même taille → ignoré ; sinon envoyé sous « nom (2) ».</li>
<li><b>remplacer</b> : nouvelle version du document.</li><li><b>toujours renommer</b> ou <b>ignorer</b>.</li></ul>
<p>Les fichiers temporaires (<code>~$*</code>, <code>*.tmp</code>, <code>Thumbs.db</code>…) sont exclus. Les chemins trop longs pour SharePoint sont signalés avant l'envoi. Après l'envoi, les fichiers du PC peuvent être déplacés dans « _Archivé vers SharePoint » ou mis à la corbeille Windows.</p>`],

['structure.html', "Structure d'archivage", ['structure', 'modèle de dossiers', 'arborescence type'], `
<p><i>Archivage › Structure d'archivage</i> crée d'un coup une arborescence type (une ligne par dossier, mêmes variables que le classement, par exemple <code>Archives/{annee}/Courriers</code>).</p>
<p>L'aperçu montre les dossiers ; les dossiers existants sont conservés. « Enregistrer comme modèle » garde la liste pour la prochaine fois.</p>`],

['rearchiver.html', 'Effacer et réarchiver', ['réarchiver', 'effacer', 'sauvegarde', 'recommencer'], `
<p>Pour repartir d'un dossier propre (profil Utilisateur ou Contrôle total, avec droit de suppression) :</p>
<ol><li>GestSP télécharge tout le dossier, avec les indicateurs, relecteurs et dates de conservation, dans <code>Documents\\GestSP - Sauvegardes</code> (modifiable dans <i>Paramètres › Archivage</i>) ;</li>
<li>il vérifie que la sauvegarde est <b>complète</b> — sinon il s'arrête sans rien effacer ;</li>
<li>il met le dossier SharePoint à la corbeille du site, le recrée, puis réarchive les fichiers en réappliquant leurs indicateurs.</li></ol>
<p>On peut réarchiver un autre dossier du PC à la place de la sauvegarde. Lancement : <i>Archivage › Effacer et réarchiver</i>, ou clic droit sur un dossier de l'explorateur.</p>`],

['versions.html', 'Versions et extraction', ['versions', 'historique', 'extraire', 'archiver une version', 'restaurer', 'check-out'], `
<p><b>🕘 Versions</b> affiche l'historique d'un document : télécharger une ancienne version, ou la <b>restaurer</b> (elle devient la version actuelle ; l'historique est gardé).</p>
<p><b>Extraire</b> réserve le document : vous seul pouvez le modifier jusqu'à ce que vous <b>archiviez la version</b> (avec un commentaire) ou abandonniez l'extraction. Les documents extraits sont marqués ✎ dans l'explorateur et listés dans la table de suivi et le tableau de bord.</p>`],

['diffusion.html', 'Diffusion', ['diffusion', 'courriel', 'Outlook', 'lien', 'pièce jointe', 'envoyer'], `
<p><b>✉ Diffuser</b> prépare un courriel pour les documents sélectionnés :</p>
<ul><li>avec des <b>liens</b> vers SharePoint (recommandé), ou les documents en <b>pièces jointes</b> ;</li>
<li>le modèle de message accepte <code>{liens}</code>, <code>{documents}</code>, <code>{nb}</code> ;</li>
<li>option : donner le droit de <b>lecture</b> aux destinataires inscrits sur le site (profil Contrôle total) ;</li>
<li>option : passer le statut à « Diffusé ».</li></ul>
<p>Le courriel s'ouvre comme <b>brouillon</b> dans votre messagerie (Outlook) : vérifiez-le puis envoyez-le. « Annuaire du site… » ajoute une personne du site.</p>`],

['validation.html', 'Validation', ['validation', 'relecture', 'relecteur', 'échéance', 'valider', 'refuser', 'circuit'], `
<p>Circuit : <b>Brouillon → En relecture → Validé</b> (ou retour en Brouillon), sur l'indicateur Statut.</p>
<ol><li>Clic droit sur des documents › <b>Demander une relecture</b> : choisir le relecteur et l'échéance.</li>
<li>Le relecteur les trouve dans la vue <b>Validation</b> (compteur rouge dans le menu) et les valide ou les refuse avec un commentaire.</li></ol>
<img src="images/validation.png" alt="Validation">
<p>Un document extrait par le relecteur est archivé en version majeure à la validation (réglable). Les échéances dépassées sont en rouge et comptées dans le tableau de bord.</p>`],

['droits.html', 'Droits et accès', ['droits', 'accès', 'personnes', 'groupes', 'héritage', 'autorisations propres', 'Lecture', 'Contrôle total'], `
<img src="images/droits.png" alt="Droits">
<dl><dt>Personnes et accès</dt><dd>Toutes les personnes inscrites sur le site, leurs groupes et leur niveau ; « Voir ses accès » donne son niveau effectif dans chaque bibliothèque. La liste s'exporte dans Excel.</dd>
<dt>Groupes</dt><dd>Membres de chaque groupe ; ajout et retrait (Contrôle total).</dd>
<dt>Bibliothèques</dt><dd>Droits de chaque bibliothèque.</dd>
<dt>Autorisations propres</dt><dd>Dossiers et documents dont les droits diffèrent de leur bibliothèque.</dd></dl>
<h2>Modifier les droits d'un élément</h2>
<p>Explorateur › <b>🔐 Droits</b> (ou clic droit › Droits) : liste des personnes et groupes ayant accès. Avec le profil Contrôle total : <b>Accorder un accès</b> (niveau Lecture, Collaboration…), retirer un niveau (✕), <b>arrêter l'héritage</b> ou le <b>rétablir</b>. Accorder un accès sur un élément qui hérite arrête d'abord l'héritage en copiant les droits existants.</p>
<p>Voir les droits : profils Utilisateur et Contrôle total, et droit SharePoint d'énumérer les autorisations.</p>`],

['suivi.html', 'Table de suivi', ['suivi', 'table', 'export', 'Excel', 'extraits', 'sans indicateur'], `
<img src="images/suivi.png" alt="Table de suivi">
<p>Tous les documents de la bibliothèque choisie, avec dossier, dates, auteur, version, extraction, indicateurs, relecteur et date de conservation. Tri par clic sur l'en-tête, filtre texte, et sélections rapides : extraits, conservation échue, en relecture, sans indicateur, autorisations propres.</p>
<p><b>⤓ Exporter (Excel)</b> enregistre la vue affichée (classeur .xlsx avec filtres, ou .csv), avec le lien de chaque document.</p>
<p>GestSP lit les bibliothèques par pages : la table fonctionne aussi au-delà du seuil de 5 000 éléments de SharePoint.</p>`],

['conservation.html', 'Conservation', ['conservation', 'durée', 'échu', 'archivage légal', 'Conserver jusqu’au'], `
<p>Les règles (<i>Paramètres › Conservation</i>) donnent une durée en années par type de document ou par indicateur (Facture : 10 ans, Devis : 5 ans…). La date « Conserver jusqu'au » = date de création (ou de modification) + la durée la plus longue qui s'applique ; une règle « 0 » (illimitée) l'emporte.</p>
<p>Table de suivi › <b>Poser les dates de conservation</b> écrit cette date dans la colonne SharePoint des documents qui n'en ont pas (profil Contrôle total). Les documents <b>échus</b> sont signalés dans la table de suivi et le tableau de bord. GestSP ne supprime jamais rien de lui-même.</p>`],

['tableau_de_bord.html', 'Tableau de bord', ['tableau de bord', 'synthèse', 'statistiques'], `
<img src="images/tableau.png" alt="Tableau de bord">
<p>Pour une bibliothèque : nombre et volume des documents, relectures en cours et en retard, documents extraits, conservation échue, documents sans indicateur, autorisations propres ; répartition par statut, type, indicateur ; activité des 12 derniers mois ; contributeurs. Cliquer sur une case ouvre la table de suivi filtrée.</p>`],

['alertes.html', 'Alertes', ['alertes', 'surveiller', 'notification'], `
<p>Clic droit sur un dossier › <b>Surveiller ce dossier</b> : GestSP vérifie régulièrement (toutes les 15 minutes par défaut) et affiche une notification Windows quand d'autres personnes y ajoutent ou modifient des documents. Cliquer sur la notification ouvre le dossier.</p>
<p>Liste et suppression des alertes : <i>Paramètres › Alertes</i>.</p>`],

['journal.html', 'Journal et réglages partagés', ['journal', 'historique', 'réglages partagés', 'GestSP_Configuration', 'GestSP_Journal'], `
<p>Chaque opération (dépôt, archivage, indicateurs, déplacement, suppression, droits, diffusion, validation…) est inscrite dans le <b>journal</b> de ce poste, exportable dans Excel.</p>
<h2>Réglages partagés</h2>
<p><i>Paramètres › Réglages partagés › Activer</i> (Contrôle total) crée sur le site deux listes masquées :</p>
<ul><li><code>GestSP_Configuration</code> : tableau des profils, indicateurs de classement et durées de conservation, communs à tous les postes (modifiables par les profils Contrôle total) ;</li>
<li><code>GestSP_Journal</code> : journal des opérations de tous les utilisateurs (vue Journal › « Journal partagé du site »).</li></ul>`],

['parametres.html', 'Paramètres', ['paramètres', 'réglages', 'connexion', 'données', 'raccourci'], `
<table><tr><th>Onglet</th><th>Contenu</th></tr>
<tr><td>Connexion</td><td>site, page de connexion, méthode, délai réseau, connexion automatique, oublier le mot de passe</td></tr>
<tr><td>Indicateurs</td><td>indicateurs de métadonnées et de classement (couleurs, mots clés de suggestion), apprentissage ; création des colonnes</td></tr>
<tr><td>Profils</td><td>fonctions autorisées par profil</td></tr>
<tr><td>Archivage</td><td>classement par défaut, exclusions, tailles, types de document, dossier des sauvegardes</td></tr>
<tr><td>Diffusion et validation</td><td>modèle de courriel, statuts du circuit, colonnes du relecteur et de l'échéance</td></tr>
<tr><td>Conservation</td><td>durées par type ou indicateur</td></tr>
<tr><td>Alertes</td><td>dossiers surveillés, fréquence</td></tr>
<tr><td>Réglages partagés</td><td>voir <a href="journal.html">Journal et réglages partagés</a></td></tr>
<tr><td>Mise à jour</td><td>voir <a href="mise_a_jour.html">Mise à jour</a></td></tr>
<tr><td>Données</td><td>dossier des données, raccourci sur le Bureau, paramètres par défaut</td></tr></table>`],

['mise_a_jour.html', 'Mise à jour', ['mise à jour', 'app.asar', 'GitHub', 'dossier réseau', 'version précédente', 'signature'], `
<img src="images/mise_a_jour.png" alt="Mise à jour">
<p>Même procédure que SPRE Terrain : <i>Paramètres › Mise à jour</i>.</p>
<ol><li><b>Rechercher une mise à jour</b> : sur GitHub (releases <code>gestsp-vX.Y.Z</code> du dépôt AAC-Gestion-Suite) ou dans un <b>dossier réseau</b> contenant les fichiers <code>GestSP-X.Y.Z-mise-a-jour.zip</code> (pour les postes sans accès Internet). On peut aussi choisir un zip à la main.</li>
<li><b>Télécharger et vérifier</b> : empreinte SHA-256, <b>signature</b> (clé AAC), nom de l'application, version du moteur Electron.</li>
<li><b>Installer et redémarrer</b> : GestSP se ferme ; un petit script remplace <code>resources\\app.asar</code> (l'ancien est gardé en <code>app.asar.bak</code>) puis relance GestSP. <b>Le programme GestSP.exe n'est jamais remplacé.</b> Si la nouvelle version ne démarre pas dans les 2 minutes, l'ancienne est remise automatiquement.</li></ol>
<p><b>Revenir à la version précédente</b> remet <code>app.asar.bak</code>. Si une version utilise un autre moteur Electron, GestSP le signale : il faut alors installer le zip complet.</p>`],

['depannage.html', 'Dépannage', ['dépannage', 'erreur', 'problème', 'certificat', 'proxy', 'antivirus', 'accès refusé', 'FAQ'], `
<dl>
<dt>« Connexion impossible »</dt><dd>Vérifiez l'adresse du site, l'identifiant et le mot de passe dans un navigateur. Essayez « Se connecter par la page du site… », ou changez la méthode dans <i>Paramètres › Connexion</i>.</dd>
<dt>« Serveur injoignable » / « Certificat non reconnu »</dt><dd>GestSP utilise le proxy et les certificats de Windows : si le site s'ouvre dans Edge, il doit s'ouvrir dans GestSP. Sinon, contactez l'assistance informatique.</dd>
<dt>Je ne vois pas mes dossiers</dt><dd>Les documents sont souvent dans un <b>sous-site</b> ou un autre site : dépliez le site 🏢 dans l'arborescence, ou « 🗺 Autres sites accessibles ». Vous pouvez aussi coller l'adresse de votre site (copiée du navigateur, par exemple <code>https://aaccea.cea.fr/sites/…</code>) dans <i>Paramètres › Connexion</i>, puis vous reconnecter. <i>Paramètres › Connexion › Diagnostic</i> montre les bibliothèques, dossiers et sous-sites visibles avec votre compte : « Copier le rapport » pour l'envoyer à l'assistance.</dd>
<dt>« … pas accès à https://aaccea.cea.fr »</dt><dd>Votre compte n'a accès qu'à un site ou sous-site précis : indiquez son adresse comme adresse du site à la connexion.</dd>
<dt>« Accès refusé »</dt><dd>Vos droits SharePoint ne permettent pas l'opération (vue Droits pour les connaître).</dd>
<dt>Une fonction est grisée</dt><dd>Elle n'est pas autorisée pour votre profil dans cette bibliothèque (<a href="profils.html">Profils</a>).</dd>
<dt>L'antivirus bloque GestSP.exe</dt><dd>GestSP.exe est le programme Electron officiel non modifié, identique à SPRE Terrain : faites exclure le dossier de GestSP, ou utilisez celui déjà autorisé pour SPRE Terrain.</dd>
<dt>L'aide .chm affiche « page introuvable »</dt><dd>Clic droit sur le fichier GestSP.chm (dans GestSP_donnees\\aide) › Propriétés › Débloquer ; l'aide intégrée (vue Aide) reste disponible.</dd>
<dt>Journal technique</dt><dd>Vue Journal › « Journal technique » (fichier <code>journal.log</code> du dossier des données).</dd>
</dl>`],
];

const TOC = [
  ['Bienvenue dans GestSP', ['index.html', 'nouveautes.html']],
  ['Prise en main', ['demarrage.html', 'profils.html']],
  ['Documents', ['explorateur.html', 'indicateurs.html', 'recherche.html', 'versions.html', 'diffusion.html']],
  ['Archivage', ['archivage.html', 'structure.html', 'rearchiver.html']],
  ['Suivi et contrôle', ['suivi.html', 'validation.html', 'conservation.html', 'tableau_de_bord.html', 'alertes.html', 'journal.html']],
  ['Droits et accès', ['droits.html']],
  ['Réglages', ['parametres.html', 'mise_a_jour.html', 'depannage.html']],
];
/* page d'aide de chaque vue (touche F1) */
const VUES = { connexion: 'demarrage.html', explorateur: 'explorateur.html', recherche: 'recherche.html', archivage: 'archivage.html', suivi: 'suivi.html', validation: 'validation.html', droits: 'droits.html', tableau: 'tableau_de_bord.html', journal: 'journal.html', parametres: 'parametres.html', aide: 'index.html' };

module.exports = { VERSION, PAGES, TOC, VUES };
