const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("native", {
  status: () => ipcRenderer.invoke("status"),
  onStatus: (listener) => ipcRenderer.on("status", (event, status) => listener(status)),
  send: (message) => ipcRenderer.send("send", message),
  onMessage: (listener) => ipcRenderer.on("message", (event, message) => listener(message)),
  readKey: () => ipcRenderer.invoke("read-key"),
  writeKey: (key) => ipcRenderer.invoke("write-key", key),
});
