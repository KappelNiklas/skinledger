/**
 * Setzt Artikelnamen aus dem zusammen, was Handelsseiten zeigen: ganze Namen, Kürzel wie „FT“ oder Waffe, Lackierung
 * und Zustand getrennt. Heraus kommt die Schreibweise von Steam. Ob es den Artikel gibt, prüft danach das Programm.
 */

const WEARS = [["Factory New", "fn", "fabrikneu"], ["Minimal Wear", "mw", "minimale gebrauchsspuren"], ["Field-Tested", "ft", "einsatzerprobt"], ["Well-Worn", "ww", "abgenutzt"], ["Battle-Scarred", "bs", "kampfspuren"]];
const plain = (text) => text.toLowerCase().replace(/[\s-]+/g, " ").trim();
const WEAR_NAMES = new Map(WEARS.flatMap(([name, code, german]) => [plain(name), code, german].map((word) => [word, name])));
const WEAR = /[([]?\b(factory[ -]?new|minimal[ -]wear|field[ -]tested|well[ -]worn|battle[ -]scarred|fabrikneu|minimale gebrauchsspuren|einsatzerprobt|abgenutzt|kampfspuren)\b[)\]]?/iu;
/** Kürzel nur groß geschrieben und allein stehend, „ft“ kommt sonst in Wörtern und Namen vor. */
const WEAR_CODE = /(?<![\p{L}\p{N}])[([]?(FN|MW|FT|WW|BS)[)\]]?(?![\p{L}\p{N}])/u;
const STATTRAK = /[([]?\bstat[ -]?trak\s*(™|\btm\b)?[)\]]?/i;
const SOUVENIR = /[([]?\b(souvenir|andenken)\b(?![\s-]*(package|paket))[)\]]?/i;
const PHASE = /[([]?(?<![\p{L}\p{N}])(phase\s?[1-4]|p[1-4]|ruby|rubin|sapphire|saphir|black pearl|emerald)(?![\p{L}\p{N}])[)\]]?/iu;
const PHASE_NAMES = { rubin: "Ruby", saphir: "Sapphire", ruby: "Ruby", sapphire: "Sapphire", "black pearl": "Black Pearl", emerald: "Emerald" };

const WEAPONS = ["AK-47", "M4A4", "M4A1-S", "AWP", "AUG", "SG 553", "SSG 08", "SCAR-20", "G3SG1", "FAMAS", "Galil AR", "Desert Eagle", "USP-S", "Glock-18", "P2000", "P250", "Five-SeveN", "Tec-9", "CZ75-Auto", "Dual Berettas", "R8 Revolver",
  "MP9", "MAC-10", "MP7", "MP5-SD", "UMP-45", "P90", "PP-Bizon", "Nova", "XM1014", "MAG-7", "Sawed-Off", "M249", "Negev", "Zeus x27"];
const KNIVES = ["M9 Bayonet", "Bayonet", "Karambit", "Shadow Daggers", "Butterfly Knife", "Flip Knife", "Gut Knife", "Huntsman Knife", "Falchion Knife", "Bowie Knife", "Navaja Knife", "Stiletto Knife", "Talon Knife", "Ursus Knife", "Classic Knife", "Paracord Knife", "Survival Knife", "Nomad Knife", "Skeleton Knife", "Kukri Knife",
  "Sport Gloves", "Driver Gloves", "Specialist Gloves", "Moto Gloves", "Bloodhound Gloves", "Hydra Gloves", "Broken Fang Gloves", "Hand Wraps"];
const TYPES = [...WEAPONS, ...KNIVES];
/** „AK47“ und „ak 47“ sind dasselbe. */
const START = new RegExp(`^(${TYPES.map((type) => type.replace(/[\s-]/g, "[\\s-]?")).join("|")})(?![\\p{L}\\p{N}])`, "iu");
const squash = (text) => text.toLowerCase().replace(/[\s-]/g, "");
/** Was sonst noch gehandelt wird, etwa „Kilowatt Case“ oder „Sticker | Crown (Foil)“. */
const OTHER_ITEM = /^(sealed graffiti|graffiti|sticker|patch|charm|music kit|souvenir charm)\s*\||\b(case|case key|capsule key|capsule|souvenir package|package|sticker collection|gift package|viewer pass|pass|pin|music kit box|terminal)$|^(operation|name tag)\b/i;
const NOT_ITEM = /@|https?:|www\.|\$|€|£/;

