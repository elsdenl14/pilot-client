/* Espace client Pilot : compte client (e-mail + mot de passe, Supabase Auth) puis tableau de bord multi-entreprises.
   Aucune bibliothèque : appels REST directs. Toute valeur affichée passe par textContent. La session est gardée dans le
   navigateur (localStorage) tant que le client ne se déconnecte pas. */
(function () {
  "use strict";
  var CFG = window.PILOT_CLIENT || {}, KEY = "pilot-client-session";
  var $ = function (id) { return document.getElementById(id); };
  var base = (CFG.supabaseUrl || "").replace(/\/$/, "");
  var eur = function (n) { return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(Number(n) || 0); };
  var day = function (d) { if (!d) return ""; var x = new Date(String(d).slice(0, 10) + "T12:00:00"); return isNaN(x) ? "" : x.toLocaleDateString("fr-FR"); };
  var mode = "in", sess = null, filter = "all", data = [];

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function show(id) { ["stLoading", "stAuth", "stReset", "stError", "stDash"].forEach(function (s) { $(s).hidden = s !== id; }); $("who").hidden = id !== "stDash"; }
  function say(id, txt, bad) { var m = $(id); m.textContent = txt || ""; m.hidden = !txt; m.className = "msg" + (bad ? " bad" : ""); }
  function fail(title, msg, retry) { $("errTitle").textContent = title; $("errMsg").textContent = msg; $("errRetry").onclick = retry || function () { location.reload(); }; show("stError"); }

  /* ---------- session ---------- */
  function save(s) { sess = s; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* stockage indisponible : session limitée à cette page */ } }
  function clear() { sess = null; try { localStorage.removeItem(KEY); } catch (e) { /* ignoré */ } }
  function stored() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; } }
  function toSession(j) { return { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (Number(j.expires_in) || 3600) * 1000 - 30000, email: (j.user && j.user.email) || (sess && sess.email) || "" }; }
  function emailOf(tok) { try { var b = tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"); return JSON.parse(atob(b)).email || ""; } catch (e) { return ""; } }

  async function api(path, opt) {
    opt = opt || {};
    var h = { "Content-Type": "application/json", apikey: CFG.supabaseAnonKey };
    if (opt.token) h.Authorization = "Bearer " + opt.token;
    var r = await fetch(base + path, { method: opt.method || "POST", headers: h, body: opt.body ? JSON.stringify(opt.body) : undefined, cache: "no-store", referrerPolicy: "no-referrer" });
    var j = null; try { j = await r.json(); } catch (e) { /* corps vide */ }
    return { ok: r.ok, status: r.status, json: j };
  }
  function errText(r) {
    var m = String((r.json && (r.json.msg || r.json.message || r.json.error_description || r.json.error)) || "");
    if (/invalid login|invalid_credentials/i.test(m)) return "E-mail ou mot de passe incorrect.";
    if (/not confirmed/i.test(m)) return "Confirmez d'abord votre adresse e-mail (message envoyé à la création du compte).";
    if (/already|registered/i.test(m)) return "Un compte existe déjà avec cette adresse. Connectez-vous ou utilisez « Mot de passe oublié ».";
    if (/password/i.test(m) && /(short|least|weak|6|8)/i.test(m)) return "Mot de passe trop court ou trop simple (8 caractères minimum).";
    if (/rate|too many|over_email/i.test(m) || r.status === 429) return "Trop de tentatives. Patientez quelques minutes.";
    return "Opération impossible pour le moment. Réessayez dans un instant.";
  }
  async function ensureToken() {
    if (!sess) return "";
    if (Date.now() < sess.expires_at) return sess.access_token;
    var r = await api("/auth/v1/token?grant_type=refresh_token", { body: { refresh_token: sess.refresh_token } });
    if (!r.ok) { clear(); return ""; }
    save(toSession(r.json)); return sess.access_token;
  }

  /* ---------- connexion / création de compte ---------- */
  function setMode(m) {
    mode = m; $("tabIn").setAttribute("aria-selected", String(m === "in")); $("tabUp").setAttribute("aria-selected", String(m === "up"));
    $("authTitle").textContent = m === "in" ? "Connexion" : "Créer mon compte"; $("aSubmit").textContent = m === "in" ? "Me connecter" : "Créer mon compte";
    $("aPass").autocomplete = m === "in" ? "current-password" : "new-password"; $("aHint").hidden = m === "in"; $("forgotBtn").hidden = m !== "in"; say("aMsg", "");
  }
  async function submitAuth(ev) {
    ev.preventDefault(); say("aMsg", "");
    var mail = $("aMail").value.trim(), pass = $("aPass").value;
    if (!/^\S+@\S+\.\S+$/.test(mail)) return say("aMsg", "Saisissez une adresse e-mail valide.", true);
    if (pass.length < 8) return say("aMsg", "Le mot de passe doit contenir au moins 8 caractères.", true);
    $("aSubmit").disabled = true;
    try {
      if (mode === "in") {
        var r = await api("/auth/v1/token?grant_type=password", { body: { email: mail, password: pass } });
        if (!r.ok) return say("aMsg", errText(r), true);
        save(toSession(r.json)); await dashboard();
      } else {
        var u = await api("/auth/v1/signup?redirect_to=" + encodeURIComponent(location.origin + location.pathname), { body: { email: mail, password: pass } });
        if (!u.ok) return say("aMsg", errText(u), true);
        if (u.json && u.json.access_token) { save(toSession(u.json)); await dashboard(); }
        else say("aMsg", "Compte créé. Un e-mail de confirmation vient de vous être envoyé : cliquez sur le lien qu'il contient, puis connectez-vous.");
      }
    } catch (e) { say("aMsg", "Connexion impossible. Vérifiez votre connexion internet.", true); }
    finally { $("aSubmit").disabled = false; }
  }
  async function forgot() {
    var mail = $("aMail").value.trim(); if (!/^\S+@\S+\.\S+$/.test(mail)) return say("aMsg", "Saisissez d'abord votre adresse e-mail ci-dessus.", true);
    try { await api("/auth/v1/recover?redirect_to=" + encodeURIComponent(location.origin + location.pathname), { body: { email: mail } }); } catch (e) { /* message neutre ci-dessous */ }
    say("aMsg", "Si un compte existe avec cette adresse, un e-mail de réinitialisation vient d'être envoyé.");
  }
  async function submitReset(ev) {
    ev.preventDefault(); var p = $("rPass").value; if (p.length < 8) return say("rMsg", "Au moins 8 caractères.", true);
    var t = await ensureToken(); if (!t) return say("rMsg", "Le lien a expiré. Refaites une demande de réinitialisation.", true);
    var r = await api("/auth/v1/user", { method: "PUT", token: t, body: { password: p } });
    if (!r.ok) return say("rMsg", errText(r), true);
    await dashboard();
  }
  async function logout() {
    var t = sess && sess.access_token; clear(); data = [];
    if (t) { try { await api("/auth/v1/logout", { token: t }); } catch (e) { /* session locale déjà effacée */ } }
    $("aPass").value = ""; setMode("in"); show("stAuth");
  }

  /* ---------- tableau de bord ---------- */
  function chipFor(statut) {
    var s = String(statut || ""), c = "chip";
    if (/pay|accept|sign|termin|r[ée]gl/i.test(s)) c += " ok"; else if (/retard|refus|annul/i.test(s)) c += " dn"; else if (/attente|envoy|cours|partiel/i.test(s)) c += " wn";
    return el("span", c, s || "—");
  }
  function docUrl(lien) {
    if (!lien || !CFG.appUrl) return "";
    try { var u = new URL("p.html", CFG.appUrl); u.searchParams.set("t", lien); return /^https?:$/.test(u.protocol) ? u.href : ""; } catch (e) { return ""; }
  }
  async function openFile(path, btn) {
    btn.disabled = true; var w = window.open("", "_blank");
    try {
      var t = await ensureToken(); if (!t) { if (w) w.close(); return logout(); }
      var r = await api("/storage/v1/object/sign/documents/" + path.split("/").map(encodeURIComponent).join("/"), { token: t, body: { expiresIn: 300 } });
      if (!r.ok || !r.json || !r.json.signedURL) throw new Error("x");
      var url = base + "/storage/v1" + r.json.signedURL; if (w) w.location.href = url; else location.href = url;
    } catch (e) { if (w) w.close(); btn.textContent = "Indisponible"; }
    finally { btn.disabled = false; }
  }
  function section(card, title, count) { var s = el("section", "sub"); var h = el("h3"); h.appendChild(document.createTextNode(title + " ")); h.appendChild(el("span", "count", String(count))); s.appendChild(h); card.appendChild(s); return s; }
  function docRow(d, kind) {
    var it = el("div", "item"), l = el("div");
    l.appendChild(el("b", "", (kind === "devis" ? "Devis " : "Facture ") + (d.numero || "")));
    l.appendChild(el("small", "", (kind === "devis" ? "Établi le " : "Émise le ") + day(d.date) + (kind === "facture" && d.echeance ? " · échéance " + day(d.echeance) : "")));
    it.appendChild(l); it.appendChild(el("div", "amt", eur(d.montant_ttc) + " TTC"));
    var a = el("div", "act"); a.appendChild(chipFor(d.statut));
    var reste = Number(d.reste) || 0;
    if (kind === "facture") a.appendChild(el("span", reste > 0.005 ? "chip wn" : "chip ok", reste > 0.005 ? "Reste à régler : " + eur(reste) : "Réglée"));
    var u = docUrl(d.lien);
    if (u) { var k = el("a", "btn sm", kind === "devis" ? "Consulter" : (reste > 0.005 ? "Consulter ou régler" : "Consulter")); k.href = u; k.rel = "noopener noreferrer"; a.appendChild(k); }
    it.appendChild(a); return it;
  }
  function renderCo(c) {
    var card = el("article", "card co"), e = c.entreprise || {};
    var head = el("header", "co-h"); var t = el("div"); t.appendChild(el("h2", "", e.nom || "Entreprise")); head.appendChild(t);
    var ct = el("div", "mut small"); if (e.telephone) { var a = el("a", "", e.telephone); a.href = "tel:" + String(e.telephone).replace(/[^\d+]/g, ""); ct.appendChild(a); }
    if (e.email) { if (e.telephone) ct.appendChild(document.createTextNode(" · ")); var m = el("a", "", e.email); m.href = "mailto:" + e.email; ct.appendChild(m); }
    head.appendChild(ct); card.appendChild(head);
    var ch = c.chantiers || [], dv = c.devis || [], fa = c.factures || [], dc = c.documents || [];
    if (!(ch.length || dv.length || fa.length || dc.length)) card.appendChild(el("p", "mut", "Rien à afficher pour le moment."));
    if (ch.length) { var s = section(card, "Chantiers", ch.length); ch.forEach(function (x) {
      var pct = Math.max(0, Math.min(100, Math.round(Number(x.avancement) || 0))), w = el("div", "ch"), h = el("header"), tt = el("div");
      tt.appendChild(el("b", "", x.nom || "Chantier")); if (x.debut || x.fin) tt.appendChild(el("small", "mut", (x.debut ? "Début " + day(x.debut) : "") + (x.debut && x.fin ? " · " : "") + (x.fin ? "Fin prévue " + day(x.fin) : "")));
      h.appendChild(tt); h.appendChild(chipFor(x.statut)); w.appendChild(h);
      var bar = el("div", "bar-p"); bar.setAttribute("role", "progressbar"); bar.setAttribute("aria-valuemin", "0"); bar.setAttribute("aria-valuemax", "100"); bar.setAttribute("aria-valuenow", String(pct)); bar.setAttribute("aria-label", "Avancement " + (x.nom || ""));
      var i = el("i"); i.style.width = pct + "%"; bar.appendChild(i); w.appendChild(bar); w.appendChild(el("small", "mut", pct + " % réalisé")); s.appendChild(w); }); }
    if (dv.length) { var s2 = section(card, "Devis", dv.length); dv.forEach(function (x) { s2.appendChild(docRow(x, "devis")); }); }
    if (fa.length) { var s3 = section(card, "Factures", fa.length); fa.forEach(function (x) { s3.appendChild(docRow(x, "facture")); }); }
    if (dc.length) { var s4 = section(card, "Documents", dc.length); dc.forEach(function (x) {
      var it = el("div", "item"), l = el("div"); l.appendChild(el("b", "", x.nom || "Document")); l.appendChild(el("small", "", (x.categorie || "") + (x.date ? " · " + day(x.date) : "")));
      it.appendChild(l); var a2 = el("div", "act"), b = el("button", "btn sm ghost", "Télécharger"); b.type = "button"; b.addEventListener("click", function () { openFile(x.chemin, b); }); a2.appendChild(b); it.appendChild(a2); s4.appendChild(it); }); }
    return card;
  }
  function paint() {
    var shown = data.filter(function (c) { return filter === "all" || c.id === filter; });
    var due = 0, waiting = 0, running = 0;
    data.forEach(function (c) { (c.factures || []).forEach(function (f) { due += Math.max(0, Number(f.reste) || 0); }); (c.devis || []).forEach(function (d) { if (/envoy|attente/i.test(d.statut || "")) waiting++; }); (c.chantiers || []).forEach(function (h) { if (/cours|surveill/i.test(h.statut || "")) running++; }); });
    var tiles = $("tiles"); tiles.textContent = "";
    [["Entreprises", String(data.length), ""], ["À régler", eur(due), due > 0.005 ? "wn" : "ok"], ["Devis en attente", String(waiting), waiting ? "wn" : ""], ["Chantiers en cours", String(running), ""]].forEach(function (t) {
      var d = el("div", "tile " + t[2]); d.appendChild(el("small", "mut", t[0])); d.appendChild(el("b", "", t[1])); tiles.appendChild(d); });
    var f = $("coFilter"); f.textContent = ""; f.hidden = data.length < 2;
    if (data.length > 1) [{ id: "all", name: "Toutes" }].concat(data.map(function (c) { return { id: c.id, name: (c.entreprise && c.entreprise.nom) || "Entreprise" }; })).forEach(function (o) {
      var b = el("button", "chipb", o.name); b.type = "button"; b.setAttribute("aria-pressed", String(filter === o.id)); b.addEventListener("click", function () { filter = o.id; paint(); }); f.appendChild(b); });
    var box = $("cos"); box.textContent = ""; shown.forEach(function (c) { box.appendChild(renderCo(c)); });
    $("stNone").hidden = data.length > 0; $("tiles").hidden = !data.length;
  }
  async function dashboard() {
    show("stLoading");
    var t = await ensureToken(); if (!t) { show("stAuth"); return; }
    var r;
    try { r = await api("/rest/v1/rpc/client_dashboard", { token: t, body: {} }); } catch (e) { return fail("Connexion impossible", "Vérifiez votre connexion internet puis réessayez.", dashboard); }
    if (r.status === 401) { clear(); setMode("in"); say("aMsg", "Votre session a expiré. Reconnectez-vous.", true); return show("stAuth"); }
    if (!r.ok || !Array.isArray(r.json)) return fail("Espace indisponible", "Impossible d'afficher votre espace pour le moment. Réessayez dans quelques instants.", dashboard);
    data = r.json; filter = "all"; var mail = sess.email || emailOf(sess.access_token);
    $("whoMail").textContent = mail; $("hello").textContent = "Bonjour"; $("helloSub").textContent = data.length ? "Voici l'ensemble de vos entreprises, devis, factures, chantiers et documents." : "Bienvenue dans votre espace.";
    paint(); show("stDash");
  }

  /* ---------- démarrage ---------- */
  async function init() {
    $("tabIn").addEventListener("click", function () { setMode("in"); }); $("tabUp").addEventListener("click", function () { setMode("up"); });
    $("authForm").addEventListener("submit", submitAuth); $("forgotBtn").addEventListener("click", forgot); $("resetForm").addEventListener("submit", submitReset); $("outBtn").addEventListener("click", logout);
    if (!base || !CFG.supabaseAnonKey) return fail("Espace non configuré", "Ce site n'est pas encore relié à Pilot.", function () { location.reload(); });
    var h = new URLSearchParams(location.hash.replace(/^#/, "")), tk = h.get("access_token");
    if (tk) { // retour de la connexion Pilot, du lien de confirmation ou de réinitialisation
      var type = h.get("type"); save({ access_token: tk, refresh_token: h.get("refresh_token") || "", expires_at: Date.now() + (Number(h.get("expires_in")) || 3600) * 1000 - 30000, email: emailOf(tk) });
      history.replaceState(null, "", location.pathname + location.search);
      if (type === "recovery") return show("stReset");
      return dashboard();
    }
    var s = stored(); if (s && s.access_token) { sess = s; return dashboard(); }
    setMode("in"); show("stAuth");
  }
  init();
})();
