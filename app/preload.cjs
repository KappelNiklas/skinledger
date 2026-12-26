const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("native", {
  status: () => ipcRenderer.invoke("status"),
  onStatus: (listener) => ipcRenderer.on("status", (event, status) => listener(status)),
  send: (message) => ipcRenderer.send("send", message),
  onMessage: (listener) => ipcRenderer.on("message", (event, message) => listener(message)),
  readKey: () => ipcRenderer.invoke("read-key"),
  extensionFolder: () => ipcRenderer.invoke("extension-folder"),
  showExtension: () => ipcRenderer.send("show-extension"),
  // Verkaufshilfe, siehe steam-price.js.
  steamPrice: (name) => ipcRenderer.invoke("steam-price", name),
  // Preisalarme, siehe background.js.
  offers: (names, fresh) => ipcRenderer.invoke("offers", names, fresh),
  rates: (since) => ipcRenderer.invoke("rates", since),
  itemNames: () => ipcRenderer.invoke("item-names"),
  notify: (note) => ipcRenderer.send("notify", note),
  background: (wanted, checkedAt) => ipcRenderer.send("background", wanted, checkedAt),
  hidden: () => ipcRenderer.invoke("hidden"),
  onHidden: (listener) => ipcRenderer.on("hidden", (event, hidden) => listener(hidden)),
  onMinimized: (listener) => ipcRenderer.on("minimized", (event, minimized) => listener(minimized)),
  onCheck: (listener) => ipcRenderer.on("check", (event, fresh) => listener(fresh)),
  onOpen: (listener) => ipcRenderer.on("open", (event, name) => listener(name)),
  writeKey: (key) => ipcRenderer.invoke("write-key", key),
  // Automatische Sicherung, siehe backup.js. Ordner und Dateinamen bestimmt nie das Fenster.
  backupState: () => ipcRenderer.invoke("backup-state"),
  setBackupDays: (days) => ipcRenderer.invoke("backup-days", days),
  chooseBackupFolder: () => ipcRenderer.invoke("backup-choose"),
  showBackupFolder: () => ipcRenderer.invoke("backup-show"),
  saveBackup: (text) => ipcRenderer.invoke("backup-save", text),
  // Neue Versionen, siehe update.js.
  updateState: () => ipcRenderer.invoke("update-state"),
  onUpdate: (listener) => ipcRenderer.on("update", (event, state) => listener(state)),
  downloadUpdate: () => ipcRenderer.send("update-download"),
  installUpdate: () => ipcRenderer.send("update-install"),
});
