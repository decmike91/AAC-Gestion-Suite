'use strict';
/* Pont entre l'interface (page isolée, sans accès à Node) et le processus principal : liste fermée de fonctions */
const { contextBridge, ipcRenderer } = require('electron');
const inv = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('api', {
  status: inv('status:get'), saisons: inv('saisons'), list: inv('db:list'), annoter: inv('annotation:save'),
  getConfig: inv('config:get'), setConfig: inv('config:set'),
  haTest: inv('ha:test'), haFormulaires: inv('ha:formulaires'), haImporter: inv('ha:importer'), haAnnuler: inv('ha:annuler'),
  lireClasseur: inv('excel:lireClasseur'), importerClasseur: inv('excel:importerClasseur'), exporterExcel: inv('excel:exporter'),
  ouvrirFichier: inv('fichier:ouvrir'), dossierJustificatifs: inv('justif:dossier'), ouvrirLien: inv('lien:ouvrir'), openDir: inv('dialog:openDir'),
  savePdf: inv('pdf:save'), exportDb: inv('db:exportCopy'), supprimerSaison: inv('saison:supprimer'),
  quit: inv('app:quit'), pret: inv('app:pret'), createShortcut: inv('app:shortcut'), openDataDir: inv('app:openDataDir'),
  majEtat: inv('maj:etat'), majCheck: inv('maj:check'), majTelecharger: inv('maj:telecharger'), majFichier: inv('maj:fichier'), majInstaller: inv('maj:installer'), majRetour: inv('maj:retour'),
  on: (ch, fn) => { const ok = ['log', 'data-changed', 'import-progress', 'maj-progress', 'maj-dispo']; if (!ok.includes(ch)) return; ipcRenderer.on(ch, (e, p) => fn(p)); }
});
