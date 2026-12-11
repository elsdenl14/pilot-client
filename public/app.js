/* Espace client Pilot : boîte de réception des documents envoyés par les entreprises (devis, factures, fichiers),
   tri (lu, favori, archive, dossiers), entreprises et historique. La connexion se fait sur le site principal (loginUrl).
   Aucune bibliothèque : appels REST directs. Toute valeur affichée passe par textContent. */
(function () {
  "use strict";
  var CFG = window.PILOT_CLIENT || {}, KEY = "pilot-client-session", base = (CFG.supabaseUrl || "").replace(/\/$/, "");
  var $ = function (id) { return document.getElementById(id); };
  var eur = function (n) { return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(Number(n) || 0); };
  var dt = function (d) { var x = new Date(d); return isNaN(x) ? "" : x.toLocaleDateString("fr-FR"); };
  var dtm = function (d) { var x = new Date(d); return isNaN(x) ? "" : x.toLocaleDateString("fr-FR") + " " + x.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }); };
  var sess = null, inbox = [], dash = [], hist = null, view = "reception", sel = {}, openId = null, lastFocus = null;
  var f = { q: "", type: "all", only: "all", ent: "", dossier: "", sort: "recent" };

  /* ---------- utilitaires DOM ---------- */
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var P = { doc: "M6 3h9l4 4v14H6z M9 12h7 M9 16h5", fac: "M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z M9 8h6 M9 12h6", file: "M3 6a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z",
    inbox: "M3 13l3-8h12l3 8 M3 13v6h18v-6 M3 13h5l1 3h6l1-3h5", star: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9z", arch: "M3 5h18v4H3z M5 9v10h14V9 M10 13h4",
    co: "M4 20V8l8-4 8 4v12 M9 20v-6h6v6", clock: "M12 21a9 9 0 100-18 9 9 0 000 18z M12 7v5l3 2", x: "M6 6l12 12 M18 6L6 18", search: "M11 18a7 7 0 100-14 7 7 0 000 14z M20 20l-4-4",
    send: "M4 12l16-8-6 16-3-6z", eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z M12 15a3 3 0 100-6 3 3 0 000 6z", dl: "M12 4v11 M7 11l5 5 5-5 M5 20h14", moon: "M20 14A8 8 0 019.5 4 8 8 0 1020 14z" };
  function ic(name) { var s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("class", "i"); s.setAttribute("aria-hidden", "true");
    var p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", P[name]); s.appendChild(p); return s; }
  function btn(label, cls, fn, icon) { var b = el("button", "btn " + (cls || "")); b.type = "button"; if (icon) b.appendChild(ic(icon)); b.appendChild(document.createTextNode(label)); b.addEventListener("click", fn); return b; }
  function show(id) { ["stLoading", "stError", "shell"].forEach(function (s) { $(s).hidden = s !== id; }); }
  function fail(title, msg, retry) { $("errTitle").textContent = title; $("errMsg").textContent = msg; $("errRetry").onclick = retry || function () { location.reload(); }; show("stError"); }
  var toastT; function toast(m) { var t = $("toast"); t.textContent = m; t.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove("on"); }, 3200); }

  /* ---------- session et appels ---------- */
  function save(s) { sess = s; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* stockage indisponible */ } }
  function clear() { sess = null; try { localStorage.removeItem(KEY); } catch (e) { /* ignoré */ } }
  function stored() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; } }
  function toSession(j) { return { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (Number(j.expires_in) || 3600) * 1000 - 30000, email: (j.user && j.user.email) || emailOf(j.access_token) }; }
  function emailOf(tok) { try { var b = tok.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"); return JSON.parse(atob(b)).email || ""; } catch (e) { return ""; } }
  async function api(path, opt) {
    opt = opt || {}; var h = { "Content-Type": "application/json", apikey: CFG.supabaseAnonKey }; if (opt.token) h.Authorization = "Bearer " + opt.token;
    var r = await fetch(base + path, { method: opt.method || "POST", headers: h, body: opt.body ? JSON.stringify(opt.body) : undefined, cache: "no-store", referrerPolicy: "no-referrer" });
    var j = null; try { j = await r.json(); } catch (e) { /* corps vide */ } return { ok: r.ok, status: r.status, json: j };
  }
  async function ensureToken() {
    if (!sess) return ""; if (Date.now() < sess.expires_at) return sess.access_token;
    var r = await api("/auth/v1/token?grant_type=refresh_token", { body: { refresh_token: sess.refresh_token } });
    if (!r.ok) { clear(); return ""; } save(toSession(r.json)); return sess.access_token;
  }
  function toLogin() { if (CFG.loginUrl) location.replace(CFG.loginUrl); else fail("Connexion requise", "Connectez-vous depuis le site Pilot pour accéder à votre espace."); }
  async function rpc(name, body) {
    var t = await ensureToken(); if (!t) { toLogin(); throw new Error("session"); }
    var r = await api("/rest/v1/rpc/" + name, { token: t, body: body || {} });
    if (r.status === 401) { clear(); toLogin(); throw new Error("session"); }
    if (!r.ok) throw new Error(name + ":" + r.status); return r.json;
  }
  async function logout() { var t = sess && sess.access_token; clear(); if (t) { try { await api("/auth/v1/logout", { token: t }); } catch (e) { /* session locale déjà effacée */ } } toLogin(); }

  /* ---------- données ---------- */
  var reste = function (m) { return Math.max(0, Number(m.reste) || 0); };
  var typeLabel = { devis: "Devis", facture: "Facture", document: "Document" };
  var icon = function (m) { return m.type === "devis" ? "doc" : m.type === "facture" ? "fac" : "file"; };
  function docUrl(lien) { if (!lien || !CFG.appUrl) return ""; try { var u = new URL("p.html", CFG.appUrl); u.searchParams.set("t", lien); return /^https?:$/.test(u.protocol) ? u.href : ""; } catch (e) { return ""; } }
  function byId(id) { for (var i = 0; i < inbox.length; i++) if (inbox[i].id === id) return inbox[i]; return null; }
  function folders() { var c = {}; inbox.forEach(function (m) { if (m.dossier && !m.archive) c[m.dossier] = (c[m.dossier] || 0) + 1; }); return Object.keys(c).sort().map(function (k) { return [k, c[k]]; }); }
  var unread = function () { return inbox.filter(function (m) { return !m.archive && !m.lu_at; }).length; };

  function visible() {
    var q = f.q.trim().toLowerCase();
    var l = inbox.filter(function (m) {
      if (view === "archives" ? !m.archive : m.archive) return false;
      if (view === "favoris" && !m.favori) return false;
      if (f.only === "unread" && m.lu_at) return false;
      if (f.only === "due" && !(m.type === "facture" && reste(m) > 0.005)) return false;
      if (f.type !== "all" && m.type !== f.type) return false;
      if (f.ent && m.entreprise_id !== f.ent) return false;
      if (f.dossier && m.dossier !== f.dossier) return false;
      if (q && (m.titre + " " + (m.entreprise || "") + " " + (m.numero || "") + " " + (m.message || "") + " " + (m.dossier || "")).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var s = f.sort;
    l.sort(function (a, b) {
      if (s === "ancien") return a.envoye_at < b.envoye_at ? -1 : 1;
      if (s === "montant") return (Number(b.montant_ttc) || 0) - (Number(a.montant_ttc) || 0);
      if (s === "entreprise") return String(a.entreprise || "").localeCompare(String(b.entreprise || "")) || (a.envoye_at < b.envoye_at ? 1 : -1);
      if (s === "nonlus") return (a.lu_at ? 1 : 0) - (b.lu_at ? 1 : 0) || (a.envoye_at < b.envoye_at ? 1 : -1);
      return a.envoye_at < b.envoye_at ? 1 : -1;
    });
    return l;
  }

  /* actions de tri : mise à jour immédiate, puis enregistrement */
  async function act(ids, action, val) {
    if (!ids.length) return;
    ids.forEach(function (id) { var m = byId(id); if (!m) return;
      if (action === "lu" || action === "ouvert" || action === "telecharge") m.lu_at = m.lu_at || new Date().toISOString();
      else if (action === "nonlu") m.lu_at = null; else if (action === "archive") m.archive = true; else if (action === "desarchive") m.archive = false;
      else if (action === "favori") m.favori = true; else if (action === "defavori") m.favori = false; else if (action === "dossier") m.dossier = (val || "").trim().slice(0, 40) || null; });
    paint();
    try { await rpc("client_envoi_action", { p_ids: ids, p_action: action, p_val: val || null }); if (action === "ouvert" || action === "telecharge") hist = null; }
    catch (e) { if (e.message !== "session") { toast("Action impossible pour le moment."); await loadAll(true); } }
  }

  /* ---------- navigation ---------- */
  var NAV = [["reception", "Réception", "inbox"], ["favoris", "Favoris", "star"], ["archives", "Archivés", "arch"], ["entreprises", "Mes entreprises", "co"], ["historique", "Historique", "clock"]];
  var TAB = ["reception", "favoris", "entreprises", "historique"];
  function buildNav() {
    [["nav", NAV], ["tabbar", NAV.filter(function (n) { return TAB.indexOf(n[0]) >= 0; })]].forEach(function (p) { var box = $(p[0]); box.textContent = "";
      p[1].forEach(function (n) { var b = el("button", "nv"); b.type = "button"; b.dataset.v = n[0]; b.appendChild(ic(n[2])); b.appendChild(el("span", "", p[0] === "tabbar" && n[0] === "entreprises" ? "Entreprises" : n[1]));
        if (n[0] === "reception") { var bd = el("span", "badge"); bd.hidden = true; b.appendChild(bd); } b.addEventListener("click", function () { go(n[0]); }); box.appendChild(b); }); });
  }
  function go(v) { view = v; if (v !== "reception" && v !== "favoris" && v !== "archives") { f.only = "all"; } sel = {}; if (location.hash !== "#/" + v) history.replaceState(null, "", "#/" + v); paint(); $("main").focus({ preventScroll: true }); window.scrollTo(0, 0); }
  function paintChrome() {
    var n = unread();
    document.querySelectorAll(".nv").forEach(function (b) { if (b.dataset.v === view) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
      var bd = b.querySelector(".badge"); if (bd) { bd.hidden = !n; bd.textContent = String(n); bd.setAttribute("aria-label", n + " non lus"); } });
    document.title = (n ? "(" + n + ") " : "") + "Espace client · Pilot";
    var fl = folders(), box = $("folders"); box.textContent = ""; $("folderBox").hidden = !fl.length;
    fl.forEach(function (d) { var b = el("button", "nv"); b.type = "button"; b.appendChild(ic("file")); b.appendChild(el("span", "", d[0])); b.appendChild(el("span", "badge", String(d[1]))); if (f.dossier === d[0] && view === "reception") b.setAttribute("aria-current", "page");
      b.addEventListener("click", function () { f.dossier = f.dossier === d[0] ? "" : d[0]; f.only = "all"; go("reception"); }); box.appendChild(b); });
  }

  /* ---------- vues ---------- */
  function head(title, sub) { var h = el("div", "ph"), d = el("div"); d.appendChild(el("h1", "", title)); if (sub) d.appendChild(el("p", "", sub)); h.appendChild(d); return h; }
  function chipOf(m) {
    var out = [];
    if (m.type === "facture") { out.push(el("span", reste(m) > 0.005 ? "chip wn" : "chip ok", reste(m) > 0.005 ? "Reste " + eur(reste(m)) : "Réglée")); }
    else if (m.type === "devis" && m.statut) out.push(el("span", /accept|sign/i.test(m.statut) ? "chip ok" : /refus/i.test(m.statut) ? "chip dn" : "chip ac", m.statut));
    else out.push(el("span", "chip", m.type === "document" ? "Fichier" : typeLabel[m.type]));
    return out;
  }
  function folderPicker(onPick, small) {
    var wrap = el("span", "fp"), s = el("select", "sel"); s.setAttribute("aria-label", "Classer dans un dossier");
    var o0 = el("option", "", "Classer dans…"); o0.value = ""; s.appendChild(o0);
    folders().forEach(function (d) { var o = el("option", "", d[0]); o.value = d[0]; s.appendChild(o); });
    var o1 = el("option", "", "Aucun dossier"); o1.value = "__none"; s.appendChild(o1); var o2 = el("option", "", "+ Nouveau dossier…"); o2.value = "__new"; s.appendChild(o2);
    var nf = el("span", "newf"); nf.hidden = true; var inp = el("input"); inp.type = "text"; inp.maxLength = 40; inp.placeholder = "Nom du dossier"; inp.setAttribute("aria-label", "Nom du nouveau dossier");
    var ok = btn("OK", "sm", function () { if (inp.value.trim()) onPick(inp.value.trim()); }); nf.appendChild(inp); nf.appendChild(ok);
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); ok.click(); } });
    s.addEventListener("change", function () { if (s.value === "__new") { nf.hidden = false; inp.focus(); } else if (s.value === "__none") onPick(""); else if (s.value) onPick(s.value); s.value = s.value === "__new" ? "__new" : ""; });
    wrap.appendChild(s); wrap.appendChild(nf); return wrap;
  }
  function viewInbox(root) {
    var T = { reception: ["Réception", "Les devis, factures et documents que vos entreprises vous envoient."], favoris: ["Favoris", "Les documents que vous avez mis de côté."], archives: ["Archivés", "Vos documents archivés ne s'affichent plus dans la réception."] }[view];
    root.appendChild(head(T[0], T[1]));
    var tools = el("div", "tools"), r1 = el("div", "row1"), fd = el("label", "field"); fd.appendChild(ic("search")); var qi = el("input"); qi.type = "search"; qi.placeholder = "Rechercher un document, une entreprise…"; qi.value = f.q; qi.setAttribute("aria-label", "Rechercher");
    qi.addEventListener("input", function () { f.q = qi.value; var pos = qi.selectionStart; paintList(); qi.focus(); try { qi.setSelectionRange(pos, pos); } catch (e) { /* ignoré */ } }); fd.appendChild(qi); r1.appendChild(fd);
    var ents = {}; inbox.forEach(function (m) { if (m.entreprise_id) ents[m.entreprise_id] = m.entreprise || "Entreprise"; });
    var se = el("select", "sel"); se.setAttribute("aria-label", "Entreprise"); var oa = el("option", "", "Toutes les entreprises"); oa.value = ""; se.appendChild(oa);
    Object.keys(ents).sort(function (a, b) { return ents[a].localeCompare(ents[b]); }).forEach(function (k) { var o = el("option", "", ents[k]); o.value = k; if (f.ent === k) o.selected = true; se.appendChild(o); });
    se.addEventListener("change", function () { f.ent = se.value; paint(); }); r1.appendChild(se);
    var fl = folders(); if (fl.length) { var sd = el("select", "sel"); sd.setAttribute("aria-label", "Dossier"); var od = el("option", "", "Tous les dossiers"); od.value = ""; sd.appendChild(od);
      fl.forEach(function (d) { var o = el("option", "", d[0] + " (" + d[1] + ")"); o.value = d[0]; if (f.dossier === d[0]) o.selected = true; sd.appendChild(o); }); sd.addEventListener("change", function () { f.dossier = sd.value; paint(); }); r1.appendChild(sd); }
    var so = el("select", "sel"); so.setAttribute("aria-label", "Trier par"); [["recent", "Plus récents"], ["ancien", "Plus anciens"], ["nonlus", "Non lus d'abord"], ["montant", "Montant décroissant"], ["entreprise", "Entreprise (A–Z)"]].forEach(function (x) { var o = el("option", "", x[1]); o.value = x[0]; if (f.sort === x[0]) o.selected = true; so.appendChild(o); });
    so.addEventListener("change", function () { f.sort = so.value; paintList(); }); r1.appendChild(so); tools.appendChild(r1);
    var ch = el("div", "chips"); ch.setAttribute("role", "group"); ch.setAttribute("aria-label", "Filtres");
    [["only", "all", "Tous"], ["only", "unread", "Non lus"], ["only", "due", "À régler"], ["type", "devis", "Devis"], ["type", "facture", "Factures"], ["type", "document", "Documents"]].forEach(function (c) {
      var on = c[0] === "only" ? f.only === c[1] : f.type === c[1]; if (c[0] === "only" && c[1] === "all") on = f.only === "all" && f.type === "all";
      var b = el("button", "chipb", c[2]); b.type = "button"; b.setAttribute("aria-pressed", String(on));
      b.addEventListener("click", function () { if (c[0] === "only" && c[1] === "all") { f.only = "all"; f.type = "all"; } else if (c[0] === "only") f.only = f.only === c[1] ? "all" : c[1]; else f.type = f.type === c[1] ? "all" : c[1]; paint(); }); ch.appendChild(b); });
    var av = el("button", "chipb", view === "archives" ? "← Réception" : "Archivés"); av.type = "button"; av.setAttribute("aria-pressed", "false"); av.addEventListener("click", function () { go(view === "archives" ? "reception" : "archives"); }); ch.appendChild(av);
    tools.appendChild(ch); root.appendChild(tools);
    var bulk = el("div", "bulk"); bulk.id = "bulk"; bulk.hidden = true; root.appendChild(bulk);
    var card = el("section", "card"); var ul = el("ul", "list"); ul.id = "list"; card.appendChild(ul); root.appendChild(card); paintList();
  }
  function paintBulk() {
    var b = $("bulk"); if (!b) return; var ids = Object.keys(sel); b.hidden = !ids.length; b.textContent = ""; if (!ids.length) return;
    b.appendChild(el("b", "", ids.length + " sélectionné" + (ids.length > 1 ? "s" : "")));
    b.appendChild(btn("Marquer lu", "o sm", function () { act(ids, "lu"); sel = {}; paint(); })); b.appendChild(btn("Non lu", "o sm", function () { act(ids, "nonlu"); sel = {}; paint(); }));
    b.appendChild(btn(view === "archives" ? "Désarchiver" : "Archiver", "o sm", function () { act(ids, view === "archives" ? "desarchive" : "archive"); sel = {}; paint(); }));
    b.appendChild(folderPicker(function (v) { act(ids, "dossier", v); sel = {}; paint(); toast(v ? "Classé dans « " + v + " »." : "Retiré du dossier."); }));
    b.appendChild(btn("Tout désélectionner", "o sm", function () { sel = {}; paintList(); }));
  }
  function paintList() {
    var ul = $("list"); if (!ul) return; ul.textContent = ""; var l = visible();
    if (!l.length) { var e = el("li", "empty"); var h = el("h2", "", inbox.length ? "Aucun résultat" : "Votre réception est vide"); e.appendChild(h);
      e.appendChild(el("p", "", inbox.length ? "Aucun document ne correspond à ces filtres." : "Les devis, factures et documents que vos entreprises vous envoient apparaîtront ici.")); ul.appendChild(e); paintBulk(); return; }
    l.forEach(function (m) {
      var li = el("li", "msg" + (m.lu_at ? "" : " unread")), cb = el("input"); cb.type = "checkbox"; cb.checked = !!sel[m.id]; cb.setAttribute("aria-label", "Sélectionner " + m.titre);
      cb.addEventListener("change", function () { if (cb.checked) sel[m.id] = 1; else delete sel[m.id]; paintBulk(); }); li.appendChild(cb);
      var st = el("button", "star"); st.type = "button"; st.appendChild(ic("star")); st.setAttribute("aria-pressed", String(!!m.favori)); st.setAttribute("aria-label", m.favori ? "Retirer des favoris" : "Ajouter aux favoris");
      st.addEventListener("click", function () { act([m.id], m.favori ? "defavori" : "favori"); }); li.appendChild(st);
      var rm = el("button", "rowmain"); rm.type = "button"; var ico = el("span", "ico"); ico.appendChild(ic(icon(m))); rm.appendChild(ico);
      var rt = el("span", "rt"); rt.appendChild(el("b", "", m.titre)); rt.appendChild(el("small", "", (m.entreprise || "Entreprise") + " · " + dt(m.envoye_at) + (m.dossier ? " · 📁 " + m.dossier : "") + (m.message ? " · " + m.message : ""))); rm.appendChild(rt);
      var rr = el("span", "rr"); if (m.montant_ttc != null) rr.appendChild(el("span", "amt num", eur(m.montant_ttc))); chipOf(m).forEach(function (c) { rr.appendChild(c); }); rm.appendChild(rr);
      rm.addEventListener("click", function () { openSheet(m.id); }); li.appendChild(rm); ul.appendChild(li); });
    paintBulk();
  }
  function viewEntreprises(root) {
    root.appendChild(head("Mes entreprises", "Les entreprises qui vous ont ouvert un espace."));
    var map = {}; inbox.forEach(function (m) { var k = m.entreprise_id || m.entreprise; (map[k] ||= { id: m.entreprise_id, nom: m.entreprise || "Entreprise", n: 0, nu: 0 }); map[k].n++; if (!m.lu_at && !m.archive) map[k].nu++; });
    dash.forEach(function (c) { var k = c.entreprise_id || (c.entreprise && c.entreprise.nom); (map[k] ||= { id: c.entreprise_id, nom: (c.entreprise && c.entreprise.nom) || "Entreprise", n: 0, nu: 0 }); map[k].d = c; });
    var ks = Object.keys(map); if (!ks.length) { var c0 = el("section", "card"), e = el("div", "empty"); e.appendChild(el("h2", "", "Aucune entreprise pour le moment")); e.appendChild(el("p", "", "Aucune entreprise ne vous a encore ouvert d'accès avec cette adresse e-mail. Vérifiez que vous utilisez bien l'adresse communiquée à votre entreprise.")); c0.appendChild(e); root.appendChild(c0); return; }
    var g = el("div", "grid"); ks.sort(function (a, b) { return map[a].nom.localeCompare(map[b].nom); }).forEach(function (k) {
      var o = map[k], c = el("article", "card co"); c.appendChild(el("h2", "", o.nom)); var meta = el("p", "meta"), en = (o.d && o.d.entreprise) || {};
      if (en.telephone) { var a = el("a", "", en.telephone); a.href = "tel:" + String(en.telephone).replace(/[^\d+]/g, ""); meta.appendChild(a); }
      if (en.email) { if (en.telephone) meta.appendChild(document.createTextNode(" · ")); var m = el("a", "", en.email); m.href = "mailto:" + en.email; meta.appendChild(m); } if (meta.childNodes.length) c.appendChild(meta);
      var cos = el("div", "cos"); cos.appendChild(el("span", "chip ac", o.n + " document" + (o.n > 1 ? "s" : "") + " reçu" + (o.n > 1 ? "s" : ""))); if (o.nu) cos.appendChild(el("span", "chip wn", o.nu + " non lu" + (o.nu > 1 ? "s" : ""))); c.appendChild(cos);
      ((o.d && o.d.chantiers) || []).forEach(function (x) { var w = el("div", "ch"), t = el("div", "t"); t.appendChild(el("b", "", x.nom || "Chantier")); t.appendChild(el("span", "chip " + (/termin/i.test(x.statut) ? "ok" : "ac"), x.statut || "")); w.appendChild(t);
        var pct = Math.max(0, Math.min(100, Math.round(Number(x.avancement) || 0))), bar = el("div", "bar"); bar.setAttribute("role", "progressbar"); bar.setAttribute("aria-valuemin", "0"); bar.setAttribute("aria-valuemax", "100"); bar.setAttribute("aria-valuenow", String(pct)); bar.setAttribute("aria-label", "Avancement " + (x.nom || ""));
        var i = el("i"); i.style.width = pct + "%"; bar.appendChild(i); w.appendChild(bar); w.appendChild(el("small", "", pct + " % réalisé" + (x.fin ? " · fin prévue " + dt(x.fin) : ""))); c.appendChild(w); });
      if (o.n && o.id) c.appendChild(btn("Voir ses documents", "o sm", function () { f.ent = o.id; f.only = "all"; f.type = "all"; f.dossier = ""; go("reception"); }, "inbox"));
      g.appendChild(c); }); root.appendChild(g);
  }
  var KIND = { envoye: ["Reçu", "send"], lu: ["Lu", "eye"], ouvert: ["Ouvert", "eye"], telecharge: ["Téléchargé", "dl"] };
  function viewHist(root) {
    root.appendChild(head("Historique", "Ce que vous avez reçu, lu, ouvert et téléchargé."));
    var card = el("section", "card"); root.appendChild(card);
    if (hist === null) { card.appendChild(el("div", "empty", "Chargement…")); rpc("client_historique").then(function (r) { hist = Array.isArray(r) ? r : []; if (view === "historique") paint(); }).catch(function () { hist = []; if (view === "historique") paint(); }); return; }
    if (!hist.length) { var e = el("div", "empty"); e.appendChild(el("h2", "", "Rien pour le moment")); e.appendChild(el("p", "", "Les réceptions et vos consultations apparaîtront ici.")); card.appendChild(e); return; }
    var last = ""; hist.forEach(function (h) { var d = new Date(h.at), lab = isNaN(d) ? "" : d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
      if (lab !== last) { card.appendChild(el("div", "day", lab)); last = lab; }
      var k = KIND[h.kind] || [h.kind, "doc"], b = el("button", "ev"); b.type = "button"; var ico = el("span", "ico"); ico.appendChild(ic(k[1])); b.appendChild(ico);
      var t = el("span"); t.appendChild(el("b", "", k[0] + " · " + (h.titre || "Document"))); t.appendChild(el("small", "", h.entreprise || "")); b.appendChild(t); b.appendChild(el("span", "tm", isNaN(d) ? "" : d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })));
      b.addEventListener("click", function () { if (byId(h.envoi_id)) openSheet(h.envoi_id); }); card.appendChild(b); });
  }
  function paint() {
    paintChrome(); var root = $("main"); root.textContent = "";
    if (view === "entreprises") viewEntreprises(root); else if (view === "historique") viewHist(root); else viewInbox(root);
  }

  /* ---------- détail ---------- */
  async function openFile(m, b) {
    b.disabled = true; var w = window.open("", "_blank");
    try { var t = await ensureToken(); if (!t) { if (w) w.close(); return logout(); }
      var r = await api("/storage/v1/object/sign/documents/" + String(m.chemin).split("/").map(encodeURIComponent).join("/"), { token: t, body: { expiresIn: 300 } });
      if (!r.ok || !r.json || !r.json.signedURL) throw new Error("x"); var url = base + "/storage/v1" + r.json.signedURL; if (w) w.location.href = url; else location.href = url; act([m.id], "telecharge"); }
    catch (e) { if (w) w.close(); toast("Ce fichier n'est pas disponible pour le moment."); } finally { b.disabled = false; }
  }
  function closeSheet() { $("sheet").hidden = true; $("scrim").hidden = true; openId = null; document.removeEventListener("keydown", escKey); if (lastFocus && document.contains(lastFocus)) lastFocus.focus(); }
  function escKey(e) { if (e.key === "Escape") closeSheet(); }
  function openSheet(id) {
    var m = byId(id); if (!m) return; lastFocus = document.activeElement; openId = id; if (!m.lu_at) act([id], "lu");
    var s = $("sheet"); s.textContent = ""; var h = el("div", "sh-h"), t = el("div"); t.appendChild(el("h2", "", m.titre)); t.id = "shTitle"; t.appendChild(el("span", "mut", m.entreprise || "Entreprise")); h.appendChild(t);
    var x = el("button", "ghost x"); x.type = "button"; x.setAttribute("aria-label", "Fermer"); x.appendChild(ic("x")); x.addEventListener("click", closeSheet); h.appendChild(x); s.appendChild(h);
    var b = el("div", "sh-b"), kv = el("dl", "kv");
    [["Type", typeLabel[m.type]], ["Reçu le", dtm(m.envoye_at)], m.numero ? ["Numéro", m.numero] : null, m.montant_ttc != null ? ["Montant TTC", eur(m.montant_ttc)] : null, m.type === "facture" ? ["Reste à régler", eur(reste(m))] : null, m.type === "facture" && m.echeance ? ["Échéance", dt(m.echeance)] : null, m.type === "devis" && m.statut ? ["Statut", m.statut] : null, m.dossier ? ["Dossier", m.dossier] : null].forEach(function (r) { if (!r) return; kv.appendChild(el("dt", "", r[0])); kv.appendChild(el("dd", "num", r[1])); });
    b.appendChild(kv); if (m.message) { var n = el("p", "note", m.message); n.setAttribute("aria-label", "Message de l'entreprise"); b.appendChild(n); }
    var a = el("div", "acts");
    if (m.type === "document") a.appendChild(btn("Télécharger", "", function (e) { openFile(m, e.currentTarget); }, "dl"));
    else { var u = docUrl(m.lien); if (u) { var l = el("a", "btn"); l.href = u; l.target = "_blank"; l.rel = "noopener noreferrer"; l.appendChild(ic("eye")); l.appendChild(document.createTextNode(m.type === "devis" ? "Consulter, accepter ou refuser" : (reste(m) > 0.005 ? "Consulter ou régler" : "Consulter"))); l.addEventListener("click", function () { act([id], "ouvert"); }); a.appendChild(l); } else a.appendChild(el("span", "mut", "Le lien de consultation n'est pas disponible.")); }
    b.appendChild(a);
    var a2 = el("div", "acts"); a2.appendChild(btn(m.favori ? "Retirer des favoris" : "Mettre en favori", "o sm", function () { act([id], m.favori ? "defavori" : "favori"); openSheet(id); }, "star"));
    a2.appendChild(btn(m.archive ? "Désarchiver" : "Archiver", "o sm", function () { act([id], m.archive ? "desarchive" : "archive"); closeSheet(); }, "arch")); a2.appendChild(btn("Marquer non lu", "o sm", function () { act([id], "nonlu"); closeSheet(); })); b.appendChild(a2);
    var fz = el("div"); fz.appendChild(el("p", "mut", "Classer dans un dossier")); fz.appendChild(folderPicker(function (v) { act([id], "dossier", v); openSheet(id); toast(v ? "Classé dans « " + v + " »." : "Retiré du dossier."); })); b.appendChild(fz);
    s.appendChild(b); s.hidden = false; $("scrim").hidden = false; $("scrim").onclick = closeSheet; document.addEventListener("keydown", escKey); x.focus();
  }

  /* ---------- thème ---------- */
  function setTheme(t) { if (t) document.documentElement.setAttribute("data-theme", t); else document.documentElement.removeAttribute("data-theme"); try { if (t) localStorage.setItem("pilot-client-theme", t); } catch (e) { /* ignoré */ } }
  function themeNow() { var a = document.documentElement.getAttribute("data-theme"); return a || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"); }

  /* ---------- démarrage ---------- */
  async function loadAll(quiet) {
    if (!quiet) show("stLoading");
    try { inbox = await rpc("client_inbox"); if (!Array.isArray(inbox)) inbox = []; }
    catch (e) { if (e.message === "session") return; return fail("Boîte de réception indisponible", "Impossible d'afficher vos documents pour le moment. Réessayez dans quelques instants.", function () { loadAll(); }); }
    try { dash = await rpc("client_dashboard"); if (!Array.isArray(dash)) dash = []; } catch (e) { dash = []; }
    var mail = sess.email || emailOf(sess.access_token); $("whoMail").textContent = mail; $("whoMail2").textContent = mail;
    show("shell"); paint();
  }
  async function init() {
    try { var th = localStorage.getItem("pilot-client-theme"); if (th === "dark" || th === "light") setTheme(th); } catch (e) { /* ignoré */ }
    buildNav(); $("outBtn").addEventListener("click", logout); $("outBtn2").addEventListener("click", logout);
    var tb = $("themeBtn"); tb.appendChild(ic("moon")); tb.addEventListener("click", function () { setTheme(themeNow() === "dark" ? "light" : "dark"); });
    if (!base || !CFG.supabaseAnonKey) return fail("Espace non configuré", "Ce site n'est pas encore relié à Pilot.");
    var h = new URLSearchParams(location.hash.replace(/^#/, "")), tk = h.get("access_token");
    if (tk) { save({ access_token: tk, refresh_token: h.get("refresh_token") || "", expires_at: Date.now() + (Number(h.get("expires_in")) || 3600) * 1000 - 30000, email: emailOf(tk) }); history.replaceState(null, "", location.pathname + location.search); }
    else { var s = stored(); if (s && s.access_token) sess = s; else return toLogin(); }
    var m = /^#\/(\w+)/.exec(location.hash); if (m && NAV.some(function (n) { return n[0] === m[1]; })) view = m[1];
    await loadAll();
  }
  init();
})();
