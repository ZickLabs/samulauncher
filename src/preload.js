// SamuLauncher - preload: ponte segura renderer -> main
const { contextBridge, ipcRenderer } = require('electron');

const call = (channel, payload) => ipcRenderer.invoke(channel, payload).then(r => {
  if (!r || r.ok !== true) throw new Error(r && r.error || 'erro desconhecido');
  return r.data;
});

contextBridge.exposeInMainWorld('samu', {
  // versÃµes
  listLocalVersions: () => call('versions:list'),
  listRemoteVersions: (includeSnapshots) => call('versions:remote', { includeSnapshots: !!includeSnapshots }),
  removeVersion: (id) => call('versions:remove', { id }),

  // instalaÃ§Ã£o (vanilla)
  installVersion: (id) => call('install:version', { id }),

  // loaders (fabric | forge | neoforge)
  listLoaderVersions: (loader, gameVersion) => call('loaders:list', { loader, gameVersion }),
  installLoader: (loader, gameVersion, loaderVersion) => call('loaders:install', { loader, gameVersion, loaderVersion }),

  // instâncias do jogador
  listInstances: () => call('instances:list'),
  createInstance: (data) => call('instances:create', data),
  removeInstance: (id) => call('instances:remove', { id }),
  launchInstance: (id, opts) => call('instances:launch', { ...(opts || {}), id }),
  openInstanceDir: (id) => call('instances:openDir', { id }),

  // mods / conteúdo (Modrinth + CurseForge)
  searchMods: (input) => call('mods:search', input || {}),
  listModVersions: (input) => call('mods:versions', input || {}),
  installMod: (input) => call('mods:install', input || {}),
  listModJobs: () => call('mods:jobs'),
  cancelModJob: (id) => call('mods:cancel', { id }),
  listInstanceContent: (instanceId) => call('mods:installed', { instanceId }),
  removeInstanceContent: (input) => call('mods:remove', input || {}),
  openInstanceContentDir: (instanceId) => call('mods:openDir', { instanceId }),

  // java
  javaStatus: () => call('java:status'),
  javaEnsure: (major) => call('java:ensure', { major }),

  // contas
  listAccounts: () => call('accounts:list'),
  addOfflineAccount: (name) => call('accounts:addOffline', { name }),
  removeAccount: (id) => call('accounts:remove', { id }),
  setActiveAccount: (id) => call('accounts:setActive', { id }),

  // skins
  listSkins: () => call('skins:list'),
  saveSkin: (name, pngBase64) => call('skins:save', { name, pngBase64 }),
  removeSkin: (name) => call('skins:remove', { name }),
  applySkin: (name, variant) => call('skins:apply', { name, variant }),
  prepareSkinMultiplayer: (opts) => call('skins:prepareMultiplayer', opts || {}),
  skinMultiplayerStatus: () => call('skins:multiplayerStatus'),
  skinCatalogStatus: () => call('skins:catalogStatus'),
  refreshSkinCatalog: () => call('skins:refreshCatalog'),
  publishSkinCatalog: () => call('skins:publishCatalog'),
  skinCatalogData: () => call('skins:catalogData'),
  openSkinsRestorer: () => call('skins:openSkinsRestorer'),
  fetchSkinOf: (uuid) => call('skins:fetchOf', { uuid }),
  readSkinDataUrl: (filePath) => call('skins:readDataUrl', { filePath }),
  readFileAsDataUrl: (filePath) => call('skins:readDataUrl', { filePath }).then(dataUrl => ({ ok: !!dataUrl, dataUrl: dataUrl || '' })).catch(err => ({ ok: false, error: err.message })),

  // jogo
  launchGame: (opts) => call('game:launch', opts),
  stopGame: () => call('game:stop'),
  gameState: () => call('game:state'),

  // config
  getSettings: () => call('settings:get'),
  saveSettings: (s) => call('settings:set', s),
  pickInstallDir: () => call('paths:pickInstallDir'),

  // util
  openRoot: () => call('paths:openRoot'),
  openGameDir: (versionId) => call('paths:openGameDir', { versionId }),
  appInfo: () => call('app:info'),
  copyText: (text) => call('app:copyText', { text }),
  systemInfo: () => call('system:info'),
  displayInfo: () => call('display:info'),

  // atualizações
  updateStatus: () => call('update:status'),
  checkForUpdates: () => call('update:check'),

  // Discord Rich Presence
  discordStatus: () => call('rpc:status'),
  discordConnect: () => call('rpc:connect'),
  discordDisconnect: () => call('rpc:disconnect'),
  setDiscordPreference: (pref) => call('rpc:preference', pref),
  setDiscordTab: (tab) => call('rpc:set-tab', { tab }),
  openDiscord: () => call('rpc:open-discord'),

  // eventos
  onProgress: (cb) => ipcRenderer.on('samu:progress', (_e, p) => cb(p)),
  onLog: (cb) => ipcRenderer.on('samu:log', (_e, line) => cb(line)),
  onGameState: (cb) => ipcRenderer.on('samu:game-state', (_e, st) => cb(st)),
  onModsProgress: (cb) => ipcRenderer.on('samu:mods-progress', (_e, job) => cb(job)),
  onUpdateStatus: (cb) => ipcRenderer.on('samu:update-status', (_e, st) => cb(st)),
  onDiscordStatus: (cb) => ipcRenderer.on('samu:discord-status', (_e, st) => cb(st))
});
