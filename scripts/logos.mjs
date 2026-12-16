// Logos des chaînes : catalogue « nom de chaîne → logo » construit à partir de TheSportsDB.
//
// 1. build-dev.mjs et build-sports.mjs appellent collectLogos(lignes) : chaque chaîne vue avec un logo
//    est ajoutée à public/logos.json (le catalogue grandit à chaque passage, rien n'est effacé).
// 2. « node scripts/logos.mjs », lancé en dernier, choisit le logo de chaque chaîne affichée dans l'appli
//    (ex. « Canal+ Live 8 » → logo « Canal+ ») et le fond qui va bien (clair ou sombre).
//
// public/logos.json : { base, logos: { nom: [fichier, fond] }, alias: { nom affiché: nom du catalogue } }
//   fond : 'w' = fond blanc, 'd' = fond sombre, 'f' = image déjà pleine. Sans logo : l'appli écrit le nom.
// data/logos-manual.json : { nom: fichier }, logos choisis à la main sur TheSportsDB pour les chaînes
//   absentes des programmes (ex. noms venus de Footao et LiveOnSat). Le catalogue automatique passe avant.

import { readFile, writeFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

const root = new URL('../', import.meta.url);
const FILE = new URL('public/logos.json', root);
const BASE = 'https://r2.thesportsdb.com/images/media/channel/logo/';

const readJson = async (url, def) => { try { return JSON.parse(await readFile(url, 'utf8')); } catch (e) { return def; } };
const load = async () => {
  const j = await readJson(FILE, {});
  return { base: BASE, logos: j.logos || {}, alias: j.alias || {} };
};
const save = async (cat) => {
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  await writeFile(FILE, JSON.stringify({ base: BASE, logos: sorted(cat.logos), alias: sorted(cat.alias) }));
};
export const key = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/\+/g, ' plus ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export async function collectLogos(rows) {
  try {
    const cat = await load();
    let added = 0;
    for (const row of rows) {
      const name = String(row.strChannel || '').replace(/\s+/g, ' ').trim();
      const url = String(row.strLogo || '').trim();
      if (!name || !url.startsWith(BASE) || !/\.png$/i.test(url)) continue;
      const file = url.slice(BASE.length);
      if (cat.logos[name] && cat.logos[name][0] === file) continue;
      cat.logos[name] = [file];
      added++;
    }
    if (added) await save(cat);
    console.log(`Logos : ${added} nouveaux, ${Object.keys(cat.logos).length} au catalogue.`);
  } catch (e) {
    console.log(`Logos : étape ignorée (${e.message}).`); // les logos ne doivent jamais bloquer le robot
  }
}

// Grandes marques : une chaîne de la marque sans logo à elle prend le logo général de la marque.
const BRANDS = [
  [/^canal plus( |$)/, ['canal plus']],
  [/^bein (sports? )?max/, ['bein sports max', 'bein sports']],
  [/^bein( |$)/, ['bein sports', 'bein sport']],
  [/^dazn( |$)/, ['dazn']],
  [/^disney plus/, ['disney plus']],
  [/^france 3( |$)/, ['france 3']],
  [/^l equipe/, ['l equipe', 'la chaine l equipe', 'l equipe 21']],
  [/^ligue 1 plus/, ['ligue 1 plus']],
  [/^(amazon )?prime video/, ['amazon prime video', 'prime video', 'amazon prime']],
  [/^rmc sport/, ['rmc sport', 'rmc sport 1']],
  [/^eurosport/, ['eurosport']],
  [/^sky sports( |$)/, ['sky sports']],
  [/^sky sport( |$)/, ['sky sport', 'sky sports']],
  [/^tnt sports/, ['tnt sports']],
  [/^espn( |$)/, ['espn']],
  [/^supersport( |$)/, ['supersport']],
  [/^viaplay( |$)/, ['viaplay']],
  [/^eleven sports/, ['eleven sports']],
  [/^arena sport/, ['arena sport']],
  [/^sport ?klub/, ['sportklub', 'sport klub']],
  [/^digi sport/, ['digi sport']],
  [/^sport tv ?\d*$/, ['sport tv']],
  [/^ziggo sport/, ['ziggo sport']],
  [/^polsat sport/, ['polsat sport']],
  [/^movistar/, ['movistar plus', 'movistar']],
  [/^paramount plus/, ['paramount plus']],
  [/^hbo max/, ['hbo max']],
  [/^setanta/, ['setanta sports']],
  [/^nova sport/, ['nova sport']],
  [/^play sports/, ['play sports']],
  [/^youtube/, ['youtube']],
];

