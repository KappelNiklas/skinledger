import { backgroundTask } from "./lib/background-task.js";
import { $ } from "./lib/ui.js";

const online = async (extra) => (await backgroundTask("connect")) && chrome.runtime.sendMessage({ to: "reader", ...extra }).catch(() => false);

function show(connected) {
  $("state").className = `status ${connected ? "ok" : "warn"}`;
  $("state").textContent = connected ? "Mit dem Programm verbunden" : "Das Programm läuft nicht";
}

$("open").addEventListener("click", async () => {
  // Läuft es noch nicht, startet Windows es über seine eigene Adresse.
  if (!(await online({ show: true }))) await chrome.tabs.create({ url: "skinledger://open" });
  close();
});

show(await online());
