const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("native", {
  status: () => ipcRenderer.invoke("status"),
  onStatus: (listener) => ipcRenderer.on("status", (event, status) => listener(status)),
  send: (message) => ipcRenderer.send("send", message),
  onMessage: (listener) => ipcRenderer.on("message", (event, message) => listener(message)),
  readKey: () => ipcRenderer.invoke("read-key"),
  extensionFolder: () => ipcRenderer.invoke("extension-folder"),
  showExtension: () => ipcRenderer.send("show-extension"),
  // Preisalarme, siehe background.js.
  offers: (names, fresh) => ipcRenderer.invoke("offers", names, fresh),
  rates: () => ipcRenderer.invoke("rates"),
  notify: (note) => ipcRenderer.send("notify", note),
  background: (wanted, checkedAt) => ipcRenderer.send("background", wanted, checkedAt),
  hidden: () => ipcRenderer.invoke("hidden"),
  onHidden: (listener) => ipcRenderer.on("hidden", (event, hidden) => listener(hidden)),
  onCheck: (listener) => ipcRenderer.on("check", (event, fresh) => listener(fresh)),
  onOpen: (listener) => ipcRenderer.on("open", (event, name) => listener(name)),
  writeKey: (key) => ipcRenderer.invoke("write-key", key),
  // Neue Versionen, siehe update.js.
  updateState: () => ipcRenderer.invoke("update-state"),
  onUpdate: (listener) => ipcRenderer.on("update", (event, state) => listener(state)),
  downloadUpdate: () => ipcRenderer.send("update-download"),
  installUpdate: () => ipcRenderer.send("update-install"),
});
