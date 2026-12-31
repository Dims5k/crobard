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
  if (!S.room || !S.room.meta) return sortie("La partie est terminée.");
  if (!S.tv && !pl()[uid]) return sortie("Tu n'es plus dans la partie.");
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
const rate = () => toast("Pas de connexion. Réessaie.");
function sortie(msg) { fermer(); clearTimeout(relais); S.code = S.room = S.g = null; S.ph = ""; S.tv = false; toile.fin(); store.del("salle"); store.del("tele"); document.body.classList.remove("tele", "jeu", "manette"); if (dlg.open) dlg.close(); if (msg) toast(msg); accueil(); }

/* ---------- le dessin ----------
   Un trait est envoyé par petits bouts, pendant qu'on dessine : "trait|couleur|taille|x,y x,y…", coordonnées de 0 à 999. */
const ENCRE = ["#131F38", "#7C8699", "#E2282E", "#FF7A1A", "#FFC91F", "#7BC62D", "#12803C", "#2BB8E6", "#1F4FD8", "#7A35C9", "#F564A9", "#8A4B22", "#F6C79B", "#FFFFFF"];
const NOMC = ["noir", "gris", "rouge", "orange", "jaune", "vert clair", "vert foncé", "bleu clair", "bleu", "violet", "rose", "marron", "beige", "gomme"], TAILLES = [6, 14, 30, 64];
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
  await db("PUT", code, { meta: { host: uid, t: TS }, players: { [uid]: { name: nom, av: Math.floor(Math.random() * 12), t: TS } } });
  store.set("mienne", code); entrer(code);
}
async function rejoindre(nom, code) {
  await auth(); const r = await db("GET", code); if (!r || !r.meta) throw new Error("Aucune partie avec ce code.");
  const p = r.players || {}, sansHote = !r.meta.host || (r.meta.host !== uid && !p[r.meta.host]);
  if (!p[uid]) {
    if (Object.keys(p).length >= MAX) throw new Error("La partie est complète (10 joueurs).");
    if (Object.values(p).some(x => x.name.toLowerCase() === nom.toLowerCase())) throw new Error("Ce prénom est déjà pris dans la partie.");
    const pris = Object.values(p).map(x => x.av); let a = 0; while (pris.includes(a)) a++;
    await db("PUT", `${code}/players/${uid}`, { name: nom, av: a, t: TS });
    if (sansHote) await db("PUT", code + "/meta/host", uid); /* partie ouverte par la télé : le premier arrivé lance */
  } entrer(code);
}
function entrer(code) { S.code = code; S.ph = ""; store.set("salle", code); horloge(code); history.replaceState(null, "", location.pathname); app.innerHTML = `<p class="sous">Connexion à la partie…</p>`; ecouter(code); }
/* mode salon : la télé n'est pas un joueur, elle ne montre que la table */
async function ouvrirTele(code) {
  await auth();
  if (code) { const r = await db("GET", code + "/meta"); if (!r) throw new Error("Aucune partie avec ce code."); await db("PUT", code + "/tele", true); }
  else {
    for (let i = 0; i < 6; i++) { code = nouveauCode(); if (!(await db("GET", code + "/meta"))) break; }
    const old = store.get("mienneTele", null); if (old) db("DELETE", old).catch(() => {});
    await db("PUT", code, { meta: { t: TS }, tele: true }); store.set("mienneTele", code);
  }
  S.tv = true; S.code = code; S.ph = ""; store.set("tele", code); document.body.classList.add("tele"); app.innerHTML = `<p class="sous">Connexion…</p>`; horloge(code); ecouter(code); veille();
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
  app.innerHTML = `${LOGO}<p class="sous centre">Un dessine, les autres devinent. Le plus rapide marque le plus.</p>
  ${FB.apiKey ? "" : `<div class="carte"><h2>Base en ligne à brancher</h2><p>Remplis config.js avec les deux valeurs de Firebase, en suivant le README.</p></div>`}
  <form class="carte" id="f"><label>Ton prénom<input type="text" id="nom" maxlength="16" autocomplete="given-name" value="${esc(store.get("nom", ""))}"></label>
  ${inv ? `<button class="btn" id="join">Rejoindre la partie ${inv}</button>` : `<button type="button" class="btn" id="new">Créer une partie</button>
  <label>Code de la partie<span class="duo"><input type="text" class="code" id="code" maxlength="4" autocomplete="off" autocapitalize="characters" spellcheck="false"><button class="btn sec" id="join">Rejoindre</button></span></label>`}
  <p class="err" id="err" role="alert"></p></form>
  ${inv ? `<button class="lien" id="autre">Créer ma propre partie</button>` : ""}<button class="lien" id="tele">Mode salon : le dessin sur la télé</button><button class="lien" id="aide">Comment on joue</button>`;
  $("#aide").onclick = regles; $("#tele").onclick = accueilTele;
  const go = async (b, fn) => { const nom = $("#nom").value.trim(), err = $("#err"); err.textContent = ""; if (!nom) { err.textContent = "Écris ton prénom."; $("#nom").focus(); return; }
    store.set("nom", nom); b.disabled = true; try { await fn(nom); } catch (e) { b.disabled = false; err.textContent = /^(auth|db) |fetch|Load failed|NetworkError/i.test(e.message) ? "Connexion impossible. Vérifie ton réseau et réessaie." : e.message; } };
  if ($("#new")) $("#new").onclick = e => go(e.target, creer);
  if ($("#autre")) $("#autre").onclick = () => { history.replaceState(null, "", location.pathname); accueil(); };
  $("#f").onsubmit = e => { e.preventDefault(); const c = inv || $("#code").value.toUpperCase().trim(); if (!/^[A-Z]{4}$/.test(c)) { $("#err").textContent = "Le code fait 4 lettres."; return; } go($("#join"), n => rejoindre(n, c)); };
}
function regles() {
  dlg.dataset.jeu = "";
  dlg.innerHTML = `<h2>Comment on joue</h2><p>À tour de rôle, un joueur choisit un mot parmi trois et le dessine. Les autres le voient apparaître en direct et tapent leurs réponses.</p>
  <p>Plus tu trouves vite, plus tu marques : de 100 à 20 points. Le dessinateur gagne d'autant plus que les autres trouvent vite.</p>
  <p><b>Mot moyen :</b> points x1,25. <b>Mot difficile :</b> points x1,5.</p>
  <p>Les accents, les majuscules et « le, la, un » ne comptent pas. Si tu es tout près, le jeu te dit « Presque ! ».</p><p>À la moitié du temps, des lettres apparaissent.</p>
  <p><b>Interdit au dessinateur :</b> écrire des lettres ou des chiffres, parler et mimer.</p><button class="btn">Fermer</button>`;
  dlg.onclick = null; $(".btn", dlg).onclick = () => dlg.close(); dlg.showModal(); dlg.scrollTop = 0;
}
function menu() {
  const l = Object.keys(pl()), h = hote(); dlg.dataset.jeu = "";
  dlg.innerHTML = `<h2>Partie ${S.code}</h2><ul class="liste">${l.map(u => `<li>${av(pl()[u])}<span class="n">${esc(pl()[u].name)}${u === uid ? " (toi)" : ""}</span>${S.room.meta.host === u ? `<span class="note">hôte</span>` : h ? `<button class="puce" data-k="${esc(u)}">Retirer</button>` : ""}</li>`).join("")}</ul>
  <button class="btn sec" data-a="r">Comment on joue</button><button class="btn vide" data-a="t">${S.room.tele ? (S.ici ? "Garder le dessin sur la télé seulement" : "Voir aussi le dessin ici") : "Mettre le dessin sur la télé"}</button>${h ? "" : `<button class="btn vide" data-a="h">Devenir l'hôte</button><p class="sous">À utiliser si l'hôte n'est plus là.</p>`}
  <button class="btn vide" data-a="q">Quitter la partie</button><button class="btn" data-a="f">Fermer</button>`;
  dlg.onclick = e => { const k = e.target.dataset.k, a = e.target.dataset.a; if (k) { dlg.close(); db("DELETE", `${S.code}/players/${k}`).catch(rate); } if (!a) return; dlg.close(); dlg.onclick = null; if (a === "r") regles(); if (a === "t") { if (S.room.tele) { S.ici = !S.ici; rendre(); } else aideTele(); } if (a === "h") db("PUT", S.code + "/meta/host", uid).catch(rate); if (a === "q") quitter(); };
  dlg.showModal();
}
const nomHote = () => esc((pl()[S.room.meta.host] || {}).name || "L'hôte");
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
  app.innerHTML = `<div class="haut"><span>Salle d'attente</span><button id="menu">Menu</button></div>
  <section class="carte"><p class="codeg" aria-label="Code ${[...S.code].join(" ")}">${S.code}</p><div class="qr">${q}</div><button class="btn sec" id="part">Inviter par lien</button>${S.room.tele ? `<p class="sous centre">Le dessin s'affiche sur la télé.</p>` : `<button class="lien" id="surtele">Mettre le dessin sur la télé</button>`}</section>
  <section class="carte"><h2>${n} joueur${n > 1 ? "s" : ""} sur ${MAX}</h2><ul class="liste">${l.map(u => `<li>${av(P[u])}<span class="n">${esc(P[u].name)}${u === uid ? " (toi)" : ""}</span>${S.room.meta.host === u ? `<span class="note">hôte</span>` : ""}</li>`).join("")}</ul></section>
  ${h ? `<section class="carte"><h2>Dessins par joueur</h2>${choix("tours", [1, 2, 3], v => v)}<h2>Temps pour dessiner</h2>${choix("duree", [60, 80, 120], v => v + " s")}</section><button class="btn" id="go" ${n < MIN ? "disabled" : ""}>${n < MIN ? "Il manque un joueur" : "Commencer"}</button>` : `<p class="sous centre">${nomHote()} lance la partie quand tout le monde est là.</p>`}`;
  $("#menu").onclick = menu; if ($("#surtele")) $("#surtele").onclick = aideTele;
  $("#part").onclick = async () => { try { if (navigator.share) await navigator.share({ title: "Crobard", text: `Rejoins ma partie de Crobard, code ${S.code}`, url: lien() }); else { await navigator.clipboard.writeText(lien()); toast("Lien copié"); } } catch (e) {} };
  if (!h) return; $("#go").onclick = e => { e.target.disabled = true; lancer(); };
  app.querySelectorAll("[data-r]").forEach(b => b.onclick = () => { const x = { ...r, [b.dataset.r]: +b.dataset.v }; S.room.set = JSON.stringify(x); store.set("regl", x); rendre(); db("PUT", S.code + "/set", S.room.set).catch(rate); });
}
async function lancer() {
  const u = (S.g && S.g.used) || store.get("used", []), g = commencer(pl(), regl(), u, maintenant());
  try { await db("PATCH", S.code, { g: JSON.stringify(g), d: null, r: null, ok: null, c: null }); } catch (e) { rate(); rendre(); }
}
const reste = () => Math.max(0, Math.ceil((S.g.fin - maintenant()) / 1000)), part = () => Math.min(1, Math.max(0, (maintenant() - S.g.debut) / (S.g.fin - S.g.debut)));
const nomDe = u => esc((S.g.P[u] || pl()[u] || {}).name || "?");
const masque = () => { const t = trous(S.g.mot, dk(S.g), part()); let h = "", m = ""; for (const c of t) { if (c === " ") { h += `<span class="m">${m}</span>`; m = ""; } else m += `<i${c === "_" ? ' class="v"' : ""}>${c === "_" ? "" : esc(c)}</i>`; } return h + `<span class="m">${m}</span>`; };
const scores = (max, gains) => { const g = S.g, ok = trouves(), l = classement(g).filter(u => pl()[u] || g.phase === "fin"); return l.slice(0, max || 99).map(u => `<li class="${ok[u] && g.phase === "dessin" ? "ok" : ""}">${av(g.P[u] || {})}<span class="n">${nomDe(u)}${u === uid && !S.tv ? " (toi)" : ""}${u === g.dess && g.phase !== "fin" ? `<small>dessine</small>` : ok[u] && g.phase === "dessin" ? `<small>a trouvé</small>` : ""}</span>${gains && g.gains[u] ? `<span class="gain">+${g.gains[u]}</span>` : ""}<b class="tot">${g.scores[u]}</b></li>`).join(""); };
const essais = n => { const ok = trouves(), r = sous("r"), l = Object.keys(r).map(k => ({ t: parseInt(k, 36) || 0, ...r[k] })).concat(Object.keys(ok).map(u => ({ t: ok[u], u, ok: 1 }))).sort((a, b) => a.t - b.t); return l.slice(-n).map(x => x.ok ? `<li class="ok"><b>${nomDe(x.u)}</b> a trouvé !</li>` : `<li><b>${nomDe(x.u)}</b> ${esc(x.m)}</li>`).join(""); };
const TITREN = { facile: "Facile", moyen: "Moyen, points x1,25", difficile: "Difficile, points x1,5" };

function jeu() {
  const g = S.g, moi = dessinateur(), h = hote(), k = [S.ph, moi, h, !!S.room.tele, !!S.ici].join();
  if (jeu.vu === k && $("#menu")) return maj(); jeu.vu = k;
  const haut = t => `<div class="haut"><span>${t}</span><b class="temps" role="timer"></b><button id="menu">Menu</button></div>`, manche = `Tour ${g.tour} sur ${g.tours}`;
  if (g.phase === "choix") {
    app.innerHTML = haut(manche) + (moi ? `<h1>À toi de dessiner</h1><p class="sous">Choisis ton mot. Les autres ne le voient pas.</p>${g.mots.map((m, i) => `<button class="motc" data-i="${i}"><b>${esc(m)}</b><small>${TITREN[NIVEAUX[i]]}</small></button>`).join("")}` : `<h1>${nomDe(g.dess)} choisit son mot</h1><p class="sous">Prépare-toi à deviner.</p>`) + `<section class="carte"><h2>Scores</h2><ol class="scores">${scores()}</ol></section>`;
    app.querySelectorAll("[data-i]").forEach(b => b.onclick = () => { app.querySelectorAll("[data-i]").forEach(x => { x.disabled = true; }); db("PUT", `${S.code}/c/${dk(g)}`, { i: +b.dataset.i }).catch(() => { rate(); jeu.vu = ""; rendre(); }); });
  } else if (g.phase === "dessin" && moi) {
    app.innerHTML = haut(`<strong class="monmot">${esc(g.mot)}</strong>`) + `<div class="zone"><canvas aria-label="Ta feuille"></canvas></div><ul class="essais une"></ul>
    <div class="outils"><div class="encres" role="group" aria-label="Couleur">${ENCRE.map((c, i) => `<button class="encre${i === 13 ? " gomme" : ""}" data-c="${i}" style="--c:${c}" aria-label="${NOMC[i]}" aria-pressed="${toile.coul === i}">${i === 13 ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15.500 13.500 6l6 6L12 19.500H8z M9.500 10l6 6"/></svg>` : ""}</button>`).join("")}</div>
    <div class="rang"><div class="tailles" role="group" aria-label="Épaisseur">${TAILLES.map((t, i) => `<button class="taille" data-t="${i}" aria-label="Épaisseur ${i + 1}" aria-pressed="${toile.taille === i}"><i style="width:${[6, 11, 18, 27][i]}px"></i></button>`).join("")}</div><button class="outil" id="ann">Annuler</button><button class="outil" id="eff">Effacer</button></div></div>`;
    const c = $("canvas"); toile.poser(c); toile.brancher(c); const pr = () => { app.querySelectorAll("[data-c]").forEach(b => b.setAttribute("aria-pressed", +b.dataset.c === toile.coul)); app.querySelectorAll("[data-t]").forEach(b => b.setAttribute("aria-pressed", +b.dataset.t === toile.taille)); };
    app.querySelectorAll("[data-c]").forEach(b => b.onclick = () => { toile.coul = +b.dataset.c; pr(); }); app.querySelectorAll("[data-t]").forEach(b => b.onclick = () => { toile.taille = +b.dataset.t; pr(); });
    $("#ann").onclick = () => toile.annuler(); let sur = 0; $("#eff").onclick = e => { if (Date.now() - sur < 2500) { toile.effacer(); sur = 0; e.target.textContent = "Effacer"; } else { sur = Date.now(); e.target.textContent = "Sûr ?"; setTimeout(() => { e.target.textContent = "Effacer"; }, 2500); } };
  } else if (g.phase === "dessin") {
    const m = document.body.classList.contains("manette");
    app.innerHTML = haut(`${nomDe(g.dess)} dessine`) + `<p class="masque" aria-label="Mot à trouver"></p>${m ? `<p class="sous centre">Regarde la télé et tape ta réponse.</p>` : `<div class="zone"><canvas aria-label="Le dessin"></canvas></div>`}<ul class="essais"></ul><p class="bravo" hidden></p>
    <form id="dev" class="duo"><input type="text" id="rep" maxlength="50" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="send" placeholder="Ta réponse" aria-label="Ta réponse"><button class="btn">OK</button></form>`;
    if (!m) toile.poser($("canvas")); else toile.fin();
    $("#dev").onsubmit = e => { e.preventDefault(); const i = $("#rep"), v = i.value.trim(); if (!v || trouves()[uid]) return; i.value = ""; i.focus({ preventScroll: true }); const j = juger(g.mot, v);
      if (j === 2) { db("PUT", `${S.code}/ok/${dk(g)}/${uid}`, TS).catch(rate); toast("Trouvé !"); if (navigator.vibrate) navigator.vibrate([40, 40, 80]); }
      else if (j === 1) toast(`« ${v} » : presque !`); else db("PUT", `${S.code}/r/${dk(g)}/${Math.round(maintenant()).toString(36)}`, { u: uid, m: v }).catch(rate); };
  } else if (g.phase === "mot") {
    app.innerHTML = haut(manche) + `<div class="info"><p class="sous">C'était</p><h1 class="lemot">${esc(g.mot)}</h1></div><div class="zone petite"><canvas aria-label="Le dessin de ${nomDe(g.dess)}"></canvas></div><section class="carte"><h2>${Object.keys(g.gains).length ? "Scores" : "Personne n'a trouvé"}</h2><ol class="scores">${scores(0, true)}</ol></section>`; toile.poser($("canvas"));
  } else {
    if (h) store.set("used", g.used); toile.fin(); const c = classement(g), ex = c.filter(u => g.scores[u] === g.scores[c[0]]).length > 1, n = Object.keys(pl()).length;
    app.innerHTML = haut("Fin de partie") + `<h1>${ex ? "Égalité !" : c[0] === uid ? "Tu gagnes la partie !" : `${nomDe(c[0])} gagne la partie`}</h1><section class="carte"><h2>Classement</h2><ol class="scores">${scores()}</ol></section>${h ? `<button class="btn" id="re" ${n < MIN ? "disabled" : ""}>Rejouer</button><button class="btn vide" id="sal">Changer les réglages</button>` : `<p class="sous centre">${nomHote()} peut relancer une partie.</p>`}`;
    if ($("#re")) $("#re").onclick = e => { e.target.disabled = true; lancer(); }; if ($("#sal")) $("#sal").onclick = () => db("PATCH", S.code, { g: null, d: null, r: null, ok: null, c: null }).catch(rate);
  }
  $("#menu").onclick = menu; maj();
}
const ecrire = (e, h) => { if (e && e.dataset.h !== h) { e.dataset.h = h; e.innerHTML = h; } };
function maj() {
  const g = S.g; if (!g) return; const t = $(".temps"); if (t) { const s = g.phase === "fin" ? "" : reste(); if (t.textContent !== String(s)) t.textContent = s; t.classList.toggle("vite", g.phase === "dessin" && s <= 10); }
  if (g.phase !== "dessin") return; ecrire($(".masque"), masque()); ecrire($(".essais"), essais(S.tv ? 8 : dessinateur() ? 1 : document.body.classList.contains("manette") ? 7 : 2)); if (S.tv) ecrire($(".tsc"), scores());
  const ok = !S.tv && trouves()[uid], f = $("#dev"), b = $(".bravo"); if (f && ok && !f.hidden) { f.hidden = true; b.hidden = false; document.activeElement && document.activeElement.blur(); b.textContent = `Trouvé ! C'était « ${g.mot} ».`; cadrer(); }
}
setInterval(() => { if (S.g) maj(); }, 250);

