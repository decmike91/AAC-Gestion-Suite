'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const inv = ch => (...a) => ipcRenderer.invoke(ch, ...a);
const EVENTS = ['log', 'progress', 'journal', 'alerte', 'aller', 'aide', 'maj-progress', 'maj-dispo', 'quitter-demande'];
contextBridge.exposeInMainWorld('api', {
  info: inv('info'), meta: inv('meta'), svc: inv('svc'),
  settings: inv('settings:get'), saveSettings: inv('settings:set'), defaults: inv('settings:defaults'),
  connect: inv('auth:connect'), autoConnect: inv('auth:auto'), forget: inv('auth:forget'), disconnect: inv('auth:disconnect'), browserLogin: inv('auth:browser'), demo: inv('auth:demo'),
  pickFiles: inv('dlg:files'), pickFolder: inv('dlg:folder'), pickFolders: inv('dlg:folders'), pickSave: inv('dlg:save'), exportRows: inv('export'),
  openPath: inv('shell:openPath'), showItem: inv('shell:showItem'), openUrl: inv('shell:openUrl'), openSp: inv('open:sp'), diffuse: inv('diffuse'), clipboard: inv('clipboard'),
  pathForFile: f => webUtils.getPathForFile(f), dropPaths: inv('dropPaths'),
  quitter: inv('app:quitter'), pret: inv('app:pret'), createShortcut: inv('app:shortcut'), openDataDir: inv('app:openDataDir'), appLog: inv('app:log'), aideChm: inv('aide:chm'), restartWatches: inv('watches:restart'),
  majEtat: inv('maj:etat'), majCheck: inv('maj:check'), majDossier: inv('maj:dossier'), majTelecharger: inv('maj:telecharger'), majFichier: inv('maj:fichier'), majInstaller: inv('maj:installer'), majRetour: inv('maj:retour'),
  on: (ch, fn) => { if (EVENTS.includes(ch)) ipcRenderer.on(ch, (e, p) => fn(p)); },
});
