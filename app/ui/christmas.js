import { t } from "./lib/i18n.js";
import { $ } from "./lib/ui.js";
import { isChristmas, read, setChristmas } from "./theme.js";

const MUSIC_KEY = "christmas-music";
const VOLUME_KEY = "christmas-volume";
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const dark = matchMedia("(prefers-color-scheme: dark)");

// ---------- Schnee

const canvas = document.createElement("canvas");
canvas.id = "snow";
canvas.ariaHidden = "true";
let flakes = [];
let frame = 0;
let before = 0;
/** Im versteckten Fenster soll nichts rechnen und spielen. `document.hidden` bleibt dort falsch. */
let away = false;
let minimized = false;

const newFlake = (y) => {
  // Große Flocken sind näher: Sie fallen schneller und sind deutlicher.
  const near = Math.random() ** 2;
  return { x: Math.random() * innerWidth, y, r: 1.2 + near * 2.8, speed: 26 + near * 50, sway: 8 + Math.random() * 18, phase: Math.random() * 7, alpha: 0.4 + near * 0.45 };
};

function fit() {
  const scale = devicePixelRatio;
  canvas.width = innerWidth * scale;
  canvas.height = innerHeight * scale;
  canvas.getContext("2d").setTransform(scale, 0, 0, scale, 0, 0);
  const count = Math.min(150, Math.round((innerWidth * innerHeight) / 11000));
  flakes = Array.from({ length: count }, (_, i) => flakes[i] ?? newFlake(Math.random() * innerHeight));
}

function draw(now) {
  // Nach einer Pause, etwa in einem anderen Tab, geht es ohne Sprung weiter.
  const seconds = Math.min(0.05, (now - before) / 1000);
  before = now;
  const pen = canvas.getContext("2d");
  pen.clearRect(0, 0, innerWidth, innerHeight);
  // Weiß wäre auf hellen Karten unsichtbar.
  pen.fillStyle = dark.matches ? "#ffffff" : "#8fb3cc";
  flakes.forEach((flake, i) => {
    flake.y += flake.speed * seconds;
    flake.phase += seconds * 0.8;
    if (flake.y > innerHeight + 5) flake = flakes[i] = newFlake(-5);
    if (flake.x > innerWidth) flake = flakes[i] = newFlake(flake.y);
    pen.globalAlpha = flake.alpha;
    pen.beginPath();
    pen.arc(flake.x + Math.sin(flake.phase) * flake.sway, flake.y, flake.r, 0, 7);
    pen.fill();
  });
  frame = requestAnimationFrame(draw);
}

function updateSnow() {
  const wanted = isChristmas() && !calm.matches && !away && !minimized;
  if (wanted === canvas.isConnected) return;
  if (wanted) {
    document.body.append(canvas);
    fit();
    frame = requestAnimationFrame(draw);
  } else {
    cancelAnimationFrame(frame);
    canvas.remove();
  }
}

// ---------- Musik

const music = new Audio();
music.loop = true;
music.preload = "none";
const GESTURES = ["pointerup", "keydown"];
const wantsMusic = () => isChristmas() && read(MUSIC_KEY) !== "off";

function updateMusic() {
  music.volume = Number(read(VOLUME_KEY) ?? 35) / 100;
  if (!wantsMusic() || document.hidden || away) return music.pause();
  if (!music.src) music.src = "winter-music.mp3";
  if (!music.paused) return;
  music.play().catch((error) => {
    // Nach dem Neuladen erlaubt der Browser Ton erst nach einem Klick oder Tastendruck.
    if (error.name === "NotAllowedError") for (const type of GESTURES) addEventListener(type, retry);
  });
}

function retry() {
  for (const type of GESTURES) removeEventListener(type, retry);
  updateMusic();
}

// ---------- Schalter

function update() {
  const on = isChristmas();
  $("christmas").checked = on;
  $("christmas-sound").hidden = !on;
  $("christmas-calm").hidden = !on || !calm.matches;
  $("accent").disabled = on;
  $("music").hidden = !on;
  const text = wantsMusic() ? t`Musik ausschalten` : t`Musik einschalten`;
  $("music").title = text;
  $("music").ariaLabel = text;
  $("music").classList.toggle("off", !wantsMusic());
  $("music-text").textContent = text;
  updateSnow();
  updateMusic();
  $("christmas-volume").value = Math.round(music.volume * 100);
}

export function restChristmas(hidden) {
  away = hidden;
  updateSnow();
  updateMusic();
}

export function initChristmas() {
  $("christmas").addEventListener("change", () => {
    setChristmas($("christmas").checked);
    update();
  });
  $("music").addEventListener("click", () => {
    localStorage.setItem(MUSIC_KEY, wantsMusic() ? "off" : "on");
    update();
  });
  $("christmas-volume").addEventListener("input", () => {
    localStorage.setItem(VOLUME_KEY, $("christmas-volume").value);
    updateMusic();
  });
  addEventListener("resize", () => canvas.isConnected && fit());
  addEventListener("storage", update);
  document.addEventListener("visibilitychange", updateMusic);
  calm.addEventListener("change", update);
  native.onMinimized((value) => {
    minimized = value;
    updateSnow();
  });
  update();
}
