/* Espace client Pilot : lit l'espace du client via la fonction publique portail_client_get (jeton personnel) et l'affiche.
   Aucune donnée n'est conservée dans le navigateur. Toute valeur affichée passe par textContent. */
(function () {
  "use strict";
  var CFG = window.PILOT_CLIENT || {};
  var $ = function (id) { return document.getElementById(id); };
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var eur = function (n) { return new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(Number(n) || 0); };
  var day = function (d) { if (!d) return ""; var x = new Date(String(d).slice(0, 10) + "T12:00:00"); return isNaN(x) ? "" : x.toLocaleDateString("fr-FR"); };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function show(id) { ["stLoading", "stHome", "stError", "stPortal"].forEach(function (s) { $(s).hidden = s !== id; }); }
  function fail(title, msg) { $("errTitle").textContent = title; $("errMsg").textContent = msg; $("printBtn").hidden = true; show("stError"); }

  function tokenFrom(s) {
    s = String(s || "").trim(); if (!s) return "";
    try { var u = new URL(s); var c = u.searchParams.get("c"); if (c) s = c; } catch (e) { /* pas une URL */ }
    return UUID.test(s) ? s.toLowerCase() : "";
  }

  function docUrl(lien) {
    if (!lien || !CFG.appUrl) return "";
    try { var u = new URL("p.html", CFG.appUrl); u.searchParams.set("t", lien); return /^https?:$/.test(u.protocol) ? u.href : ""; } catch (e) { return ""; }
  }

  function chipFor(statut) {
    var s = String(statut || ""), c = "chip";
    if (/pay|accept|sign|termin|r[ée]gl/i.test(s)) c += " ok"; else if (/retard|refus|annul/i.test(s)) c += " dn"; else if (/attente|envoy|cours|partiel/i.test(s)) c += " wn";
    return el("span", c, s || "—");
  }

  function renderChantiers(list) {
    var box = $("listChantiers"); box.textContent = "";
    list.forEach(function (c) {
      var pct = Math.max(0, Math.min(100, Math.round(Number(c.avancement) || 0)));
      var w = el("div", "ch"), h = el("header");
      var t = el("div"); t.appendChild(el("b", "", c.nom || "Chantier")); if (c.debut || c.fin) t.appendChild(el("small", "mut", (c.debut ? "Début " + day(c.debut) : "") + (c.debut && c.fin ? " · " : "") + (c.fin ? "Fin prévue " + day(c.fin) : "")));
      h.appendChild(t); h.appendChild(chipFor(c.statut)); w.appendChild(h);
      var bar = el("div", "bar-p"); bar.setAttribute("role", "progressbar"); bar.setAttribute("aria-valuemin", "0"); bar.setAttribute("aria-valuemax", "100"); bar.setAttribute("aria-valuenow", String(pct)); bar.setAttribute("aria-label", "Avancement " + (c.nom || ""));
      var i = el("i"); i.style.width = pct + "%"; bar.appendChild(i); w.appendChild(bar);
      w.appendChild(el("small", "mut", pct + " % réalisé")); box.appendChild(w);
    });
  }

  function renderDocs(boxId, rows, kind) {
    var box = $(boxId); box.textContent = "";
    rows.forEach(function (d) {
      var it = el("div", "item"), l = el("div");
      l.appendChild(el("b", "", (kind === "devis" ? "Devis " : "Facture ") + (d.numero || "")));
      l.appendChild(el("small", "", (kind === "devis" ? "Établi le " : "Émise le ") + day(d.date) + (kind === "facture" && d.echeance ? " · échéance " + day(d.echeance) : "")));
      it.appendChild(l); it.appendChild(el("div", "amt", eur(d.montant_ttc) + " TTC"));
      var a = el("div", "act"); a.appendChild(chipFor(d.statut));
      if (kind === "facture") { var reste = Number(d.reste) || 0; a.appendChild(el("span", reste > 0.005 ? "chip wn" : "chip ok", reste > 0.005 ? "Reste à régler : " + eur(reste) : "Réglée")); }
      var u = docUrl(d.lien);
      if (u) { var link = el("a", "btn sm", kind === "devis" ? "Consulter" : (Number(d.reste) > 0.005 ? "Consulter ou régler" : "Consulter")); link.href = u; link.rel = "noopener noreferrer"; a.appendChild(link); }
      it.appendChild(a); box.appendChild(it);
    });
  }

  async function load(token) {
    if (!CFG.supabaseUrl || !CFG.supabaseAnonKey) return fail("Espace non configuré", "Ce site n'est pas encore relié à Pilot.");
    show("stLoading");
    var data;
    try {
      var r = await fetch(CFG.supabaseUrl.replace(/\/$/, "") + "/rest/v1/rpc/portail_client_get", {
        method: "POST", headers: { "Content-Type": "application/json", apikey: CFG.supabaseAnonKey, Authorization: "Bearer " + CFG.supabaseAnonKey },
        body: JSON.stringify({ p_token: token }), cache: "no-store", referrerPolicy: "no-referrer"
      });
      var j = await r.json().catch(function () { return null; });
      if (!r.ok) return fail("Lien indisponible", (j && j.message && /valide/i.test(j.message)) ? "Ce lien n'est plus valide : il a peut-être été désactivé ou remplacé." : "Impossible d'ouvrir cet espace pour le moment. Réessayez dans quelques instants.");
      data = j;
    } catch (e) { return fail("Connexion impossible", "Vérifiez votre connexion internet puis réessayez."); }
    if (!data || typeof data !== "object") return fail("Lien indisponible", "Aucune donnée à afficher.");

    var e = data.entreprise || {}, ch = data.chantiers || [], dv = data.devis || [], fa = data.factures || [];
    var nom = e.nom || "Votre entreprise";
    document.title = "Espace client · " + nom; $("brandName").textContent = nom; $("coName").textContent = nom; $("coFoot").textContent = nom;
    $("hello").textContent = "Bonjour" + (data.client ? " " + data.client : "");
    $("secChantiers").hidden = !ch.length; $("secDevis").hidden = !dv.length; $("secFactures").hidden = !fa.length; $("secEmpty").hidden = !!(ch.length || dv.length || fa.length);
    if (ch.length) renderChantiers(ch); if (dv.length) renderDocs("listDevis", dv, "devis"); if (fa.length) renderDocs("listFactures", fa, "facture");
    var c = $("contact"); c.textContent = "";
    var parts = [];
    if (e.telephone) { var t = el("a", "", e.telephone); t.href = "tel:" + String(e.telephone).replace(/[^\d+]/g, ""); parts.push(t); }
    if (e.email) { var m = el("a", "", e.email); m.href = "mailto:" + e.email; parts.push(m); }
    if (!parts.length) $("secContact").hidden = true; else parts.forEach(function (p, i) { if (i) c.appendChild(document.createTextNode(" · ")); c.appendChild(p); });
    $("printBtn").hidden = false; show("stPortal");
  }

  function init() {
    $("printBtn").addEventListener("click", function () { window.print(); });
    $("linkForm").addEventListener("submit", function (ev) {
      ev.preventDefault(); var t = tokenFrom($("linkInput").value), err = $("linkErr");
      if (!t) { err.textContent = "Ce lien ou ce code n'est pas valide. Copiez-le en entier depuis le message reçu."; err.hidden = false; return; }
      err.hidden = true; history.replaceState(null, "", "?c=" + t); load(t);
    });
    var tok = tokenFrom(new URLSearchParams(location.search).get("c"));
    if (new URLSearchParams(location.search).has("c") && !tok) return fail("Lien incomplet", "Le lien semble coupé. Copiez-le en entier depuis le message reçu.");
    if (tok) load(tok); else show("stHome");
  }
  init();
})();
