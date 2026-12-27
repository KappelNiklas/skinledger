/**
 * Verbindung zwischen dem Programm und der Browser-Erweiterung. Das Programm wartet auf diesem
 * Rechner an `ADDRESS`, die Erweiterung meldet sich dort. Nachrichten sind JSON:
 *
 *   Erweiterung -> Programm   { hello: BRIDGE }                 gleich nach dem Verbinden
 *                             { show: true }                    Fenster nach vorn holen
 *                             { id, page }                      Einträge einer Webseite, siehe readPage in page-rows.js
 *   Programm -> Erweiterung   { taken: id, problem }            Antwort darauf: null, "open" oder "invalid"
 *                             { id, call, args, events }        Auftrag, siehe CALLS in reader.js
 *   Erweiterung -> Programm   { id, event, args }               Zwischenstand
 *                             { id, result } oder { id, error: { message, known } }
 *
 * `page` kommt nur nach einem Klick im Fenster hinter dem Symbol der Erweiterung. Ein älteres Programm antwortet nicht darauf.
 */
export const PORT = 27183;
export const ADDRESS = `127.0.0.1:${PORT}`;
/** Erhöhen, wenn Programm und Erweiterung älterer Fassungen sich nicht mehr verstehen. */
export const BRIDGE = 1;
