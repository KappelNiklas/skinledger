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

async function change(job) {
  const transaction = (await opened).transaction(TABLE, "readwrite");
  const done = new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
  job(transaction.objectStore(TABLE));
  return done;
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
};
