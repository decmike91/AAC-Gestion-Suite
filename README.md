# AAC Gestion Suite

Application de bureau **Electron** (Windows, portable) pour la gestion des adhésions de l'Association artistique et culturelle du CEA Saclay : import HelloAsso, justificatifs de paiement, ouvrants-droit / ayants-droit et leurs coordonnées, sections choisies, exports Excel. Elle remplace l'interface Excel `HelloAsso_Interface_Excel.xlsm` et suit l'architecture de SPRE Terrain.

- Code : `src/main` (processus principal Electron, base SQLite sql.js, client HelloAsso, mise à jour signée), `src/renderer` (interface), `src/shared` (règles d'adhésion).
- Tests : `npm test`, `npm run lint`, test d'interface `npm run test:ui`.
- Compilation et publication : GitHub Actions (`.github/workflows/aac-gestion.yml`), releases `aac-vX.Y.Z`.

Documentation complète (installation, première utilisation, mise à jour, publication) : [LISEZMOI.md](LISEZMOI.md).
