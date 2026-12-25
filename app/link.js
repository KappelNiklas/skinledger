import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { PORT } from "../extension/lib/bridge.js";

/** Ergibt sich aus "key" im Manifest und ist deshalb auf jedem Rechner gleich. */
const EXTENSION = "chrome-extension://ddbbpaoeenambibgdnmakfhildmlipln";

/**
 * Wartet auf die Browser-Erweiterung, siehe extension/lib/bridge.js. Erreichbar nur von diesem
 * Rechner. Webseiten bleiben draußen: Ihren Absender (Origin) setzt der Browser, und nur der
 * unserer Erweiterung wird angenommen.
 */
export function startLink({ onStatus, onMessage }) {
  let socket = null;
  let hello = null;
  let blocked = false;
  const status = () => ({ connected: Boolean(hello), ...hello, blocked });

  const server = createServer((request, response) => response.writeHead(204).end());
  const sockets = new WebSocketServer({
    server, maxPayload: 256 * 1024 * 1024,
    // Bei mehreren Browsern gilt der erste.
    verifyClient: ({ origin }) => origin === EXTENSION && !socket,
  });
  sockets.on("connection", (client) => {
    if (socket) return client.close();
    socket = client;
    client.on("message", (data) => {
      let message;
      try {
        message = JSON.parse(data);
      } catch {
        return;
      }
      if (message.hello) {
        hello = { bridge: message.hello };
        onStatus(status());
      } else onMessage(message);
    });
    client.on("error", console.error);
    client.on("close", () => {
      socket = null;
      hello = null;
      onStatus(status());
    });
  });
  // Der Server reicht seine Fehler an `sockets` weiter.
  sockets.on("error", (error) => {
    console.error(error);
    blocked = true;
    onStatus(status());
  });
  server.listen(PORT, "127.0.0.1");
  return { status, send: (message) => socket?.send(JSON.stringify(message)) };
}
