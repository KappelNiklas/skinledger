/**
 * Erzeugt die Musik des Weihnachtsmodus: `node scripts/winter-music.js [ziel.mp3]`. Braucht ffmpeg im Pfad.
 * „Stille Nacht“ (Melodie: Franz Xaver Gruber, 1818, gemeinfrei) in eigenem Satz für Spieluhr, alle Klänge sind gerechnet.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const RATE = 44100;
/** Dauer einer Achtel in Sekunden. Ein Takt hat sechs. */
const EIGHTH = 0.4;
/** Notiert ist in C-Dur, gespielt wird in B-Dur. */
const KEY = -2;
const TARGET = process.argv[2] ?? fileURLToPath(new URL("../app/ui/winter-music.mp3", import.meta.url));

const STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitch = (name) => STEPS[name[0]] + 12 * (Number(name[1]) + 1);

// ---------- Noten

/** Ein Takt je Zeile: Note:Achtel. */
const MELODY = [
  "G4:1.5 A4:.5 G4:1 E4:3",
  "G4:1.5 A4:.5 G4:1 E4:3",
  "D5:2 D5:1 B4:3",
  "C5:2 C5:1 G4:3",
  "A4:2 A4:1 C5:1.5 B4:.5 A4:1",
  "G4:1.5 A4:.5 G4:1 E4:3",
  "A4:2 A4:1 C5:1.5 B4:.5 A4:1",
  "G4:1.5 A4:.5 G4:1 E4:3",
  "D5:2 D5:1 F5:1.5 D5:.5 B4:1",
  "C5:3 E5:3",
  "C5:1.5 G4:.5 E4:1 G4:1.5 F4:.5 D4:1",
  "C4:6",
];
/** Zwei Akkorde je Takt, für die erste und die zweite Hälfte. */
const HARMONY = ["C C", "C C", "G G", "C C", "F F", "C C", "F F", "C C", "G G", "C C", "C G", "C C"];
/** Bass, dann die drei gebrochenen Töne darüber. */
const CHORDS = { C: ["C3", "G3", "C4", "E4"], F: ["F2", "A3", "C4", "F4"], G: ["G2", "G3", "B3", "F4"] };

const notes = [];
const play = (voice, bar, eighth, midi, level) => notes.push({ voice, time: (bar * 6 + eighth) * EIGHTH, midi: midi + KEY, level });

function accompany(bar, pair, soft = 1) {
  pair.split(" ").forEach((name, half) => {
    const [bass, ...upper] = CHORDS[name].map(pitch);
    const at = half * 3;
    // Beim zweiten Mal im selben Takt nicht wieder der Grundton, sonst klingt es stampfend.
    const same = half && pair[0] === pair[2];
    play("harp", bar, at, same ? upper[0] : bass, (same ? 0.3 : 0.5) * soft);
    play("harp", bar, at + 1, upper[1], 0.24 * soft);
    play("harp", bar, at + 2, upper[2], 0.2 * soft);
    if (!same) for (const tone of upper) notes.push({ voice: "pad", time: (bar * 6 + at) * EIGHTH, midi: tone + KEY, level: 0.05 * soft, length: (pair[0] === pair[2] ? 6 : 3) * EIGHTH });
  });
}

function verse(start, rich) {
  MELODY.forEach((line, i) => {
    const bar = start + i;
    let at = 0;
    for (const part of line.split(" ")) {
      const [name, length] = part.split(":");
      const midi = pitch(name) + 12;
      play("box", bar, at, midi, at === 0 ? 0.6 : length < 1 ? 0.42 : 0.52);
      if (rich && length >= 1) {
        // Zweite Stimme: der nächste Akkordton darunter, mindestens eine kleine Terz entfernt.
        const chord = CHORDS[HARMONY[i].split(" ")[at < 3 ? 0 : 1]].map((tone) => pitch(tone) % 12);
        let below = midi - 3;
        while (!chord.includes(below % 12)) below--;
        play("box", bar, at, below, 0.24);
      }
      at += Number(length);
    }
    accompany(bar, HARMONY[i], i === 11 ? 0.8 : 1);
    // Leise Glöckchen in die Pausen der Melodie.
    if (rich && [1, 3, 5, 7].includes(i)) {
      play("box", bar, 4, pitch("G6"), 0.1);
      play("box", bar, 5, pitch("C7"), 0.08);
    }
  });
}

/** Zwei Takte Vorspiel. */
function prelude(bar) {
  ["C5", "E5", "G5", "C6", "G5", "E5"].forEach((name, i) => play("box", bar, i, pitch(name), 0.26));
  ["D5", "F5", "G5", "B5"].forEach((name, i) => play("box", bar + 1, i, pitch(name), 0.24));
  accompany(bar, "C C", 0.8);
  accompany(bar + 1, "G G", 0.8);
}

prelude(0);
verse(2, false);
prelude(14);
verse(16, true);
/** Der letzte Takt ist nur Ausklang. */
const BARS = 29;

// ---------- Klang

