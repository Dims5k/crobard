/* node tests/regles.js : vérifie les mots, les réponses et joue 5 000 parties */
global.MOTS = require("../mots.js").MOTS; const M = require("../moteur.js"), A = require("assert");
const tous = M.NIVEAUX.flatMap(n => M.LISTE[n]), vus = new Map(), dbl = []; for (const m of tous) { const k = M.net(m); A(k, m); if (vus.has(k)) dbl.push(m + " / " + vus.get(k)); vus.set(k, m); }
console.log(M.NIVEAUX.map(n => n + " " + M.LISTE[n].length).join(", "), "= total", tous.length); if (dbl.length) console.log("doublons :", dbl.join(", ")); A(!dbl.length); A(vus.size >= 1000);
for (const m of tous) { A.equal(M.juger(m, m.toUpperCase()), 2); A(M.trous(m, "x", 1).filter(c => c === "_").length >= 1, m); A(!M.trous(m, "x", 0).some(c => /\p{L}/u.test(c)), m); }
for (const [m, e, r] of [["éléphant", "un elephant", 2], ["œuf", "oeufs", 2], ["chauve-souris", "chauve souris", 2], ["chauve-souris", "chauvesouris", 2], ["poisson", "poison", 1], ["chat", "chien", 0], ["l'arbre qui cache la forêt", "arbre qui cache la foret", 2], ["dé", "", 0], ["frites", "la frite", 2], ["chat", "chats", 2], ["roi", "loi", 0]]) A.equal(M.juger(m, e), r, m + "/" + e);
const pl = n => Object.fromEntries(Array.from({ length: n }, (_, i) => ["u" + i, { name: "J" + i, t: i }]));
let g = M.commencer(pl(3), { tours: 1, duree: 80 }, [], 0); A.equal(g.dess, "u0"); A.equal(M.avancer(g, pl(3), null, {}, 5000), null); g = M.avancer(g, pl(3), 2, {}, 5000); A.equal(g.phase, "dessin"); A.equal(g.niv, "difficile"); A.equal(M.avancer(g, pl(3), null, { u1: 9000 }, 9000), null);
g = M.avancer(g, pl(3), null, { u1: 5000, u2: 45000 }, 45000); A.deepEqual(g.gains, { u1: 150, u2: 90, u0: 120 }); A.equal(M.avancer(g, pl(3), null, {}, 46000), null);
for (let k = 0; k < 5000; k++) { const n = 2 + k % 9; let p = pl(n), t = 0, tot = 0, dess = {}, i = 0; g = M.commencer(p, { tours: 1 + k % 3, duree: 60 }, [], 0);
  while (g.phase !== "fin") { A(i++ < 400); if (g.phase === "choix") dess[g.dess] = (dess[g.dess] || 0) + 1; if (k % 7 === 3 && i === 5 && n > 3) { p = { ...p }; delete p[g.dess]; } if (k % 7 === 4 && i === 5) p = { ...p, neuf: { name: "Neuf", t: 99 } };
    const ok = {}; if (g.phase === "dessin") for (const u in p) if (u !== g.dess && Math.random() < .7) ok[u] = g.debut + Math.random() * 60000; t = g.fin; const x = M.avancer(g, p, Math.floor(Math.random() * 4), ok, t); A(x && x.seq === g.seq + 1); g = x; }
  if (k % 7 !== 3 && k % 7 !== 4) A(Object.values(dess).length === n && Object.values(dess).every(d => d === 1 + k % 3)); A.equal(new Set(g.used).size, g.used.length); }
console.log("règles OK, 5000 parties");
