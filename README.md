# AAC Gestion Suite

Application de bureau **Electron** (Windows, portable) pour la gestion des adhésions de l'Association artistique et culturelle du CEA Saclay : import HelloAsso, justificatifs de paiement, ouvrants-droit / ayants-droit et leurs coordonnées, sections choisies, exports Excel. Elle remplace l'interface Excel `HelloAsso_Interface_Excel.xlsm` et suit l'architecture de SPRE Terrain.

- Code : `src/main` (processus principal Electron, base SQLite sql.js, client HelloAsso, mise à jour signée), `src/renderer` (interface), `src/shared` (règles d'adhésion).
- Tests : `npm test`, `npm run lint`, test d'interface `npm run test:ui`.
- Compilation et publication : GitHub Actions (`.github/workflows/aac-gestion.yml`), releases `aac-vX.Y.Z`.

Documentation complète (installation, première utilisation, mise à jour, publication) : [LISEZMOI.md](LISEZMOI.md).

## GestSP 3 — gestion documentaire SharePoint (dossier `GestSP/`)

Deuxième application du dépôt, dans le dossier [`GestSP/`](GestSP/LISEZMOI.md) : gestion documentaire du SharePoint
**CEA Collab** (aaccea.cea.fr) — explorateur avec aperçu, indicateurs (comme GestDoc), recherche selon les droits,
archivage PC → SharePoint, droits et accès, diffusion, validation, conservation, table de suivi, tableau de bord.
Évolution Electron de GestSP 2 (Python/Qt), même principe que SPRE Terrain : `GestSP.exe` = electron.exe officiel non
modifié, mises à jour par `resources\app.asar` signé.

- Code et documentation : `GestSP/` ([LISEZMOI](GestSP/LISEZMOI.md)) ; tests `cd GestSP && npm ci && npm test`.
- Compilation et publication : GitHub Actions (`.github/workflows/gestsp.yml`, déclenché par les changements de `GestSP/`),
  releases `gestsp-vX.Y.Z` ; `app.asar` signé avec le secret `AAC_SIGN_KEY` (même clé que AAC Gestion).
