/**
 * Verbindung zwischen dem Programm und der Browser-Erweiterung. Das Programm wartet auf diesem
 * Rechner an `ADDRESS`, die Erweiterung meldet sich dort. Nachrichten sind JSON:
 *
 *   Erweiterung -> Programm   { hello: BRIDGE }                 gleich nach dem Verbinden
 *                             { show: true }                    Fenster nach vorn holen
 *   Programm -> Erweiterung   { id, call, args, events }        Auftrag, siehe CALLS in reader.js
 *   Erweiterung -> Programm   { id, event, args }               Zwischenstand
 *                             { id, result } oder { id, error: { message, known } }
 */
export const PORT = 27183;
export const ADDRESS = `127.0.0.1:${PORT}`;
/** Erhöhen, wenn Programm und Erweiterung älterer Fassungen sich nicht mehr verstehen. */
export const BRIDGE = 1;
