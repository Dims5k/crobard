/* Crobard : les règles. Fonctions pures, sans écran ni réseau. Les heures sont celles du serveur, en millisecondes. */
const MIN = 2, MAX = 10, CHOIX_S = 20, MONTRE_S = 9, BONUS = { facile: 1, moyen: 1.25, difficile: 1.5 }, NIVEAUX = Object.keys(BONUS);
const LISTE = {}; for (const n of NIVEAUX) LISTE[n] = [...new Set(MOTS[n].split(",").map(m => m.trim()).filter(Boolean))];
/* TRAD : le mot français -> ses réponses en néerlandais (la première est affichée) */
const TRAD = {}; for (const n of NIVEAUX) { const f = MOTS[n].split(","), t = MOTS_NL[n].split(","); f.forEach((m, i) => { m = m.trim(); const r = (t[i] || "-").trim(); if (m && r !== "-") TRAD[m] = r.split("/").map(x => x.trim()); }); }
const LANGUES = ["fr", "nl"], dire = (mot, l) => (l === "nl" && TRAD[mot] ? TRAD[mot][0] : mot), langues = pl => LANGUES.filter(l => Object.values(pl).some(p => (p.l || "fr") === l));
const net = s => String(s).toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim()
  .replace(/^(le|la|les|l|un|une|des|du|de la|de l|de|het|een) (?=.)/, "").split(" ").map(m => (m.length > 3 ? m.replace(/[sx]$/, "") : m)).join("");
function ecart(a, b) { let p = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const l = [i]; for (let j = 1; j <= b.length; j++) l[j] = Math.min(p[j] + 1, l[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = l; } return p[b.length]; }
/* 2 = trouvé, 1 = presque, 0 = non ; les deux langues comptent, quelle que soit celle du joueur */
const juger = (mot, essai) => Math.max(...[mot].concat(TRAD[mot] || []).map(m => comparer(m, essai)));
function comparer(mot, essai) { const a = net(mot), b = net(essai); if (!b) return 0; if (a === b || (a.length > 14 && ecart(a, b) <= 3)) return 2; return a.length > 3 && ecart(a, b) <= (a.length > 7 ? 2 : 1) || (a.length > 4 && b.includes(a)) ? 1 : 0; }
/* le mot à trous : une lettre donnée à la moitié du temps, une autre aux trois quarts (deux si le mot est long) */
function trous(mot, graine, part) {
  const l = [...mot], pos = l.map((c, i) => i).filter(i => /[\p{L}\d]/u.test(l[i])), k = pos.length < 4 ? 0 : pos.length < 9 ? 1 : 2, nb = part >= .75 ? 2 * k : part >= .5 ? k : 0, vus = new Set();
  let h = 7; for (const c of graine) h = (h * 31 + c.charCodeAt(0)) >>> 0; const p = pos.slice(); while (vus.size < Math.min(nb, pos.length - 2)) { h = (h * 1103515245 + 12345) >>> 0; vus.add(p.splice((h >>> 8) % p.length, 1)[0]); }
  return l.map((c, i) => (!pos.includes(i) ? c : vus.has(i) ? c : "_"));
}
const cle = g => g.id + "-" + g.seq, dk = g => g.id + "-" + g.n;
const parArrivee = pl => Object.keys(pl).sort((a, b) => (pl[a].t || 0) - (pl[b].t || 0) || (a < b ? -1 : 1));
function piocher(used, r, nl) { return NIVEAUX.map(n => { const t = LISTE[n].filter(m => !nl || TRAD[m]); let l = t.filter(m => !used.includes(m)); if (!l.length) l = t; return l[Math.floor(r() * l.length)]; }); }
function noms(g, pl) { for (const u in pl) { g.P[u] = { name: pl[u].name, av: pl[u].av || 0 }; if (!(u in g.scores)) g.scores[u] = 0; } }

function commencer(pl, set, used, now, r = Math.random) {
  const g = { id: Math.floor(r() * 1e9).toString(36), seq: -1, n: -1, tour: 0, tours: set.tours || 2, duree: set.duree || 80, file: [], P: {}, scores: {}, used: (used || []).slice(-900) };
  return suivant(g, pl, now, r);
}
function suivant(g, pl, now, r) {
  g.seq++; g.n++; noms(g, pl); g.file = g.file.filter(u => pl[u]);
  if (!g.file.length) { if (g.tour >= g.tours) return finir(g); g.tour++; g.file = parArrivee(pl); }
  g.dess = g.file.shift(); g.mots = piocher(g.used, r, langues(pl).includes("nl")); g.mot = null; g.niv = null; g.gains = {}; g.phase = "choix"; g.debut = now; g.fin = now + CHOIX_S * 1000; return g;
}
function finir(g) { g.phase = "fin"; g.fin = 0; return g; }
/* points : de 20 à 100 selon la vitesse, x1,25 ou x1,5 si le mot est plus dur ; le dessinateur gagne la moyenne de ceux qui devinent */
function gagner(g, pl, ok) {
  const dev = Object.keys(pl).filter(u => u !== g.dess), gains = {}; let s = 0;
  for (const u of dev) if (ok[u]) { const reste = Math.max(0, Math.min(1, (g.fin - ok[u]) / (g.fin - g.debut))); gains[u] = Math.round((20 + 80 * reste) * BONUS[g.niv]); s += gains[u]; }
  if (pl[g.dess] && s) gains[g.dess] = Math.round(s / dev.length); return gains;
}
/* fait avancer la partie si c'est le moment, sinon null. choix : indice 0-2 ; ok : {uid: heure} */
function avancer(g0, pl, choix, ok, now, r = Math.random) {
  if (!g0 || g0.phase === "fin") return null; ok = ok || {}; const g = JSON.parse(JSON.stringify(g0)), ids = Object.keys(pl);
  if (ids.length < MIN) { g.seq++; return finir(g); }
  if (g.phase === "choix") {
    if (!pl[g.dess]) return suivant(g, pl, now, r); const i = [0, 1, 2].includes(choix) ? choix : now >= g.fin ? 0 : -1; if (i < 0) return null;
    g.seq++; g.phase = "dessin"; g.mot = g.mots[i]; g.niv = NIVEAUX[i]; g.used.push(g.mot); g.debut = now; g.fin = now + g.duree * 1000; return g;
  }
  if (g.phase === "dessin") {
    if (pl[g.dess] && now < g.fin && !ids.every(u => u === g.dess || ok[u])) return null;
    g.gains = gagner(g, pl, ok); noms(g, pl); for (const u in g.gains) g.scores[u] += g.gains[u]; g.seq++; g.phase = "mot"; g.fin = now + MONTRE_S * 1000; return g;
  }
  return now >= g.fin ? suivant(g, pl, now, r) : null;
}
const classement = g => Object.keys(g.scores).sort((a, b) => g.scores[b] - g.scores[a]);
if (typeof module !== "undefined") module.exports = { MIN, MAX, LISTE, NIVEAUX, TRAD, dire, langues, net, juger, trous, commencer, avancer, classement, cle, dk };