// Petit lecteur de PNG (8 bits) : renvoie la part de pixels opaques et leur clarté moyenne.
function inspect(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) return null;
  let pos = 8; let w = 0; let h = 0; let type = 0; let pal = null; let trns = null; const idat = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const kind = buf.toString('latin1', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (kind === 'IHDR') {
      w = body.readUInt32BE(0); h = body.readUInt32BE(4); type = body[9];
      if (body[8] !== 8 || body[12] !== 0) return null;
    } else if (kind === 'PLTE') pal = body; else if (kind === 'tRNS') trns = body; else if (kind === 'IDAT') idat.push(body);
    else if (kind === 'IEND') break;
    pos += 12 + len;
  }
  const bpp = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (!bpp || !idat.length) return null;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  let prev = Buffer.alloc(stride);
  let solid = 0; let sum = 0; let light = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? line[x - bpp] : 0; const b = prev[x]; const c = x >= bpp ? prev[x - bpp] : 0;
      let add = 0;
      if (f === 1) add = a; else if (f === 2) add = b; else if (f === 3) add = (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      line[x] = (line[x] + add) & 255;
    }
    for (let x = 0; x < w; x++) {
      const i = x * bpp; let r; let g; let b; let al = 255;
      if (type === 3) { const p = line[i]; r = pal[p * 3]; g = pal[p * 3 + 1]; b = pal[p * 3 + 2]; if (trns && p < trns.length) al = trns[p]; }
      else if (type === 0 || type === 4) { r = g = b = line[i]; if (type === 4) al = line[i + 1]; }
      else { r = line[i]; g = line[i + 1]; b = line[i + 2]; if (type === 6) al = line[i + 3]; }
      if (al > 128) { const l = 0.299 * r + 0.587 * g + 0.114 * b; solid++; sum += l; if (l > 200) light++; }
    }
    prev = line;
  }
  return { cover: solid / (w * h), lum: solid ? sum / solid : 0, light: solid ? light / solid : 0 };
}

async function background(file) {
  const res = await fetch(`${BASE}${file}/tiny`);
  if (!res.ok) return res.status === 404 ? 'x' : null; // x = image absente : on ne l'utilise pas
  const info = inspect(Buffer.from(await res.arrayBuffer()));
  if (!info) return 'w';
  if (info.cover < 0.01) return 'x';
  if (info.cover > 0.97) return 'f';
  // Logo surtout blanc : illisible sur fond blanc, donc fond sombre.
  return info.light > 0.3 ? 'd' : 'w';
}

async function main() {
  const cat = await load();
  const manual = await readJson(new URL('data/logos-manual.json', root), {});
  for (const [n, v] of Object.entries(manual)) if (!cat.logos[n]) cat.logos[n] = [v];

  const todo = Object.keys(cat.logos).filter((n) => !cat.logos[n][1]);
  for (let i = 0; i < todo.length; i += 8) {
    await Promise.all(todo.slice(i, i + 8).map(async (n) => {
      try { const bg = await background(cat.logos[n][0]); if (bg) cat.logos[n][1] = bg; } catch (e) { /* on réessaiera au prochain passage */ }
    }));
  }

  const byKey = {};
  const tight = (k) => k.replace(/ /g, ''); // « ITV 1 » = « ITV1 »
  for (const n of Object.keys(cat.logos)) if (cat.logos[n][1] !== 'x') for (const k of [key(n), tight(key(n))]) byKey[k] = byKey[k] || n;
  const used = new Set();
  for (const f of ['matches-test.json', 'matches-dev.json', 'sports-dev.json']) {
    const d = await readJson(new URL(`public/${f}`, root), {});
    const add = (map) => Object.values(map || {}).forEach((l) => l.forEach((n) => used.add(n)));
    (d.matches || []).forEach((m) => add(m.channels));
    Object.values(d.competitions || {}).forEach((c) => add(c.channels));
  }
  cat.alias = {};
  const missing = [];
  for (const n of used) {
    if (cat.logos[n] && cat.logos[n][1] !== 'x') continue;
    const k = key(String(n).replace(/\(.*?\)/g, ' '));
    let hit = byKey[k] || byKey[tight(k)];
    if (!hit) for (const [re, names] of BRANDS) if (re.test(k)) { hit = names.map((x) => byKey[x]).find(Boolean); break; }
    if (hit) cat.alias[n] = hit; else missing.push(n);
  }
  await save(cat);
  console.log(`Logos : ${used.size - missing.length} chaînes sur ${used.size} ont un logo.`);
  if (missing.length) console.log('Sans logo :', missing.sort().join(', '));
}

if (process.argv[1] && import.meta.url.endsWith('/logos.mjs') && process.argv[1].endsWith('logos.mjs')) {
  main().catch((e) => { console.log(`Logos : étape ignorée (${e.message}).`); });
}
