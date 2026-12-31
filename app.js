/* Crobard : écrans et jeu en ligne. Le téléphone de l'hôte fait avancer la partie ; s'il se met en veille, un autre prend le relais. */
const $ = (s, r = document) => r.querySelector(s), app = $("#app"), dlg = $("#dlg");
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const store = { get(k, d) { try { const v = localStorage.getItem("crobard." + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem("crobard." + k, JSON.stringify(v)); } catch (e) {} }, del(k) { try { localStorage.removeItem("crobard." + k); } catch (e) {} } };
let tt; const toast = m => { const e = $("#toast"); e.textContent = m; e.classList.add("on"); clearTimeout(tt); tt = setTimeout(() => e.classList.remove("on"), 2600); };
const COUL = ["#FFD23F", "#8FD3FF", "#FFA9C6", "#B9E769", "#C9B6FF", "#FFB26B", "#7FE0C3", "#F2A6F0", "#E6E07A", "#A9C1FF", "#FF9E8C", "#D3D9D5"];
const av = p => `<span class="av" style="background:${COUL[(p.av || 0) % 12]}" aria-hidden="true">${esc((p.name || "?").trim()[0].toUpperCase())}</span>`;

/* ---------- Firebase, sans librairie ---------- */
const FB = Object.assign({ authURL: "https://identitytoolkit.googleapis.com", tokenURL: "https://securetoken.googleapis.com" }, FIREBASE);
if (location.hostname === "localhost") Object.assign(FB, store.get("fbtest", {}));
let uid = null, authP = null, jeton = store.get("auth", null);
async function auth() { if (jeton && jeton.exp > Date.now() + 120000) { uid = jeton.uid; return jeton.id; } if (!authP) authP = connecter().finally(() => { authP = null; }); return authP; }
async function connecter() {
  let j = null;
  if (jeton && jeton.ref) { const r = await fetch(`${FB.tokenURL}/v1/token?key=${FB.apiKey}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "grant_type=refresh_token&refresh_token=" + encodeURIComponent(jeton.ref) }); if (r.ok) { const k = await r.json(); j = { id: k.id_token, ref: k.refresh_token, uid: k.user_id, exp: Date.now() + k.expires_in * 1000 }; } }
  if (!j) { const r = await fetch(`${FB.authURL}/v1/accounts:signUp?key=${FB.apiKey}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"returnSecureToken":true}' }); if (!r.ok) throw new Error("auth " + r.status); const k = await r.json(); j = { id: k.idToken, ref: k.refreshToken, uid: k.localId, exp: Date.now() + k.expiresIn * 1000 }; }
  jeton = j; store.set("auth", j); uid = j.uid; return j.id;
}
const base = () => FB.databaseURL.replace(/\/$/, "");
async function db(method, path, body) { const t = await auth(), r = await fetch(`${base()}/rooms/C-${path}.json?auth=${encodeURIComponent(t)}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }); if (!r.ok) throw new Error("db " + r.status); return r.json(); }
let flux = null;
function ecouter(code) {
  fermer(); const h = flux = { ok: true, es: null, last: Date.now() };
  const ouvrir = async () => {
    if (!h.ok) return; let t; try { t = await auth(); } catch (e) { setTimeout(ouvrir, 3000); return; } if (!h.ok) return;
    const es = h.es = new EventSource(`${base()}/rooms/C-${code}.json?auth=${encodeURIComponent(t)}`);
    for (const k of ["put", "patch"]) es.addEventListener(k, e => { if (h.ok) { h.last = Date.now(); const d = JSON.parse(e.data); if (d) recu(k, d.path, d.data); } });
    es.addEventListener("keep-alive", () => { h.last = Date.now(); });
    es.addEventListener("auth_revoked", () => { es.close(); if (jeton) jeton.exp = 0; ouvrir(); });
    es.addEventListener("cancel", () => { es.close(); setTimeout(ouvrir, 2500); });
    es.onerror = () => { if (es.readyState === 2) setTimeout(ouvrir, 2500); };
  }; ouvrir();
}
function fermer() { if (flux) { flux.ok = false; if (flux.es) flux.es.close(); flux = null; } }
/* retour sur l'appli après une mise en veille : on rouvre le flux, qui renvoie tout l'état */
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.code) { ecouter(S.code); veille(); } });
setInterval(() => { if (flux && Date.now() - flux.last > 75000 && document.visibilityState === "visible") ecouter(S.code); }, 15000);
let wl = null; async function veille() { try { if ("wakeLock" in navigator && (!wl || wl.released)) wl = await navigator.wakeLock.request("screen"); } catch (e) {} }

/* ---------- état de la salle ---------- */
const S = { code: null, room: null, g: null, ph: "", tv: false, dec: 0 };
S.l = store.get("l", /^nl/i.test(navigator.language || "") ? "nl" : "fr");
const L = (fr, nl) => (S.l === "nl" ? nl : fr);
function langue(l) { S.l = l; store.set("l", l); document.documentElement.lang = l; jeu.vu = tele.vu = ""; if (!S.code) return; if (!S.tv && pl()[uid]) db("PUT", `${S.code}/players/${uid}/l`, l).catch(rate); rendre(); }
const choixLangue = () => `<div class="langues" role="group" aria-label="Langue / Taal">${[["fr", "Français"], ["nl", "Nederlands"]].map(([k, n]) => `<button type="button" data-l="${k}" lang="${k}" aria-pressed="${S.l === k}">${n}</button>`).join("")}</div>`;
const brancherLangue = (r, apres) => r.querySelectorAll("[data-l]").forEach(b => b.onclick = () => { langue(b.dataset.l); if (apres) apres(); });
const TELE = /Web0S|webOS|SMART-TV|SmartTV|Tizen.*TV|BRAVIA|AFT[A-Z]|GoogleTV|Android TV|HbbTV|NetCast|VIDAA|Viera/i.test(navigator.userAgent);
const lire = s => { try { return JSON.parse(s); } catch (e) { return null; } };
const pl = () => (S.room && S.room.players) || {};
const hote = () => S.room && S.room.meta && S.room.meta.host === uid;
const REGL0 = { tours: 2, duree: 80 }, regl = () => ({ ...REGL0, ...(lire(S.room && S.room.set) || {}) });
const maintenant = () => Date.now() + S.dec;
const sous = k => (S.g && S.room[k] && S.room[k][dk(S.g)]) || {};
const trouves = () => sous("ok"), dessinateur = () => !!S.g && !S.tv && S.g.dess === uid;
/* tous les téléphones se calent sur l'heure du serveur */
async function horloge(code) { try { const a = Date.now(); await db("PUT", `${code}/h/${uid}`, TS); const b = Date.now(), t = await db("GET", `${code}/h/${uid}`); if (t) S.dec = Math.abs(t - (a + b) / 2) < 400 ? 0 : t - (a + b) / 2; } catch (e) {} }
function poser(o, path, data) { const p = path.split("/").filter(Boolean); if (!p.length) return data; o = o && typeof o === "object" ? o : {}; let x = o; for (const k of p.slice(0, -1)) { if (!x[k] || typeof x[k] !== "object") x[k] = {}; x = x[k]; } const l = p[p.length - 1]; if (data == null) delete x[l]; else x[l] = data; return o; }
function recu(k, path, data) {
  const trait = path.startsWith("/d/"); if (trait && dessinateur() && S.g.phase === "dessin") return; /* mes propres traits sont déjà à l'écran */
  if (k === "patch") for (const c in data || {}) S.room = poser(S.room, path + "/" + c, data[c]); else S.room = poser(S.room, path, data);
  if (trait) return toile.peindre();
  if (!S.room || !S.room.meta) return sortie(L("La partie est terminée.", "Het spel is afgelopen."));
  if (!S.tv && !pl()[uid]) return sortie(L("Tu n'es plus dans la partie.", "Je zit niet meer in het spel."));
  S.g = lire(S.room.g); const ph = S.g ? cle(S.g) : "salon";
  if (ph !== S.ph) { S.ph = ph; if (dlg.open && dlg.dataset.jeu) dlg.close(); if (S.g && S.g.phase !== "fin") veille(); window.scrollTo(0, 0);
    if (dessinateur() && S.g.phase === "choix" && navigator.vibrate) try { navigator.vibrate(60); } catch (e) {} }
  rendre(); arbitrer();
}
/* passer à la suite : l'hôte d'abord, puis les autres s'il ne répond pas */
let relais, ecrit = "";
function arbitrer() {
  clearTimeout(relais); if (!S.g || S.tv || S.g.phase === "fin") return;
  const calc = () => S.g && avancer(S.g, pl(), sous("c").i, trouves(), maintenant());
  if (!calc()) { relais = setTimeout(arbitrer, Math.max(150, Math.min(20000, S.g.fin - maintenant() + 60))); return; }
  const envoyer = async secours => {
    const avant = S.g, n = calc(); if (!n || (ecrit === cle(avant) && !secours)) return; ecrit = cle(avant);
    try { if ((await db("GET", S.code + "/g")) !== S.room.g) return; const neuf = n.n !== avant.n; await db("PATCH", S.code, { g: JSON.stringify(n), ...(neuf ? { d: null, r: null, ok: null, c: null } : {}) }); } catch (e) { ecrit = ""; relais = setTimeout(arbitrer, 2000); }
  };
  const suite = () => { relais = setTimeout(() => envoyer(true), 5000); };
  if (hote()) { envoyer(false); suite(); } else relais = setTimeout(() => envoyer(true), 4000 + 1300 * Object.keys(pl()).sort().indexOf(uid));
}
const rate = () => toast(L("Pas de connexion. Réessaie.", "Geen verbinding. Probeer opnieuw."));
function sortie(msg) { fermer(); clearTimeout(relais); S.code = S.room = S.g = null; S.ph = ""; S.tv = false; toile.fin(); store.del("salle"); store.del("tele"); document.body.classList.remove("tele", "jeu", "manette"); if (dlg.open) dlg.close(); if (msg) toast(msg); accueil(); }

/* ---------- le dessin ----------
   Un trait est envoyé par petits bouts, pendant qu'on dessine : "trait|couleur|taille|x,y x,y…", coordonnées de 0 à 999. */
const ENCRE = ["#131F38", "#7C8699", "#E2282E", "#FF7A1A", "#FFC91F", "#7BC62D", "#12803C", "#2BB8E6", "#1F4FD8", "#7A35C9", "#F564A9", "#8A4B22", "#F6C79B", "#FFFFFF"];
const NOMC = ["noir/zwart", "gris/grijs", "rouge/rood", "orange/oranje", "jaune/geel", "vert clair/lichtgroen", "vert foncé/donkergroen", "bleu clair/lichtblauw", "bleu/blauw", "violet/paars", "rose/roze", "marron/bruin", "beige/beige", "gomme/gom"], TAILLES = [6, 14, 30, 64];
const toile = {
  c: null, x: null, vus: [], coul: 0, taille: 1, file: {}, pts: [], n: 0, trait: 0, occupe: false,
  traits() { return S.g ? sous("d") : {}; },
  poser(c) { this.c = c; this.x = c.getContext("2d"); this.vus = []; if (c.width !== 1000) c.width = c.height = 1000; this.peindre(true); },
  fin() { this.c = null; this.vus = []; this.file = {}; this.pts = []; },
  peindre(tout) {
    if (!this.x) return; const d = this.traits(), ks = Object.keys(d).sort();
    if (tout || this.vus.some((k, i) => ks[i] !== k)) { this.x.fillStyle = "#fff"; this.x.fillRect(0, 0, 1000, 1000); this.vus = []; }
    for (const k of ks.slice(this.vus.length)) this.bout(d[k]); this.vus = ks;
  },
  bout(b) {
    const [, c, t, p] = String(b).split("|"), l = (p || "").split(" ").map(q => q.split(",").map(Number)), x = this.x; if (!l[0] || l[0].length < 2) return;
    x.strokeStyle = ENCRE[c] || ENCRE[0]; x.lineWidth = TAILLES[t] || 14; x.lineCap = x.lineJoin = "round"; x.beginPath(); x.moveTo(l[0][0], l[0][1]); if (l.length === 1) x.lineTo(l[0][0] + .1, l[0][1]); for (const q of l.slice(1)) x.lineTo(q[0], q[1]); x.stroke();
  },
  mettre(k, v) { const r = S.room, q = dk(S.g); r.d = r.d || {}; r.d[q] = r.d[q] || {}; if (v == null) delete r.d[q][k]; else r.d[q][k] = v; this.file[k] = v; this.peindre(); this.envoyer(); },
  async envoyer() {
    if (this.occupe) return; this.occupe = true; const q = S.code + "/d/" + dk(S.g);
    while (Object.keys(this.file).length) { const f = this.file; this.file = {}; try { await db("PATCH", q, f); } catch (e) { if (!S.g || q !== S.code + "/d/" + dk(S.g)) break; this.file = { ...f, ...this.file }; await new Promise(k => setTimeout(k, 1000)); } }
    this.occupe = false;
  },
  /* le doigt */
  brancher(c) {
    const ks = Object.keys(this.traits()).sort(), d = this.traits(); this.n = ks.length ? parseInt(ks[ks.length - 1].slice(1), 10) + 1 : 0; this.trait = ks.length ? parseInt(d[ks[ks.length - 1]], 10) + 1 : 0; let doigt = null, der = null, tm = null;
    const pt = e => { const r = c.getBoundingClientRect(), f = v => Math.max(0, Math.min(999, Math.round(v * 1000))); return [f((e.clientX - r.left) / r.width), f((e.clientY - r.top) / r.height)]; };
    const vider = () => { clearTimeout(tm); tm = null; if (!this.pts.length) return; const p = this.pts; this.pts = doigt == null ? [] : [p[p.length - 1]]; if (doigt != null && p.length < 2) { this.pts = p; return; } this.mettre("t" + String(this.n++).padStart(5, "0"), `${this.trait}|${this.coul}|${this.taille}|${p.map(q => q.join()).join(" ")}`); };
    const actif = () => S.g && S.g.phase === "dessin" && dessinateur();
    c.onpointerdown = e => { if (doigt != null || !actif()) return; e.preventDefault(); doigt = e.pointerId; try { c.setPointerCapture(doigt); } catch (x) {} der = pt(e); this.pts = [der]; };
    c.onpointermove = e => { if (e.pointerId !== doigt) return; const l = e.getCoalescedEvents ? e.getCoalescedEvents() : []; for (const v of l.length ? l : [e]) { const q = pt(v); if (Math.hypot(q[0] - der[0], q[1] - der[1]) < 4) continue; this.x.strokeStyle = ENCRE[this.coul]; this.x.lineWidth = TAILLES[this.taille]; this.x.lineCap = this.x.lineJoin = "round"; this.x.beginPath(); this.x.moveTo(...der); this.x.lineTo(...q); this.x.stroke(); this.pts.push(q); der = q; } if (!tm) tm = setTimeout(vider, 110); };
    c.onpointerup = c.onpointercancel = e => { if (e.pointerId !== doigt) return; doigt = null; if (actif()) vider(); this.pts = []; this.trait++; };
  },
  annuler() { const d = this.traits(), ks = Object.keys(d).sort(); if (!ks.length) return; const t = parseInt(d[ks[ks.length - 1]], 10); ks.filter(k => parseInt(d[k], 10) === t).forEach(k => this.mettre(k, null)); },
  effacer() { Object.keys(this.traits()).forEach(k => this.mettre(k, null)); }
};

/* ---------- créer / rejoindre ---------- */
const nouveauCode = () => Array.from({ length: 4 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ"[Math.floor(Math.random() * 24)]).join("");
const TS = { ".sv": "timestamp" };
async function creer(nom) {
  await auth(); let code; for (let i = 0; i < 6; i++) { code = nouveauCode(); if (!(await db("GET", code + "/meta"))) break; }
  const old = store.get("mienne", null); if (old) db("DELETE", old).catch(() => {});
  await db("PUT", code, { meta: { host: uid, t: TS }, players: { [uid]: { name: nom, av: Math.floor(Math.random() * 12), l: S.l, t: TS } } });
  store.set("mienne", code); entrer(code);
}
async function rejoindre(nom, code) {
  await auth(); const r = await db("GET", code); if (!r || !r.meta) throw new Error(L("Aucune partie avec ce code.", "Geen spel met deze code."));
  const p = r.players || {}, sansHote = !r.meta.host || (r.meta.host !== uid && !p[r.meta.host]);
  if (!p[uid]) {
    if (Object.keys(p).length >= MAX) throw new Error(L("La partie est complète (10 joueurs).", "Het spel is vol (10 spelers)."));
    if (Object.values(p).some(x => x.name.toLowerCase() === nom.toLowerCase())) throw new Error(L("Ce prénom est déjà pris dans la partie.", "Deze naam is al bezet in het spel."));
    const pris = Object.values(p).map(x => x.av); let a = 0; while (pris.includes(a)) a++;
    await db("PUT", `${code}/players/${uid}`, { name: nom, av: a, l: S.l, t: TS });
    if (sansHote) await db("PUT", code + "/meta/host", uid); /* partie ouverte par la télé : le premier arrivé lance */
  } else if (p[uid].l !== S.l) await db("PUT", `${code}/players/${uid}/l`, S.l); entrer(code);
}
function entrer(code) { S.code = code; S.ph = ""; store.set("salle", code); horloge(code); history.replaceState(null, "", location.pathname); app.innerHTML = `<p class="sous">${L("Connexion à la partie…", "Verbinden met het spel…")}</p>`; ecouter(code); }
/* mode salon : la télé n'est pas un joueur, elle ne montre que la table */
async function ouvrirTele(code) {
  await auth();
  if (code) { const r = await db("GET", code + "/meta"); if (!r) throw new Error(L("Aucune partie avec ce code.", "Geen spel met deze code.")); await db("PUT", code + "/tele", true); }
  else {
    for (let i = 0; i < 6; i++) { code = nouveauCode(); if (!(await db("GET", code + "/meta"))) break; }
    const old = store.get("mienneTele", null); if (old) db("DELETE", old).catch(() => {});
    await db("PUT", code, { meta: { t: TS }, tele: true }); store.set("mienneTele", code);
  }
  S.tv = true; S.code = code; S.ph = ""; store.set("tele", code); document.body.classList.add("tele"); app.innerHTML = `<p class="sous">${L("Connexion…", "Verbinden…")}</p>`; horloge(code); ecouter(code); veille();
}
async function quitterTele() { const c = S.code, vide = !Object.keys(pl()).length; try { await db("DELETE", vide ? c : c + "/tele"); } catch (e) {} sortie(); }
async function quitter() {
  const c = S.code, autres = Object.keys(pl()).filter(u => u !== uid), h = hote();
  try { if (!autres.length && !S.room.tele) await db("DELETE", c); else if (!autres.length) await db("PATCH", c, { g: null, d: null, r: null, ok: null, c: null, "meta/host": null, players: null }); else await db("PATCH", c, { ...(h ? { "meta/host": autres[0] } : {}), ["players/" + uid]: null }); } catch (e) {}
  sortie();
}
const lien = () => location.origin + location.pathname + "?c=" + S.code;

/* ---------- écrans ---------- */
const LOGO = `<h1 class="logo" aria-label="Crobard"><svg viewBox="0 0 330 120" aria-hidden="true"><g fill="none" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"><path stroke="#E2282E" d="M56 40C40 26 18 40 19 64s22 34 38 20"/><path stroke="#FF7A1A" d="M76 48v42M76 64c5-12 14-17 24-14"/><path stroke="#12803C" d="M127 49c-15 0-21 11-20 22s10 19 21 18 19-11 18-22-8-18-19-18z"/><path stroke="#1F4FD8" d="M165 24v64M165 60c10-15 33-11 33 9s-23 26-33 10"/><path stroke="#7A35C9" d="M243 58c-9-14-30-9-30 11s21 26 30 10M244 50v39"/><path stroke="#2BB8E6" d="M262 50v39M262 65c4-12 12-16 20-14"/><path stroke="#F564A9" d="M314 60c-9-15-28-10-28 9s20 25 28 9M315 22v67"/></g></svg></h1>`;
function accueil() {
  document.body.classList.remove("jeu", "manette");
  const inv = (new URLSearchParams(location.search).get("c") || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
  app.innerHTML = `${LOGO}${choixLangue()}<p class="sous centre">${L("Un dessine, les autres devinent. Le plus rapide marque le plus.","De ene tekent, de anderen raden. Wie het snelst is, scoort het meest.")}</p>
  ${FB.apiKey ? "" : `<div class="carte"><h2>Base en ligne à brancher</h2><p>Remplis config.js avec les deux valeurs de Firebase, en suivant le README.</p></div>`}
  <form class="carte" id="f"><label>${L("Ton prénom","Je voornaam")}<input type="text" id="nom" maxlength="16" autocomplete="given-name" value="${esc(store.get("nom", ""))}"></label>
  ${inv ? `<button class="btn" id="join">${L("Rejoindre la partie", "Meedoen met spel")} ${inv}</button>` : `<button type="button" class="btn" id="new">${L("Créer une partie","Spel starten")}</button>
  <label>${L("Code de la partie","Code van het spel")}<span class="duo"><input type="text" class="code" id="code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false"><button class="btn sec" id="join">${L("Rejoindre","Meedoen")}</button></span></label>`}
  <p class="err" id="err" role="alert"></p></form>
  ${inv ? `<button class="lien" id="autre">${L("Créer ma propre partie","Zelf een spel starten")}</button>` : ""}<button class="lien" id="tele">${L("Mode salon : le dessin sur la télé","Woonkamermodus: de tekening op tv")}</button><button class="lien" id="aide">${L("Comment on joue","Hoe speel je?")}</button>`;
  brancherLangue(app, accueil); $("#aide").onclick = regles; $("#tele").onclick = accueilTele;
  const go = async (b, fn) => { const nom = $("#nom").value.trim(), err = $("#err"); err.textContent = ""; if (!nom) { err.textContent = L("Écris ton prénom.", "Vul je voornaam in."); $("#nom").focus(); return; }
    store.set("nom", nom); b.disabled = true; try { await fn(nom); } catch (e) { b.disabled = false; err.textContent = /^(auth|db) |fetch|Load failed|NetworkError/i.test(e.message) ? L("Connexion impossible. Vérifie ton réseau et réessaie.", "Geen verbinding. Controleer je netwerk en probeer opnieuw.") : e.message; } };
  if ($("#new")) $("#new").onclick = e => go(e.target, creer);
  if ($("#autre")) $("#autre").onclick = () => { history.replaceState(null, "", location.pathname); accueil(); };
  $("#f").onsubmit = e => { e.preventDefault(); const c = inv || $("#code").value.toUpperCase().trim(); if (!/^[A-Z]{4}$/.test(c)) { $("#err").textContent = L("Le code fait 4 lettres.", "De code heeft 4 letters."); return; } go($("#join"), n => rejoindre(n, c)); };
}
function regles() {
  dlg.dataset.jeu = "";
  dlg.innerHTML = `<h2>${L("Comment on joue","Hoe speel je?")}</h2><p>${L("À tour de rôle, un joueur choisit un mot parmi trois et le dessine. Les autres le voient apparaître en direct et tapent leurs réponses.","Om de beurt kiest een speler een van drie woorden en tekent het. De anderen zien de tekening live verschijnen en typen hun antwoorden.")}</p>
  <p>${L("Plus tu trouves vite, plus tu marques : de 100 à 20 points. Le dessinateur gagne d'autant plus que les autres trouvent vite.","Hoe sneller je het raadt, hoe meer punten: van 100 tot 20. De tekenaar scoort meer als de anderen snel raden.")}</p>
  <p>${L("<b>Mot moyen :</b> points x1,25. <b>Mot difficile :</b> points x1,5.","<b>Gemiddeld woord:</b> punten x1,25. <b>Moeilijk woord:</b> punten x1,5.")}</p>
  <p>${L("Les accents, les majuscules et « le, la, un » ne comptent pas. Si tu es tout près, le jeu te dit « Presque ! ».","Accenten, hoofdletters en “de, het, een” tellen niet mee. Zit je er vlakbij, dan zegt het spel “Bijna!”.")}</p><p>${L("À la moitié du temps, des lettres apparaissent.","Halverwege de tijd verschijnen er letters.")}</p>
  <p>${L("<b>Interdit au dessinateur :</b> écrire des lettres ou des chiffres, parler et mimer.","<b>Verboden voor de tekenaar:</b> letters of cijfers schrijven, praten en uitbeelden.")}</p><button class="btn">${L("Fermer","Sluiten")}</button>`;
  dlg.onclick = null; $(".btn", dlg).onclick = () => dlg.close(); dlg.showModal(); dlg.scrollTop = 0;
}
function menu() {
  const l = Object.keys(pl()), h = hote(); dlg.dataset.jeu = "";
  dlg.innerHTML = `<h2>${L("Partie", "Spel")} ${S.code}</h2>${choixLangue()}<ul class="liste">${l.map(u => `<li>${av(pl()[u])}<span class="n">${esc(pl()[u].name)}${u === uid ? L(" (toi)", " (jij)") : ""}</span>${S.room.meta.host === u ? `<span class="note">${L("hôte","host")}</span>` : h ? `<button class="puce" data-k="${esc(u)}">${L("Retirer","Verwijderen")}</button>` : ""}</li>`).join("")}</ul>
  <button class="btn sec" data-a="r">${L("Comment on joue","Hoe speel je?")}</button><button class="btn vide" data-a="t">${S.room.tele ? (S.ici ? L("Garder le dessin sur la télé seulement", "De tekening alleen op tv tonen") : L("Voir aussi le dessin ici", "De tekening ook hier tonen")) : L("Mettre le dessin sur la télé", "De tekening op tv zetten")}</button>${h ? "" : `<button class="btn vide" data-a="h">${L("Devenir l'hôte","Host worden")}</button><p class="sous">${L("À utiliser si l'hôte n'est plus là.","Gebruik dit als de host er niet meer is.")}</p>`}
  <button class="btn vide" data-a="q">${L("Quitter la partie","Spel verlaten")}</button><button class="btn" data-a="f">${L("Fermer","Sluiten")}</button>`;
  brancherLangue(dlg, () => { dlg.close(); });
  dlg.onclick = e => { const k = e.target.dataset.k, a = e.target.dataset.a; if (k) { dlg.close(); db("DELETE", `${S.code}/players/${k}`).catch(rate); } if (!a) return; dlg.close(); dlg.onclick = null; if (a === "r") regles(); if (a === "t") { if (S.room.tele) { S.ici = !S.ici; rendre(); } else aideTele(); } if (a === "h") db("PUT", S.code + "/meta/host", uid).catch(rate); if (a === "q") quitter(); };
  dlg.showModal();
}
const nomHote = () => esc((pl()[S.room.meta.host] || {}).name || L("L'hôte", "De host"));
function rendre() { if (S.tv) return tele(); const j = !!S.g && S.g.phase === "dessin"; document.body.classList.toggle("jeu", j); document.body.classList.toggle("manette", j && !!S.room.tele && !S.ici && !dessinateur()); S.g ? jeu() : salon(); cadrer(); }
/* le clavier du téléphone ne doit pas cacher le dessin */
function cadrer() {
  const v = window.visualViewport, h = v ? v.height : innerHeight; document.documentElement.style.setProperty("--h", h + "px"); document.documentElement.style.setProperty("--y", (v ? v.offsetTop : 0) + "px");
  document.body.classList.toggle("serre", h < 450 && !dessinateur()); const z = $(".zone"), c = z && $("canvas", z); if (c) { const r = z.getBoundingClientRect(), t = Math.floor(Math.min(r.width, r.height || r.width)); c.style.width = c.style.height = t + "px"; }
}
if (window.visualViewport) { visualViewport.addEventListener("resize", cadrer); visualViewport.addEventListener("scroll", cadrer); } addEventListener("resize", cadrer);

function salon() {
  jeu.vu = ""; toile.fin(); const P = pl(), l = parArrivee(P), n = l.length, h = hote(), r = regl();
  let q = ""; try { const c = qrcode(0, "M"); c.addData(lien()); c.make(); q = c.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); } catch (e) {}
  const choix = (k, vals, f) => `<div class="nbs" role="group">${vals.map(v => `<button class="nb" data-r="${k}" data-v="${v}" aria-pressed="${r[k] === v}">${f(v)}</button>`).join("")}</div>`;
  app.innerHTML = `<div class="haut"><span>${L("Salle d'attente","Wachtkamer")}</span><button id="menu">Menu</button></div>
  <section class="carte"><p class="codeg" aria-label="Code ${[...S.code].join(" ")}">${S.code}</p><div class="qr">${q}</div><button class="btn sec" id="part">${L("Inviter par lien","Uitnodigen via link")}</button>${S.room.tele ? `<p class="sous centre">${L("Le dessin s'affiche sur la télé.","De tekening staat op tv.")}</p>` : `<button class="lien" id="surtele">${L("Mettre le dessin sur la télé","De tekening op tv zetten")}</button>`}</section>
  <section class="carte"><h2>${n} ${L(n > 1 ? "joueurs sur" : "joueur sur", n > 1 ? "spelers van" : "speler van")} ${MAX}</h2><ul class="liste">${l.map(u => `<li>${av(P[u])}<span class="n">${esc(P[u].name)}${u === uid ? L(" (toi)", " (jij)") : ""}</span>${S.room.meta.host === u ? `<span class="note">${L("hôte","host")}</span>` : ""}</li>`).join("")}</ul></section>
  ${h ? `<section class="carte"><h2>${L("Dessins par joueur","Tekeningen per speler")}</h2>${choix("tours", [1, 2, 3], v => v)}<h2>${L("Temps pour dessiner","Tijd om te tekenen")}</h2>${choix("duree", [60, 80, 120], v => v + " s")}</section><button class="btn" id="go" ${n < MIN ? "disabled" : ""}>${n < MIN ? L("Il manque un joueur", "Er ontbreekt een speler") : L("Commencer", "Beginnen")}</button>` : `<p class="sous centre">${nomHote()} ${L("lance la partie quand tout le monde est là.", "start het spel als iedereen er is.")}</p>`}`;
  $("#menu").onclick = menu; if ($("#surtele")) $("#surtele").onclick = aideTele;
  $("#part").onclick = async () => { try { if (navigator.share) await navigator.share({ title: "Crobard", text: L("Rejoins ma partie de Crobard, code ", "Doe mee met mijn spel Crobard, code ") + S.code, url: lien() }); else { await navigator.clipboard.writeText(lien()); toast(L("Lien copié", "Link gekopieerd")); } } catch (e) {} };
  if (!h) return; $("#go").onclick = e => { e.target.disabled = true; lancer(); };
  app.querySelectorAll("[data-r]").forEach(b => b.onclick = () => { const x = { ...r, [b.dataset.r]: +b.dataset.v }; S.room.set = JSON.stringify(x); store.set("regl", x); rendre(); db("PUT", S.code + "/set", S.room.set).catch(rate); });
}
async function lancer() {
  const u = (S.g && S.g.used) || store.get("used", []), g = commencer(pl(), regl(), u, maintenant());
  try { await db("PATCH", S.code, { g: JSON.stringify(g), d: null, r: null, ok: null, c: null }); } catch (e) { rate(); rendre(); }
}
const reste = () => Math.max(0, Math.ceil((S.g.fin - maintenant()) / 1000)), part = () => Math.min(1, Math.max(0, (maintenant() - S.g.debut) / (S.g.fin - S.g.debut)));
const nomDe = u => esc((S.g.P[u] || pl()[u] || {}).name || "?");
const monMot = (l = S.l) => dire(S.g.mot, l), deuxLangues = () => langues(pl()).length > 1;
const autreMot = () => { const a = monMot("fr"), b = monMot("nl"); return deuxLangues() && a !== b ? (S.l === "nl" ? a : b) : ""; };
const masque = l => { const t = trous(monMot(l), dk(S.g), part()); let h = "", m = ""; for (const c of t) { if (c === " ") { h += `<span class="m">${m}</span>`; m = ""; } else m += `<i${c === "_" ? ' class="v"' : ""}>${c === "_" ? "" : esc(c)}</i>`; } return h + `<span class="m">${m}</span>`; };
const scores = (max, gains) => { const g = S.g, ok = trouves(), l = classement(g).filter(u => pl()[u] || g.phase === "fin"); return l.slice(0, max || 99).map(u => `<li class="${ok[u] && g.phase === "dessin" ? "ok" : ""}">${av(g.P[u] || {})}<span class="n">${nomDe(u)}${u === uid && !S.tv ? L(" (toi)", " (jij)") : ""}${u === g.dess && g.phase !== "fin" ? `<small>${L("dessine", "tekent")}</small>` : ok[u] && g.phase === "dessin" ? `<small>${L("a trouvé", "geraden")}</small>` : ""}</span>${gains && g.gains[u] ? `<span class="gain">+${g.gains[u]}</span>` : ""}<b class="tot">${g.scores[u]}</b></li>`).join(""); };
const essais = n => { const ok = trouves(), r = sous("r"), l = Object.keys(r).map(k => ({ t: parseInt(k, 36) || 0, ...r[k] })).concat(Object.keys(ok).map(u => ({ t: ok[u], u, ok: 1 }))).sort((a, b) => a.t - b.t); return l.slice(-n).map(x => x.ok ? `<li class="ok"><b>${nomDe(x.u)}</b> ${L("a trouvé !", "heeft het geraden!")}</li>` : `<li><b>${nomDe(x.u)}</b> ${esc(x.m)}</li>`).join(""); };
const TITREN = n => ({ facile: L("Facile", "Makkelijk"), moyen: L("Moyen, points x1,25", "Gemiddeld, punten x1,25"), difficile: L("Difficile, points x1,5", "Moeilijk, punten x1,5") }[n]);

function jeu() {
  const g = S.g, moi = dessinateur(), h = hote(), k = [S.ph, moi, h, !!S.room.tele, !!S.ici, S.l, langues(pl()).join("")].join();
  if (jeu.vu === k && $("#menu")) return maj(); jeu.vu = k;
  const haut = t => `<div class="haut"><span>${t}</span><b class="temps" role="timer"></b><button id="menu">Menu</button></div>`, manche = `${L("Tour", "Ronde")} ${g.tour} ${L("sur", "van")} ${g.tours}`;
  if (g.phase === "choix") {
    app.innerHTML = haut(manche) + (moi ? `<h1>${L("À toi de dessiner","Jij mag tekenen")}</h1><p class="sous">${L("Choisis ton mot. Les autres ne le voient pas.","Kies je woord. De anderen zien het niet.")}</p>${g.mots.map((m, i) => `<button class="motc" data-i="${i}"><b>${esc(dire(m, S.l))}</b><small>${TITREN(NIVEAUX[i])}</small></button>`).join("")}` : `<h1>${nomDe(g.dess)} ${L("choisit son mot", "kiest een woord")}</h1><p class="sous">${L("Prépare-toi à deviner.","Maak je klaar om te raden.")}</p>`) + `<section class="carte"><h2>Scores</h2><ol class="scores">${scores()}</ol></section>`;
    app.querySelectorAll("[data-i]").forEach(b => b.onclick = () => { app.querySelectorAll("[data-i]").forEach(x => { x.disabled = true; }); db("PUT", `${S.code}/c/${dk(g)}`, { i: +b.dataset.i }).catch(() => { rate(); jeu.vu = ""; rendre(); }); });
  } else if (g.phase === "dessin" && moi) {
    app.innerHTML = haut(`<strong class="monmot">${esc(monMot())}</strong>`) + `<div class="zone"><canvas aria-label="Ta feuille"></canvas></div><ul class="essais une"></ul>
    <div class="outils"><div class="encres" role="group" aria-label="Couleur">${ENCRE.map((c, i) => `<button class="encre${i === 13 ? " gomme" : ""}" data-c="${i}" style="--c:${c}" aria-label="${NOMC[i].split("/")[S.l === "nl" ? 1 : 0]}" aria-pressed="${toile.coul === i}">${i === 13 ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15.500 13.500 6l6 6L12 19.500H8z M9.500 10l6 6"/></svg>` : ""}</button>`).join("")}</div>
    <div class="rang"><div class="tailles" role="group" aria-label="Épaisseur">${TAILLES.map((t, i) => `<button class="taille" data-t="${i}" aria-label="Épaisseur ${i + 1}" aria-pressed="${toile.taille === i}"><i style="width:${[6, 11, 18, 27][i]}px"></i></button>`).join("")}</div><button class="outil" id="ann">${L("Annuler","Ongedaan")}</button><button class="outil" id="eff">${L("Effacer","Wissen")}</button></div></div>`;
    const c = $("canvas"); toile.poser(c); toile.brancher(c); const pr = () => { app.querySelectorAll("[data-c]").forEach(b => b.setAttribute("aria-pressed", +b.dataset.c === toile.coul)); app.querySelectorAll("[data-t]").forEach(b => b.setAttribute("aria-pressed", +b.dataset.t === toile.taille)); };
    app.querySelectorAll("[data-c]").forEach(b => b.onclick = () => { toile.coul = +b.dataset.c; pr(); }); app.querySelectorAll("[data-t]").forEach(b => b.onclick = () => { toile.taille = +b.dataset.t; pr(); });
    $("#ann").onclick = () => toile.annuler(); let sur = 0; $("#eff").onclick = e => { if (Date.now() - sur < 2500) { toile.effacer(); sur = 0; e.target.textContent = L("Effacer", "Wissen"); } else { sur = Date.now(); e.target.textContent = L("Sûr ?", "Zeker?"); setTimeout(() => { e.target.textContent = L("Effacer", "Wissen"); }, 2500); } };
  } else if (g.phase === "dessin") {
    const m = document.body.classList.contains("manette");
    app.innerHTML = haut(`${nomDe(g.dess)} ${L("dessine", "tekent")}`) + `<p class="masque" aria-label="Mot à trouver"></p>${m ? `<p class="sous centre">${L("Regarde la télé et tape ta réponse.","Kijk naar de tv en typ je antwoord.")}</p>` : `<div class="zone"><canvas aria-label="Le dessin"></canvas></div>`}<ul class="essais"></ul><p class="bravo" hidden></p>
    <form id="dev" class="duo"><input type="text" id="rep" maxlength="70" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="send" ${L("placeholder=\"Ta réponse\" aria-label=\"Ta réponse\"","placeholder=\"Jouw antwoord\" aria-label=\"Jouw antwoord\"")}><button class="btn">OK</button></form>`;
    if (!m) toile.poser($("canvas")); else toile.fin();
    $("#dev").onsubmit = e => { e.preventDefault(); const i = $("#rep"), v = i.value.trim(); if (!v || trouves()[uid]) return; i.value = ""; i.focus({ preventScroll: true }); const j = juger(g.mot, v);
      if (j === 2) { db("PUT", `${S.code}/ok/${dk(g)}/${uid}`, TS).catch(rate); toast(L("Trouvé !", "Geraden!")); if (navigator.vibrate) navigator.vibrate([40, 40, 80]); }
      else if (j === 1) toast(L(`« ${v} » : presque !`, `“${v}”: bijna!`)); else db("PUT", `${S.code}/r/${dk(g)}/${Math.round(maintenant()).toString(36)}`, { u: uid, m: v }).catch(rate); };
  } else if (g.phase === "mot") {
    app.innerHTML = haut(manche) + `<div class="info"><p class="sous">${L("C'était","Het was")}</p><h1 class="lemot">${esc(monMot())}</h1>${autreMot() ? `<p class="sous">${esc(autreMot())}</p>` : ""}</div><div class="zone petite"><canvas aria-label="Le dessin de ${nomDe(g.dess)}"></canvas></div><section class="carte"><h2>${Object.keys(g.gains).length ? "Scores" : L("Personne n'a trouvé", "Niemand heeft het geraden")}</h2><ol class="scores">${scores(0, true)}</ol></section>`; toile.poser($("canvas"));
  } else {
    if (h) store.set("used", g.used); toile.fin(); const c = classement(g), ex = c.filter(u => g.scores[u] === g.scores[c[0]]).length > 1, n = Object.keys(pl()).length;
    app.innerHTML = haut(L("Fin de partie", "Einde van het spel")) + `<h1>${ex ? L("Égalité !", "Gelijkspel!") : c[0] === uid ? L("Tu gagnes la partie !", "Jij wint het spel!") : `${nomDe(c[0])} ${L("gagne la partie", "wint het spel")}`}</h1><section class="carte"><h2>${L("Classement","Klassement")}</h2><ol class="scores">${scores()}</ol></section>${h ? `<button class="btn" id="re" ${n < MIN ? "disabled" : ""}>${L("Rejouer","Opnieuw spelen")}</button><button class="btn vide" id="sal">${L("Changer les réglages","Instellingen wijzigen")}</button>` : `<p class="sous centre">${nomHote()} ${L("peut relancer une partie.", "kan een nieuw spel starten.")}</p>`}`;
    if ($("#re")) $("#re").onclick = e => { e.target.disabled = true; lancer(); }; if ($("#sal")) $("#sal").onclick = () => db("PATCH", S.code, { g: null, d: null, r: null, ok: null, c: null }).catch(rate);
  }
  $("#menu").onclick = menu; maj();
}
const ecrire = (e, h) => { if (e && e.dataset.h !== h) { e.dataset.h = h; e.innerHTML = h; } };
function maj() {
  const g = S.g; if (!g) return; const t = $(".temps"); if (t) { const s = g.phase === "fin" ? "" : reste(); if (t.textContent !== String(s)) t.textContent = s; t.classList.toggle("vite", g.phase === "dessin" && s <= 10); }
  if (g.phase !== "dessin") return; app.querySelectorAll(".masque").forEach(e => { const l = e.dataset.m || S.l; ecrire(e, (S.tv && app.querySelectorAll(".masque").length > 1 ? `<small>${l.toUpperCase()}</small>` : "") + masque(l)); }); ecrire($(".essais"), essais(S.tv ? 8 : dessinateur() ? 1 : document.body.classList.contains("manette") ? 7 : 2)); if (S.tv) ecrire($(".tsc"), scores());
  const ok = !S.tv && trouves()[uid], f = $("#dev"), b = $(".bravo"); if (f && ok && !f.hidden) { f.hidden = true; b.hidden = false; document.activeElement && document.activeElement.blur(); b.textContent = L(`Trouvé ! C'était « ${monMot()} ».`, `Geraden! Het was “${monMot()}”.`) + (autreMot() ? ` (${autreMot()})` : ""); cadrer(); }
}
setInterval(() => { if (S.g) maj(); }, 250);

/* ---------- mode salon : l'écran de la télé ---------- */
const ADRESSE = location.host + location.pathname.replace(/(index\.html)?$/, "").replace(/\/$/, "");
function aideTele() {
  dlg.dataset.jeu = ""; dlg.innerHTML = `<h2>${L("Le dessin sur la télé","De tekening op tv")}</h2><p>${L("1. Ouvre le navigateur internet de ta télé.","1. Open de internetbrowser van je tv.")}</p><p>${L("2. Tape l'adresse ","2. Typ het adres ")}<b>${esc(ADRESSE)}</b></p><p>${L("3. Choisis « Mode salon », puis entre le code ","3. Kies “Woonkamermodus” en voer deze code in: ")}<b>${S.code}</b>.</p><p>${L("Ne partage pas l'écran de ton téléphone : tout le monde verrait ton mot.","Deel het scherm van je telefoon niet: dan ziet iedereen je woord.")}</p><button class="btn">${L("Fermer","Sluiten")}</button>`;
  dlg.onclick = null; $(".btn", dlg).onclick = () => dlg.close(); dlg.showModal();
}
function accueilTele() {
  document.body.classList.remove("jeu"); document.body.classList.add("tele");
  app.innerHTML = `<div class="taccueil">${LOGO}${choixLangue()}<p class="sous centre">${L("Le dessin s'affiche ici. Chacun dessine et devine sur son téléphone.","De tekening verschijnt hier. Iedereen tekent en raadt op zijn eigen telefoon.")}</p>
  <button class="btn" id="tnew">${L("Nouvelle partie","Nieuw spel")}</button><form id="tf" class="duo"><input type="text" class="code" id="tcode" maxlength="4" autocomplete="off" spellcheck="false" aria-label="Code d'une partie déjà créée" placeholder="CODE"><button class="btn vide" id="tjoin">${L("Afficher cette partie","Dit spel tonen")}</button></form>
  <p class="terr" id="terr" role="alert"></p><button class="lien" id="tret">${L("Jouer sur cet appareil","Op dit toestel spelen")}</button></div>`;
  const go = async (b, c) => { b.disabled = true; $("#terr").textContent = ""; const d = document.documentElement; if (d.requestFullscreen) d.requestFullscreen().catch(() => {});
    try { await ouvrirTele(c); } catch (e) { b.disabled = false; if ($("#terr")) $("#terr").textContent = /^(Aucune|Geen)/.test(e.message) ? e.message : L("Connexion impossible. Vérifie le réseau de la télé.", "Geen verbinding. Controleer het netwerk van de tv."); } };
  brancherLangue(app, accueilTele); $("#tnew").onclick = e => go(e.target, null); $("#tret").onclick = () => { document.body.classList.remove("tele"); accueil(); };
  $("#tf").onsubmit = e => { e.preventDefault(); const c = $("#tcode").value.toUpperCase().trim(); if (!/^[A-Z]{4}$/.test(c)) { $("#terr").textContent = L("Le code fait 4 lettres.", "De code heeft 4 letters."); return; } go($("#tjoin"), c); };
  if (TELE) $("#tnew").focus();
}
function tele() {
  const g = S.g, P = pl(), coin = `<div class="tcoin"><span>${S.code}</span><button id="tq">${L("Quitter","Afsluiten")}</button></div>`, k = g ? [S.ph, S.l, langues(P).join("")].join() : "";
  if (!g) {
    tele.vu = ""; toile.fin(); const l = parArrivee(P); let q = ""; try { const c = qrcode(0, "M"); c.addData(lien()); c.make(); q = c.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); } catch (e) {}
    app.innerHTML = `${coin}<div class="tsalon"><div class="tqr">${q}</div><div><h1>${L("Scanne pour jouer","Scan om mee te spelen")}</h1><p class="sous">${L("Avec l'appareil photo de ton téléphone, ou sur", "Met de camera van je telefoon, of op")} ${esc(ADRESSE)} ${L("avec le code", "met de code")}</p><p class="tcode">${S.code}</p>
    <ul class="tliste">${l.map(u => `<li>${av(P[u])}<b>${esc(P[u].name)}</b></li>`).join("")}</ul><p class="sous">${l.length < MIN ? (l.length ? L("Il manque au moins un joueur.", "Er ontbreekt minstens één speler.") : L("On attend les joueurs.", "We wachten op de spelers.")) : `${esc((P[S.room.meta.host] || P[l[0]]).name)} ${L("lance la partie depuis son téléphone.", "start het spel op zijn telefoon.")}`}</p></div></div>`;
  } else {
    if (tele.vu === k && $("#tq")) return maj(); tele.vu = k; const c = classement(g), dessin = g.phase === "dessin" || g.phase === "mot";
    app.innerHTML = `${coin}<div class="tjeu${dessin ? "" : " seul"}">${dessin ? `<canvas class="tfeuille"></canvas>` : ""}<div class="tcote"><p class="sous">${g.phase === "fin" ? L("Fin de partie", "Einde van het spel") : `${L("Tour", "Ronde")} ${g.tour} ${L("sur", "van")} ${g.tours}`}</p>
    <h1>${g.phase === "choix" ? `${nomDe(g.dess)} ${L("choisit son mot", "kiest een woord")}` : g.phase === "dessin" ? `${nomDe(g.dess)} ${L("dessine", "tekent")}` : g.phase === "mot" ? esc(langues(pl()).map(l => monMot(l)).filter((m, i, a) => a.indexOf(m) === i).join(" / ")) : `${nomDe(c[0])} ${L("gagne la partie", "wint het spel")}`}</h1>
    ${g.phase === "dessin" ? `<div class="tligne"><b class="temps"></b><div class="masques">${langues(pl()).map(l => `<p class="masque" data-m="${l}"></p>`).join("")}</div></div>` : ""}<ol class="scores tsc">${scores(0, g.phase === "mot")}</ol>${g.phase === "dessin" ? `<ul class="essais"></ul>` : ""}</div></div>`;
    if (dessin) toile.poser($("canvas")); else toile.fin(); maj();
  }
  $("#tq").onclick = quitterTele;
}

/* ---------- départ ---------- */
(async () => {
  accueil(); if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  const inv = new URLSearchParams(location.search).get("c"), code = store.get("salle", null), tv = store.get("tele", null);
  if (TELE && !inv) accueilTele();
  if (tv && FB.apiKey && !inv) { try { await ouvrirTele(tv); } catch (e) { store.del("tele"); } return; }
  if (code && FB.apiKey && (!inv || inv.toUpperCase() === code)) { try { await auth(); const p = await db("GET", `${code}/players/${uid}`); if (p) entrer(code); else store.del("salle"); } catch (e) {} }
})();