/* ---------- mode salon : l'écran de la télé ---------- */
const ADRESSE = location.host + location.pathname.replace(/(index\.html)?$/, "").replace(/\/$/, "");
function aideTele() {
  dlg.dataset.jeu = ""; dlg.innerHTML = `<h2>Le dessin sur la télé</h2><p>1. Ouvre le navigateur internet de ta télé.</p><p>2. Tape l'adresse <b>${esc(ADRESSE)}</b></p><p>3. Choisis « Mode salon », puis entre le code <b>${S.code}</b>.</p><p>Ne partage pas l'écran de ton téléphone : tout le monde verrait ton mot.</p><button class="btn">Fermer</button>`;
  dlg.onclick = null; $(".btn", dlg).onclick = () => dlg.close(); dlg.showModal();
}
function accueilTele() {
  document.body.classList.remove("jeu"); document.body.classList.add("tele");
  app.innerHTML = `<div class="taccueil">${LOGO}<p class="sous centre">Le dessin s'affiche ici. Chacun dessine et devine sur son téléphone.</p>
  <button class="btn" id="tnew">Nouvelle partie</button><form id="tf" class="duo"><input type="text" class="code" id="tcode" maxlength="4" autocomplete="off" spellcheck="false" aria-label="Code d'une partie déjà créée" placeholder="CODE"><button class="btn vide" id="tjoin">Afficher cette partie</button></form>
  <p class="terr" id="terr" role="alert"></p><button class="lien" id="tret">Jouer sur cet appareil</button></div>`;
  const go = async (b, c) => { b.disabled = true; $("#terr").textContent = ""; const d = document.documentElement; if (d.requestFullscreen) d.requestFullscreen().catch(() => {});
    try { await ouvrirTele(c); } catch (e) { b.disabled = false; if ($("#terr")) $("#terr").textContent = /^Aucune/.test(e.message) ? e.message : "Connexion impossible. Vérifie le réseau de la télé."; } };
  $("#tnew").onclick = e => go(e.target, null); $("#tret").onclick = () => { document.body.classList.remove("tele"); accueil(); };
  $("#tf").onsubmit = e => { e.preventDefault(); const c = $("#tcode").value.toUpperCase().trim(); if (!/^[A-Z]{4}$/.test(c)) { $("#terr").textContent = "Le code fait 4 lettres."; return; } go($("#tjoin"), c); };
  if (TELE) $("#tnew").focus();
}
function tele() {
  const g = S.g, P = pl(), coin = `<div class="tcoin"><span>${S.code}</span><button id="tq">Quitter</button></div>`, k = g ? S.ph : "";
  if (!g) {
    tele.vu = ""; toile.fin(); const l = parArrivee(P); let q = ""; try { const c = qrcode(0, "M"); c.addData(lien()); c.make(); q = c.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); } catch (e) {}
    app.innerHTML = `${coin}<div class="tsalon"><div class="tqr">${q}</div><div><h1>Scanne pour jouer</h1><p class="sous">Avec l'appareil photo de ton téléphone, ou sur ${esc(ADRESSE)} avec le code</p><p class="tcode">${S.code}</p>
    <ul class="tliste">${l.map(u => `<li>${av(P[u])}<b>${esc(P[u].name)}</b></li>`).join("")}</ul><p class="sous">${l.length < MIN ? (l.length ? "Il manque au moins un joueur." : "On attend les joueurs.") : `${esc((P[S.room.meta.host] || P[l[0]]).name)} lance la partie depuis son téléphone.`}</p></div></div>`;
  } else {
    if (tele.vu === k && $("#tq")) return maj(); tele.vu = k; const c = classement(g), dessin = g.phase === "dessin" || g.phase === "mot";
    app.innerHTML = `${coin}<div class="tjeu${dessin ? "" : " seul"}">${dessin ? `<canvas class="tfeuille"></canvas>` : ""}<div class="tcote"><p class="sous">${g.phase === "fin" ? "Fin de partie" : `Tour ${g.tour} sur ${g.tours}`}</p>
    <h1>${g.phase === "choix" ? `${nomDe(g.dess)} choisit son mot` : g.phase === "dessin" ? `${nomDe(g.dess)} dessine` : g.phase === "mot" ? esc(g.mot) : `${nomDe(c[0])} gagne la partie`}</h1>
    ${g.phase === "dessin" ? `<div class="tligne"><b class="temps"></b><p class="masque"></p></div>` : ""}<ol class="scores tsc">${scores(0, g.phase === "mot")}</ol>${g.phase === "dessin" ? `<ul class="essais"></ul>` : ""}</div></div>`;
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