/**
 * Text -> { base, type, finish, star, stattrak, souvenir, phase, wear, firm, guess }. `type` ist die Waffe, ohne sie ist es ein
 * anderer Artikel. Ohne `firm` könnte „Nova King“ auch ein Benutzername sein, dann muss der Zustand daneben stehen. null, wenn
 * der Text nicht nach einem Artikel aussieht. Mit `sure` steht er dort, wo der Artikel stehen muss, `guess` ist nur das der Grund.
 */
export function readItem(text, sure = false) {
  if (text.length > 150 || NOT_ITEM.test(text)) return null;
  let rest = text;
  const take = (pattern) => {
    const found = rest.match(pattern);
    if (found) rest = `${rest.slice(0, found.index)} ${rest.slice(found.index + found[0].length)}`;
    return found?.[1] ?? null;
  };
  const star = rest.includes("★");
  rest = rest.replace("★", " ");
  const stattrak = STATTRAK.test(rest);
  if (stattrak) rest = rest.replace(STATTRAK, " ");
  const souvenir = Boolean(take(SOUVENIR));
  const wear = take(WEAR) ?? take(WEAR_CODE);
  const phase = /doppler/i.test(rest) ? take(PHASE) : null;
  // Was vom Zustand übrig bleibt, etwa „AK-47 | Redline ()“ oder „… - “.
  const base = rest.replace(/\(\s*\)|\[\s*\]/g, " ").replace(/\s+/g, " ").replace(/^[\s|,/–-]+|[\s|,/–-]+$/g, "").trim();
  if (!/\p{L}{2}|\d/u.test(base)) return null;
  const found = base.match(START);
  const type = found ? TYPES.find((name) => squash(name) === squash(found[1])) : null;
  const finish = type ? base.slice(found[0].length).replace(/^[\s|,/–-]+/, "") : "";
  const other = OTHER_ITEM.test(base) || (/ \| /.test(base) && Boolean(wear));
  if (!type && !other && !(sure && /\p{L}{3}/u.test(base))) return null;
  // Ein Satz wie „AWP skins are on sale today“ ist kein Artikel.
  if (type && finish.split(" ").length > 6) return null;
  return { base, type, finish, star, stattrak, souvenir, phase, wear: wear && wearOf(wear), firm: sure || other || star || Boolean(wear) || base.includes("|"), guess: !type && !other };
}

const wearOf = (word) => WEAR_NAMES.get(plain(word)) ?? null;
const phaseOf = (word) => PHASE_NAMES[word.toLowerCase()] ?? `Phase ${word.match(/\d/)[0]}`;

/** Einzelne Angaben neben dem Namen, etwa „FT“, „StatTrak™“ oder „Phase 2 / 0.0123“. null, wenn noch etwas anderes dasteht. */
export function readTraits(text) {
  if (text.length > 60) return null;
  const found = {};
  let rest = text.replace("★", " ");
  const take = (key, pattern, value) => {
    const match = rest.match(pattern);
    if (!match) return;
    found[key] = value(match[1] ?? match[0]);
    rest = rest.replace(match[0], " ");
  };
  take("stattrak", STATTRAK, () => true);
  take("stattrak", /(?<![\p{L}\p{N}])ST™?(?![\p{L}\p{N}])/u, () => true);
  take("souvenir", SOUVENIR, () => true);
  take("wear", WEAR, wearOf);
  if (!found.wear) take("wear", WEAR_CODE, wearOf);
  take("phase", PHASE, phaseOf);
  // Float und Muster dürfen dabeistehen, sie zählen hier nicht.
  rest = rest.replace(/\b0[.,]\d{2,}\b|#\s?\d{1,4}\b|\bfloat\b|\bpattern\b|\bmuster\b/gi, "");
  return Object.keys(found).length && !/[\p{L}\p{N}]/u.test(rest) ? found : null;
}

/** Name in Steams Schreibweise. `traits` ergänzt, was im Text selbst fehlt. */
export function writeItem(item, traits = {}, finish = item.finish) {
  const [stattrak, souvenir] = [item.stattrak || traits.stattrak, item.souvenir || traits.souvenir];
  const wear = item.wear ?? traits.wear;
  const base = item.type ? [item.type, finish].filter(Boolean).join(" | ") : item.base;
  const word = item.phase ?? traits.phase;
  const phase = word && /doppler$/i.test(base) ? ` ${/^(Phase \d|Ruby|Sapphire|Black Pearl|Emerald)$/.test(word) ? word : phaseOf(word)}` : "";
  const star = item.star || KNIVES.includes(item.type) ? "★ " : "";
  return `${star}${souvenir ? "Souvenir " : ""}${stattrak ? "StatTrak™ " : ""}${base}${phase}${wear ? ` (${wear})` : ""}`;
}