/** Teiltöne: Vielfaches der Tonhöhe, Lautstärke, Abklingzeit im Verhältnis zum Grundton. */
const VOICES = {
  box: { attack: 0.003, decay: 1.1, partials: [[1, 1, 1], [2, 0.22, 0.6], [3, 0.07, 0.4], [6.27, 0.05, 0.08]] },
  harp: { attack: 0.006, decay: 0.9, partials: [[1, 1, 1], [2, 0.4, 0.7], [3, 0.16, 0.5], [4, 0.07, 0.35], [5, 0.03, 0.25]] },
};
const length = Math.round(BARS * 6 * EIGHTH * RATE);
const dry = [new Float64Array(length), new Float64Array(length)];

// Fester Startwert, damit jedes Mal dieselbe Datei entsteht.
let seed = 1818;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

function add(start, count, pan, sample) {
  const left = Math.cos(((pan + 1) * Math.PI) / 4);
  const right = Math.sin(((pan + 1) * Math.PI) / 4);
  for (let i = 0; i < Math.min(count, length - start); i++) {
    const value = sample(i / RATE);
    dry[0][start + i] += value * left;
    dry[1][start + i] += value * right;
  }
}

for (const { voice, time, midi, level, length: held } of notes) {
  const hertz = 440 * 2 ** ((midi - 69) / 12);
  if (voice === "pad") {
    const fade = 0.7;
    const envelope = (t) => Math.sin((Math.PI / 2) * Math.min(1, t / fade, Math.max(0, held + fade - t) / fade)) ** 2;
    // Zwei leicht verstimmte Töne, links und rechts, schweben sanft gegeneinander.
    for (const side of [-1, 1]) {
      const speed = 2 * Math.PI * hertz * (1 + side * 0.0012);
      add(Math.round(time * RATE), Math.round((held + fade) * RATE), side * 0.6, (t) => level * envelope(t) * (Math.sin(speed * t) + 0.25 * Math.sin(2 * speed * t)));
    }
    continue;
  }
  const { attack, decay, partials } = VOICES[voice];
  // Hohe Töne klingen kürzer. Kleine Abweichungen in Zeit und Stärke wirken weniger maschinell.
  const tau = decay * (440 / hertz) ** 0.4;
  const start = Math.round((time + 0.012 + random() * 0.006) * RATE);
  const strength = level * (1 + random() * 0.08);
  const pan = Math.max(-0.5, Math.min(0.5, (midi - 68) / 40));
  add(start, Math.round(tau * 8 * RATE), pan, (t) => {
    let sum = 0;
    for (const [ratio, amount, share] of partials) sum += amount * Math.exp(-t / (tau * share)) * Math.sin(2 * Math.PI * hertz * ratio * t);
    return strength * sum * Math.min(1, t / attack);
  });
}

/** Weicher Hall aus acht verkoppelten Verzögerungen. */
function reverb() {
  const sizes = [1487, 1693, 1907, 2143, 2389, 2677, 2953, 3251];
  const lines = sizes.map((size) => new Float64Array(size));
  const gains = sizes.map((size) => 10 ** ((-3 * size) / (RATE * 2.2)));
  const low = new Float64Array(8);
  const wet = [new Float64Array(length), new Float64Array(length)];
  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (let k = 0; k < 8; k++) {
      // Höhen verklingen im Hall schneller.
      low[k] += 0.45 * (lines[k][i % sizes[k]] - low[k]);
      sum += low[k];
    }
    for (let k = 0; k < 8; k++) lines[k][i % sizes[k]] = dry[k % 2][i] * 0.35 + gains[k] * (low[k] - sum / 4);
    wet[0][i] = low[0] - low[2] + low[4] - low[6];
    wet[1][i] = low[1] - low[3] + low[5] - low[7];
  }
  return wet;
}

const wet = reverb();
// Beim Sprung an den Anfang macht Chromium etwa 10 ms Pause. In der Stille am Ende hört man sie nicht.
const FADE = 6 * EIGHTH * RATE;
const ending = (i) => Math.sin((Math.PI / 2) * Math.min(1, Math.max(0, length - 0.1 * RATE - i) / FADE)) ** 2;
const mix = dry.map((channel, side) => channel.map((value, i) => (value + 0.4 * wet[side][i]) * ending(i)));

// ---------- Datei

const peak = mix.reduce((top, channel) => channel.reduce((most, value) => Math.max(most, Math.abs(value)), top), 0);
const scale = 10 ** (-8 / 20) / peak;
const samples = new Float32Array(length * 2);
for (let i = 0; i < length; i++) for (const side of [0, 1]) samples[i * 2 + side] = mix[side][i] * scale;

const args = ["-loglevel", "error", "-y", "-f", "f32le", "-ar", RATE, "-ac", 2, "-i", "-", "-c:a", "libmp3lame", "-b:a", "80k", "-metadata", "title=Stille Nacht (Spieluhr)", "-metadata", "composer=Franz Xaver Gruber (1818)", "-metadata", "comment=Gemeinfreie Melodie, erzeugt mit scripts/winter-music.js", TARGET];
const { status, error } = spawnSync("ffmpeg", args.map(String), { input: Buffer.from(samples.buffer), stdio: ["pipe", "inherit", "inherit"] });
if (error || status) throw error ?? new Error("ffmpeg konnte die Datei nicht schreiben.");
console.log(`${TARGET}: ${(length / RATE).toFixed(1)} s`);
