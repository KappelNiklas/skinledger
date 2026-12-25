/** Dauerhafter Speicher des Programms: Name -> Wert, in der Datenbank des Fensters. */
const TABLE = "saved";

const finished = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const opened = (() => {
  const request = indexedDB.open("skinledger", 1);
  request.onupgradeneeded = () => request.result.createObjectStore(TABLE);
  return finished(request);
})();

const write = (database, job) => new Promise((resolve, reject) => {
  const transaction = database.transaction(TABLE, "readwrite");
  transaction.oncomplete = () => resolve();
  transaction.onabort = () => reject(transaction.error);
  try {
    job(transaction.objectStore(TABLE));
  } catch (error) {
    // Sonst bliebe gespeichert, was vor dem Fehler schon geschrieben war.
    reject(error);
    transaction.abort();
  }
});

/** Gesetzt, solange nur `replace` schreiben darf. */
let locked = null;

async function change(job) {
  const database = await opened;
  while (locked) await locked;
  return write(database, job);
}

export const store = {
  async all() {
    const table = (await opened).transaction(TABLE).objectStore(TABLE);
    const [keys, values] = await Promise.all([finished(table.getAllKeys()), finished(table.getAll())]);
    return Object.fromEntries(keys.map((key, i) => [key, values[i]]));
  },
  set: (values) => change((table) => Object.entries(values).forEach(([key, value]) => table.put(value, key))),
  remove: (...keys) => change((table) => keys.forEach((key) => table.delete(key))),
  clear: () => change((table) => table.clear()),
  /**
   * Ersetzt in einem Zug alles außer dem Eintrag `keep`. Scheitert das, gilt weiter der alte Stand.
   * Klappt es, muss das Fenster neu laden: Alles andere wartet dann für immer, damit etwa ein noch
   * laufender Preisabruf nichts vom alten Stand dazuschreibt.
   */
  async replace(values, keep) {
    const database = await opened;
    while (locked) await locked;
    let release;
    locked = new Promise((resolve) => (release = resolve));
    try {
      await write(database, (table) => {
        table.delete(IDBKeyRange.upperBound(keep, true));
        table.delete(IDBKeyRange.lowerBound(keep, true));
        for (const [key, value] of Object.entries(values)) table.put(value, key);
      });
    } catch (error) {
      locked = null;
      release();
      throw error;
    }
  },
};
