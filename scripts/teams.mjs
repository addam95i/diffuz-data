// Robot ZapMatch : base d'équipes permanente (public/teams.json).
// Elle sert à trouver une équipe dans l'appli (« psg », « om », « barça »), même quand elle n'a
// aucun match au programme. Les équipes viennent de TheSportsDB, championnat par championnat ;
// les surnoms qui manquent sont dans data/teams-alias.json (à compléter à la main).
//
// Une équipe déjà connue n'est jamais supprimée : si TheSportsDB ne répond pas, on garde l'ancienne liste.
// Lancement : THESPORTSDB_KEY=xxx node scripts/teams.mjs

import { mkdir, readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const json = async (p, def) => { try { return JSON.parse(await readFile(new URL(p, root), 'utf8')); } catch (e) { return def; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slug = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const key = process.env.THESPORTSDB_KEY;
if (!key) { console.error('Clé THESPORTSDB_KEY manquante (secrets GitHub).'); process.exit(1); }
async function get(path) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(`https://www.thesportsdb.com/api/v1/json/${key}/${path}`);
    if (res.status === 429) { console.log("Trop de requêtes, pause d'une minute..."); await sleep(61000); continue; }
    if (!res.ok) throw new Error(`TheSportsDB a répondu ${res.status} pour ${path.split('?')[0]}`);
    const text = await res.text();
    try { return JSON.parse(text); } catch (e) { throw new Error(`Réponse illisible pour ${path.split('?')[0]}`); }
  }
  throw new Error('TheSportsDB refuse les requêtes (limite atteinte).');
}

const countryMap = (await json('data/countries.json', { countries: {} })).countries;
const conf = await json('data/teams-alias.json', { leagues: [], alias: {} });
const old = await json('public/teams.json', { teams: [], leagues: {} });

// 1. Tous les championnats de TheSportsDB (gardés dans data/leagues.json, pour s'y retrouver).
const all = {};
for (const l of (await get('all_leagues.php')).leagues || []) all[l.idLeague] = [l.strLeague, slug(l.strSport)];
console.log(`${Object.keys(all).length} championnats connus de TheSportsDB`);
if (Object.keys(all).length < 100) { console.error('Liste des championnats incomplète : on ne touche à rien.'); process.exit(1); }
await writeFile(new URL('data/leagues.json', root), JSON.stringify(all, null, 0).replace(/\],/g, '],\n'));

// 2. Ceux qu'on suit : la liste choisie (l'ordre = l'importance), puis ceux vus dans les matchs du moment.
const wanted = (conf.leagues || []).map(String);
const seenComps = [];
for (const f of ['matches-test', 'sports-dev']) {
  const d = await json(`public/${f}.json`, { competitions: {}, matches: [] });
  for (const c of Object.keys(d.competitions)) { const m = c.match(/(\d{4,})$/); if (m) seenComps.push(m[1]); }
}
const follow = [...new Set([...wanted, ...(old.follow || []), ...seenComps])]
  .filter((id) => all[id] && all[id][1] !== 'fighting'); // combats : pas d'équipes
const missing = wanted.filter((id) => !all[id]);
if (missing.length) console.log('Championnats introuvables :', missing.join(', '));

// 3. Leurs équipes.
// Le rang des anciennes équipes est mis à la fin : il est recalculé pour celles qu'on retrouve.
const teams = new Map((old.teams || []).filter((t) => (all[t[2]] || [])[1] !== 'fighting').map((t) => [t[0], [...t.slice(0, 6), 999, t[7]]]));
const NATIONS = new Set((conf.nations || []).map(String));
const manual = {};
for (const [n, list] of Object.entries(conf.alias || {})) manual[norm(n)] = list;
const usedManual = new Set();
const PLAIN = /_no league|^zz/i;
let ok = 0;
const fresh = new Set();
for (const [rank, id] of follow.entries()) {
  let list;
  try { list = (await get(`search_all_teams.php?l=${encodeURIComponent(all[id][0].replace(/ /g, '_'))}`)).teams || []; } catch (e) { console.error(`${all[id][0]} : ${e.message}`); continue; }
  await sleep(1000);
  if (list.length) ok++;
  console.log(`${id} ${all[id][0]} : ${list.length} équipes`);
  for (const t of list) {
    const tid = Number(t.idTeam);
    if (!tid || !t.strTeam || fresh.has(tid)) continue; // déjà vue dans un championnat plus important
    fresh.add(tid);
    const home = NATIONS.has(id) || PLAIN.test(t.strLeague || '') || !all[t.idLeague] ? id : String(t.idLeague);
    const c = countryMap[slug(t.strCountry)];
    const al = [t.strTeamShort, ...String(t.strTeamAlternate || '').split(/[,;/]/), ...String(t.strKeywords || '').split(/[,;/]/)];
    if (NATIONS.has(id)) { const n = countryMap[slug(t.strTeam)]; if (n) al.unshift(n.fr, n.en); }
    const mk = `${norm(t.strTeam)}`;
    if (manual[mk] && all[home][1] === 'soccer' && t.strGender !== 'Female') { al.unshift(...manual[mk]); usedManual.add(mk); }
    const seen = new Set([mk]);
    const alias = al.map((x) => String(x || '').replace(/[|]/g, ' ').replace(/[\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim()).filter((x) => {
      const n = norm(x);
      if (n.length < 2 || x.length > 45 || seen.has(n)) return false;
      seen.add(n); return true;
    }).slice(0, 10);
    const badge = String(t.strBadge || '').replace('https://r2.thesportsdb.com/images/media/team/badge/', '');
    teams.set(tid, [tid, t.strTeam.trim(), home, c && c.code.length === 2 ? c.code : '', badge, alias.join('|'), rank, t.strGender === 'Female' ? 1 : 0]);
  }
}
if (ok < 5) { console.error('Trop peu de réponses : public/teams.json reste tel quel.'); process.exit(1); }

const leagues = {};
const list = [...teams.values()].sort((a, b) => a[6] - b[6] || a[1].localeCompare(b[1]));
for (const t of list) if (all[t[2]]) leagues[t[2]] = all[t[2]];
await mkdir(new URL('public/', root), { recursive: true });
await writeFile(new URL('public/teams.json', root), JSON.stringify({
  updatedAt: new Date().toISOString().slice(0, 10), base: 'https://r2.thesportsdb.com/images/media/team/badge/', follow, leagues, teams: list,
}));
console.log(`${list.length} équipes, ${follow.length} championnats -> public/teams.json`);
const lost = Object.keys(conf.alias || {}).filter((n) => !usedManual.has(norm(n)));
if (lost.length) console.log('Surnoms sans équipe correspondante :', lost.join(', '));
