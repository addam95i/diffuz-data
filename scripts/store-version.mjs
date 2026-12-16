// Version de ZapMatch en ligne sur le Play Store, lue sur la fiche publique de l'appli.
// Écrit public/app-version.json : { android: "0.6.0", since: date de première détection }.
// L'appli s'en sert pour proposer la mise à jour. En cas de souci, le fichier reste tel quel.

import { readFile, writeFile } from 'node:fs/promises';

const FILE = new URL('../public/app-version.json', import.meta.url);
const num = (v) => String(v || '0').split('.').reduce((n, x) => n * 1000 + Number(x || 0), 0);

try {
  let old = {};
  try { old = JSON.parse(await readFile(FILE, 'utf8')); } catch (e) { old = {}; }
  const res = await fetch('https://play.google.com/store/apps/details?id=com.diffuz.app&hl=fr&gl=FR');
  if (!res.ok) throw new Error(`le Play Store a répondu ${res.status}`);
  const found = (await res.text()).match(/\[\[\["(\d+\.\d+\.\d+)"\]\],\[\[\[\d+\]\]/);
  if (!found) throw new Error('version introuvable sur la fiche');
  const v = found[1];
  if (num(v) > num(old.android)) {
    await writeFile(FILE, JSON.stringify({ android: v, since: new Date().toISOString() }));
    console.log(`Play Store : nouvelle version ${v} (avant : ${old.android || 'inconnue'}).`);
  } else console.log(`Play Store : version ${v}, rien de nouveau.`);
} catch (e) {
  console.log(`Play Store : étape ignorée (${e.message}).`);
}
