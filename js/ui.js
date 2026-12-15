/* ==========================================================================
   Gedeeld door alle pagina's: menu, wie er kijkt, meldingen in beeld, opmaak.
   Wie er kijkt komt uit de sessie (js/sessie.js), met de rol uit de database.
   ========================================================================== */

const MAANDEN = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];
const DAGEN = ["zo", "ma", "di", "wo", "do", "vr", "za"];

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function datumKort(iso) { if (!iso) return ""; const d = naarDatum(iso); return `${DAGEN[d.getDay()]} ${d.getDate()} ${MAANDEN[d.getMonth()]}`; }
function datumLang(iso) { if (!iso) return ""; const d = naarDatum(iso); return `${d.getDate()}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`; }
function tijdstip(ts) { return ts ? `${datumKort(ts.slice(0, 10))}, ${ts.slice(11, 16).replace(":", ".")}` : ""; }
function bedrag(n) {
  if (n == null || n === "") return "";
  const g = Number(n);
  return "€ " + g.toLocaleString("nl-NL", { minimumFractionDigits: Number.isInteger(g) ? 0 : 2, maximumFractionDigits: 2 });
}
/* Wat iemand in een bedragveld typt, als getal. De komma is het decimaalteken; een punt telt
   ook als komma (feedback Mark 2026-11-25: "39719.74" werd 3.971.974). Alleen een punt met
   precies drie cijfers erachter scheidt duizendtallen: "39.719" en "39.719,74" blijven wat
   ze zijn, "39719.74" en "39.719.74" worden 39.719,74. */
function leesBedrag(tekst) {
  let s = String(tekst ?? "").replace(/[^\d.,-]/g, "");
  const min = s.startsWith("-");
  s = s.replace(/-/g, "");
  if (!/\d/.test(s)) return "";
  if (s.includes(",")) {
    const delen = s.replace(/\./g, "").split(",");
    s = delen.slice(0, -1).join("") + "." + delen[delen.length - 1];
  } else {
    const delen = s.split(".");
    const laatste = delen[delen.length - 1];
    s = delen.length > 1 && laatste.length !== 3 ? delen.slice(0, -1).join("") + "." + laatste : delen.join("");
  }
  const n = Number(s);
  return isFinite(n) ? Math.round((min ? -n : n) * 100) / 100 : "";
}
function relatief(iso) {
  const n = dagenTot(iso);
  if (n === 0) return "vandaag"; if (n === 1) return "morgen"; if (n === -1) return "gisteren";
  return n > 0 ? `over ${n} dagen` : `${-n} dagen geleden`;
}
function initialen(naam) { return naam.split(" ").filter(w => /^\p{Lu}/u.test(w)).map(w => w[0]).join(""); }
/* afkortingen als BPM en RDW blijven in hoofdletters */
function eersteKlein(s) { return !s ? "" : /^[A-Z]{2}/.test(s) ? s : s[0].toLowerCase() + s.slice(1); }
function faseLabel(nr) { return nr === "ott" ? "5.1" : String(nr); }

/* ---------- wie kijkt er ---------- */

function huidigePersoon() { return IK; }
/* Wie bij deze order die rol heeft. Is er (nog) niemand met die rol, dan de rolnaam. */
function persoonVanRol(o, rol) {
  if (rol === "verkoper") return o.verkoper;
  return PERSONEN.find(p => p.rol === rol)?.naam || `de ${ROLLEN[rol].toLowerCase()}`;
}

/* Wie mag een fase bewerken: de eigenaar, en de manager overal. Verkopers mogen ook
   taken van de afleverspecialist doen (systeemuitleg, scherm Mijn taken). De
   afleverspecialist mag alles wat de verkoop mag, ook fase 1 en ook in orders van andere
   verkopers (feedback Mark 2026-11-25; daarvoor alleen fase 3 en 5). */
function magBewerken(persoon, o, nr) {
  const rol = faseInfo(nr).eigenaar;
  if (persoon.rol === "manager") return true;
  if (rol === "verkoper" || rol === "afleverspecialist") return persoon.rol === "verkoper" || persoon.rol === "afleverspecialist";
  return persoon.rol === rol;
}

/* ---------- iconen ---------- */

const ICOON = {
  bord: `<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="11" rx="1.5"/><rect x="17" y="4" width="4" height="7" rx="1.5"/>`,
  taken: `<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1.2 1.2L7 5M3.5 12l1.2 1.2L7 11M3.5 18l1.2 1.2L7 17"/>`,
  poetsen: `<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><circle cx="12" cy="12" r="3"/>`,
  dashboard: `<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>`,
  plus: `<path d="M12 5v14M5 12h14"/>`,
  vink: `<path d="m5 12.5 4.5 4.5L19 7.5"/>`,
  "pijl-links": `<path d="M19 12H5M11 18l-6-6 6-6"/>`,
  info: `<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>`,
  bubbel: `<path d="M5 19V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8.5z"/>`,
  auto: `<path d="M5 17h14M5 17a2 2 0 1 0 4 0M15 17a2 2 0 1 0 4 0M3 17v-4l2-5h14l2 5v4"/><path d="M3 13h18"/>`,
  werkplaats: `<path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17l3 3 5.2-5.2a4 4 0 0 0 5.3-5.3l-2.6 2.6-2.4-.6-.6-2.4z"/>`,
  onderdelen: `<path d="M12 3 4 7v10l8 4 8-4V7z"/><path d="m4 7 8 4 8-4M12 11v10"/>`,
  import: `<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>`,
  premie: `<path d="M17 6.5A6 6 0 1 0 17 17.5M4 10h9M4 14h9"/>`,
  archief: `<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5"/><path d="M4 4v4.5h4.5M12 8v4l3 2"/>`,
  oog: `<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>`,
  slot: `<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>`,
  bellen: `<path d="M5 4h3.5l2 5-2.5 1.5a11 11 0 0 0 5.5 5.5l1.5-2.5 5 2V19a2 2 0 0 1-2 2A17 17 0 0 1 3 6a2 2 0 0 1 2-2"/>`
};
function icoon(naam, maat = 18) {
  return `<svg viewBox="0 0 24 24" width="${maat}" height="${maat}" fill="none" stroke="currentColor" stroke-width="${maat < 16 ? 2.2 : 1.75}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICOON[naam]}</svg>`;
}

/* ---------- menu links ----------
   Elke afdeling heeft een eigen omgeving: verkoop en afleverspecialist het overzicht in drie
   rijen, de serviceadviseur een weekagenda, de manager het dashboard. Kom je op een pagina
   die niet bij jouw rol hoort, dan ga je naar je eigen startpagina. */

const MENU = {
  overzicht: ["index.html", "Overzicht", "auto"],
  mijn: ["verkoop.html", "Mijn dashboard", "dashboard"],
  taken: ["taken.html", "Mijn taken", "taken"],
  import: ["import.html", "Importlijst", "import"],
  poetsen: ["poetsen.html", "Poetsplanning", "poetsen"],
  werkplaats: ["werkplaats.html", "Werkplaats", "werkplaats"],
  behandeld: ["behandeld.html", "Behandeld", "archief"],
  dashboard: ["dashboard.html", "Dashboard", "dashboard"],
  premies: ["premies.html", "Premielijst", "premie"]
};
const MENU_PER_ROL = {
  verkoper: ["overzicht", "mijn", "taken", "import", "poetsen"],
  afleverspecialist: ["overzicht", "mijn", "taken", "import", "poetsen"],
  serviceadviseur: ["werkplaats", "behandeld"],
  poetser: ["poetsen"],
  administratie: ["taken"],
  manager: ["dashboard", "overzicht", "werkplaats", "taken", "import", "premies", "poetsen"]
};
function startpagina(rol) { return MENU[MENU_PER_ROL[rol][0]][0]; }

/* ---------- terug vanuit een order (feedback Mark 2026-12-10) ----------
   De terugknop in een order ging altijd naar de startpagina. Nu onthoudt de module vanaf
   welke pagina je de order opende (Mijn taken, Werkplaats, Overzicht...) en hoe ver je daar
   gescrold was. Alleen de paginanaam en de scrollstand staan in sessionStorage, geen gegevens. */
const TERUG_SLEUTEL = "byd-terug";
function onthoudTerug() {
  try {
    const naam = paginaNaam(location.pathname);
    if (ROUTEERBAAR.has(naam)) sessionStorage.setItem(TERUG_SLEUTEL, JSON.stringify({ pagina: naam, scroll: Math.round(window.scrollY) }));
  } catch (e) { }
}
function terugDoel(ik) {
  let t = null;
  try { t = JSON.parse(sessionStorage.getItem(TERUG_SLEUTEL) || "null"); } catch (e) { }
  const sleutel = t && Object.keys(MENU).find(k => MENU[k][0] === t.pagina);
  const k = sleutel && MENU_PER_ROL[ik.rol].includes(sleutel) ? sleutel : MENU_PER_ROL[ik.rol][0];
  return { href: MENU[k][0], titel: MENU[k][1] };
}
/* de scrollstand geldt één keer: daarna begint die pagina weer bovenaan */
function neemTerugScroll(naam) {
  try {
    const t = JSON.parse(sessionStorage.getItem(TERUG_SLEUTEL) || "null");
    if (!t || t.pagina !== naam || !t.scroll) return 0;
    sessionStorage.setItem(TERUG_SLEUTEL, JSON.stringify({ pagina: naam, scroll: 0 }));
    return t.scroll;
  } catch (e) { return 0; }
}

function zijmenuEl(ik, actief, tellers) {
  const links = MENU_PER_ROL[ik.rol].map(k => [...MENU[k], k, tellers[k] || ""]);
  const zij = document.createElement("aside");
  zij.className = "zijmenu";
  zij.innerHTML = `
    <a class="zij-merk" href="${startpagina(ik.rol)}"><img src="assets/cobranding-byd.svg" alt="BYD en ADG Groep"></a>
    <div class="zij-titel">Afleverproces ${esc(ik.vestiging)}</div>
    ${["verkoper", "afleverspecialist", "manager"].includes(ik.rol) ? `<a class="knop-nieuw" href="order.html?nieuw=1">${icoon("plus", 16)}Nieuwe order</a>
      <div class="nieuw-anders"><a href="order.html?nieuw=1&amp;zonderwp=1">Zonder werkplaats</a><a href="order.html?nieuw=1&amp;soort=handel">Handel, alleen afleverformulier</a></div>` : ""}
    <nav class="zij-nav">${links.map(([h, t, ic, k, n]) => `<a href="${h}" class="${k === actief ? "actief" : ""}" ${k === actief ? 'aria-current="page"' : ""}>${icoon(ic)}<span>${t}</span>${n}</a>`).join("")}</nav>
    <div class="zij-onder">
      <div class="ik"><span class="avatar">${initialen(ik.naam)}</span><div><div class="nm">${esc(ik.naam)}</div><div class="rl">${ROLLEN[ik.rol]}</div></div></div>
      ${ik.rol === "manager" || ik.manager ? `<button type="button" class="knop" id="werkrol">${ik.rol === "manager" ? "Werk als verkoper" : "Werk als manager"}</button>` : ""}
      <button type="button" class="knop" id="uitloggen">Uitloggen</button>
    </div>`;
  zij.querySelector("#uitloggen").addEventListener("click", uitloggen);
  zij.querySelector("#werkrol")?.addEventListener("click", () => typeof wisselWerkrol === "function" && wisselWerkrol());
  return zij;
}

/* welke menukeuze hoort bij de pagina die nu openstaat */
function actiefVanPagina() {
  const f = location.pathname.split("/").pop() || "index.html";
  for (const k in MENU) if (MENU[k][0] === f) return k;
  return null;
}

/* ---------- aankondiging bovenaan ----------
   Eén korte balk boven de inhoud, voor iedereen die is ingelogd. Wegklikken onthoudt deze
   browser per aankondiging (id): een nieuwe tekst met een nieuw id komt dus weer in beeld.
   link is optioneel: { tekst, href }. Geen aankondiging meer: zet AANKONDIGING op null. */
/* Klaar voor later, nog niet live (Jasper zet hem aan):
   { id: "authenticator-2026-12", tekst: "Binnenkort starten we met inloggen via authenticator. Meld je alvast aan.", link: null } */
const AANKONDIGING = null;
const AANKONDIGING_WEG = "byd-aankondiging-weg";

function aankondigingBalk() {
  try {
    const staat = document.querySelector(".aankondiging");
    const weg = !AANKONDIGING || localStorage.getItem(AANKONDIGING_WEG) === AANKONDIGING.id;
    const menu = document.querySelector("aside.zijmenu");
    if (weg || !menu) { if (staat) staat.remove(); document.body.classList.remove("met-balk"); return; }
    if (staat) return;
    const balk = document.createElement("div");
    balk.className = "aankondiging";
    balk.setAttribute("role", "status");
    const a = AANKONDIGING.link;
    balk.innerHTML = `<p>${esc(AANKONDIGING.tekst)}${a ? ` <a href="${esc(a.href)}" target="_blank" rel="noopener">${esc(a.tekst)}</a>` : ""}</p>` +
      `<button type="button" class="aankondiging-sluit" aria-label="Melding sluiten" title="Sluiten"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>`;
    balk.querySelector("button").addEventListener("click", () => {
      try { localStorage.setItem(AANKONDIGING_WEG, AANKONDIGING.id); } catch (e) { }
      balk.remove();
      document.body.classList.remove("met-balk");
    });
    menu.after(balk);
    document.body.classList.add("met-balk");
  } catch (e) { }
}

/* Zet het menu meteen neer uit de onthouden eigen rol (naam, rol, vestiging; geen
   klantgegevens), nog voordat de database antwoordt. Zo staat de pagina er direct in
   plaats van een seconde leeg; kopbalk() vervangt dit zodra de echte gegevens binnen zijn.
   Is er nog geen onthouden rol (eerste keer na inloggen), dan gebeurt er niets. */
function vroegeKopbalk() {
  try {
    /* de printbriefjes hebben geen <main> en horen geen menu te krijgen */
    if (document.querySelector(".zijmenu") || !document.querySelector("main")) return;
    const ik = JSON.parse(sessionStorage.getItem("byd-ik") || "null");
    if (!ik || !MENU_PER_ROL[ik.rol]) return;
    const actief = actiefVanPagina();
    if (actief && !MENU_PER_ROL[ik.rol].includes(actief)) return;
    document.body.prepend(zijmenuEl(ik, actief, {}));
    aankondigingBalk();
    document.body.classList.add("laden");
  } catch (e) { }
}

function kopbalk(actief) {
  const ik = huidigePersoon();
  if (actief && !MENU_PER_ROL[ik.rol].includes(actief)) { location.replace(startpagina(ik.rol)); throw new Error("andere startpagina"); }
  const orders = laadOrders();
  const lopend = orders.filter(o => !o.concept && huidigeFase(o) !== "klaar");
  const rood = lopend.filter(o => kaartStatus(o) === "rood").length;
  const poetsOpen = orders.filter(o => teZienInPoetsplanning(o) && !gepoetst(o)).length;
  const tellers = {
    overzicht: rood ? `<span class="teller rood" title="${rood} te laat">${rood}</span>` : "",
    poetsen: poetsOpen ? `<span class="teller">${poetsOpen}</span>` : ""
  };
  const zij = zijmenuEl(ik, actief, tellers);
  const bestaand = document.querySelector(".zijmenu");
  if (bestaand) bestaand.replaceWith(zij); else document.body.prepend(zij);
  aankondigingBalk();
  document.body.classList.remove("laden");
  return ik;
}

/* ---------- merk en model bij de RDW ----------
   Open data, geen sleutel nodig. Geeft { merk, model } terug, of null als het kenteken
   niet bestaat of de RDW niet bereikbaar is. */
async function rdwAuto(kenteken) {
  const k = String(kenteken || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (k.length < 6) return null;
  try {
    const r = await fetch(`https://opendata.rdw.nl/resource/m9d7-ebf2.json?kenteken=${k}&$select=merk,handelsbenaming`);
    const [auto] = await r.json();
    /* de handelsbenaming herhaalt soms het merk: "TOYOTA COROLLA" */
    return auto ? { merk: auto.merk, model: (auto.handelsbenaming || "").replace(new RegExp(`^${auto.merk} `), "") } : null;
  } catch (e) { return null; }
}

/* ---------- melding rechtsonder ---------- */

function toast(tekst, soort = "") {
  let bak = document.querySelector(".toasts");
  if (!bak) { bak = document.createElement("div"); bak.className = "toasts"; bak.setAttribute("role", "status"); document.body.append(bak); }
  const t = document.createElement("div");
  t.className = `toast ${soort}`;
  t.textContent = tekst;
  bak.append(t);
  setTimeout(() => t.classList.add("weg"), 4200);
  setTimeout(() => t.remove(), 4600);
}

/* ---------- mail aan de klant: uw auto staat klaar (feedback Mark 2026-12-10) ----------
   Eén venster voor Mijn taken en voor fase 5 in de order: de mail zoals de klant hem krijgt,
   een foto van de auto onder het doek erbij als de verkoper dat wil, en dan versturen of
   overslaan. De server (edge function aflever-mail, actie "klaar") verstuurt hem vanaf
   bydgroningen@ aan het e-mailadres van de klant; antwoorden komen bij de verkoper. De foto
   staat bij de bestanden van de order en gaat weg met de klantgegevens, 30 dagen na aflevering. */
function fotoVerkleinen(bestand, max = 1600) {
  return new Promise((ok, fout) => {
    const url = URL.createObjectURL(bestand);
    const img = new Image();
    img.onload = () => {
      const f = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * f); c.height = Math.round(img.naturalHeight * f);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => b ? ok(b) : fout(new Error("De foto kon niet worden verkleind")), "image/jpeg", 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); fout(new Error("Dit bestand is geen foto die de browser kan lezen")); };
    img.src = url;
  });
}
function blobAlsBase64(blob) {
  return new Promise((ok, fout) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] || "");
    r.onerror = () => fout(new Error("De foto kon niet worden gelezen"));
    r.readAsDataURL(blob);
  });
}

function klaarmailVenster(o, ik, naAfloop = () => { }) {
  const m = klaarmailInhoud(o, ik.vestiging);
  const email = String(o.klant?.email || "").trim();
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const verstuurd = klaarmailGedaan(o) && o.klaarmail.status === "verstuurd";
  let fotoUrl = null, bezig = false;
  const dlg = document.createElement("dialog");
  dlg.className = "venster mail-venster";
  dlg.setAttribute("aria-labelledby", "km_titel");

  function teken() {
    const heeftFoto = !!o.klaarmailFoto;
    dlg.innerHTML = `<div class="venster-kop"><div><h2 id="km_titel">Mail aan de klant: uw auto staat klaar</h2>
        <p>${esc(klantNaam(o))} · ${esc(autoNaam(o))} · aflevering ${datumKort(o.afleverdatum)}, ${blokTekst(o.aflevertijd)}</p></div></div>
      ${verstuurd ? `<div class="melding groen">Verstuurd door ${esc(o.klaarmail.door)}, ${tijdstip(o.klaarmail.op)}.</div>`
        : !emailOk ? `<div class="melding rood"><b>Geen geldig e-mailadres bij de klant.</b> Vul het in bij fase 1 van de order, of sla de mail over.</div>`
        : `<div class="melding">Van bydgroningen@ aan <b>${esc(email)}</b>. Antwoordt de klant, dan komt dat bij ${esc(o.verkoper)}.</div>`}
      <div class="mail-voorbeeld" aria-label="Voorbeeld van de mail">
        <div class="mail-onderwerp"><span>Onderwerp</span>${esc(m.onderwerp)}</div>
        <p>${esc(m.aanhef)}</p>
        ${m.alineas.map(a => `<p>${esc(a)}</p>`).join("")}
        ${heeftFoto ? `<div class="mail-foto">${fotoUrl ? `<img src="${fotoUrl}" alt="Foto van de auto onder het doek">` : `<span class="meta">Foto laden...</span>`}</div>` : ""}
        <p>${esc(m.slot)}</p>
        <p class="mail-groet">${m.handtekening.map(esc).join("<br>")}</p>
        <img class="mail-banner" src="assets/mail-handtekening.png" alt="ADG Groep en BYD: ADG Dreams Groningen, Koldingweg 29, en ADG Dreams Meppel, Blankenstein 510">
      </div>
      ${verstuurd ? "" : `<div class="mail-acties">
        <label class="knop" for="km_foto">${heeftFoto ? "Andere foto kiezen" : "Foto van de auto onder het doek toevoegen"}</label>
        <input type="file" id="km_foto" class="vh" accept="image/*">
        ${heeftFoto ? `<button type="button" class="knop link" id="km_foto_weg">Foto weghalen</button>` : ""}
      </div>`}
      <div class="venster-voet rij-knoppen">
        ${verstuurd ? "" : `<button type="button" class="knop donker ${emailOk ? "" : "uit"}" id="km_versturen" ${emailOk ? "" : 'aria-disabled="true"'}>Versturen</button>
        <button type="button" class="knop" id="km_overslaan">Overslaan</button>`}
        <button type="button" class="knop" id="km_sluiten">Sluiten</button>
        ${paginaNaam(location.pathname) === "order.html" ? "" : `<a class="knop link" href="order.html?id=${esc(o.id)}#fase-5">Hele order openen</a>`}
      </div>`;
  }

  /* een foto die al bij de order staat, ophalen voor het voorbeeld */
  async function laadFoto() {
    if (!o.klaarmailFoto || fotoUrl) return;
    try {
      const rij = (await rpc("aflever_bestand_ophalen", { p_token: sessieToken(), p_dossier: o.id, p_soort: "doekfoto" }))?.[0];
      if (!rij) return;
      const bytes = Uint8Array.from(atob(rij.inhoud.replace(/\s/g, "")), c => c.charCodeAt(0));
      fotoUrl = URL.createObjectURL(new Blob([bytes], { type: rij.mime }));
      teken();
    } catch (e) { }
  }

  async function fotoKiezen(bestand) {
    if (bezig) return;
    bezig = true;
    toast("Foto uploaden...");
    try {
      const klein = await fotoVerkleinen(bestand);
      bewaar(); await wachtOpOpslaan();
      await rpc("aflever_bestand_opslaan", { p_token: sessieToken(), p_dossier: o.id, p_soort: "doekfoto", p_naam: "auto-onder-doek.jpg", p_mime: "image/jpeg", p_inhoud: await blobAlsBase64(klein) });
      if (fotoUrl) URL.revokeObjectURL(fotoUrl);
      fotoUrl = URL.createObjectURL(klein);
      o.klaarmailFoto = { door: ik.naam, op: nu() };
      o.log.push({ op: nu(), door: ik.naam, wat: "Foto van de auto onder het doek toegevoegd voor de mail aan de klant" });
      bewaar();
      toast("De foto staat in de mail.", "groen");
    } catch (e) {
      toast(`Foto toevoegen mislukt: ${/fetch|network/i.test(e.message) ? "geen verbinding" : e.message}.`, "rood");
    } finally { bezig = false; teken(); }
  }

  async function versturen(knop) {
    if (bezig || !emailOk) return;
    bezig = true;
    knop.disabled = true; knop.textContent = "Versturen...";
    try {
      bewaar(); await wachtOpOpslaan();
      const r = await fetch(`${SB_URL}/functions/v1/aflever-mail`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
        body: JSON.stringify({ token: sessieToken(), actie: "klaar", dossier: o.id })
      });
      const d = await r.json().catch(() => null);
      if (!r.ok) throw new Error(d && d.fout || "De mail kon niet worden verstuurd");
      o.klaarmail = { status: "verstuurd", datum: o.afleverdatum, door: ik.naam, op: nu() };
      o.log.push({ op: nu(), door: ik.naam, wat: `Mail "uw auto staat klaar" verstuurd aan de klant${o.klaarmailFoto ? ", met foto" : ""}` });
      bewaar();
      dlg.close();
      toast(`Verstuurd aan ${email}. De taak is afgerond.`, "groen");
      naAfloop();
    } catch (e) {
      toast(`${/fetch|network/i.test(e.message) ? "Geen verbinding" : e.message}. De mail is niet verstuurd; probeer het opnieuw.`, "rood");
      bezig = false; teken();
    } finally { bezig = false; }
  }

  dlg.addEventListener("close", () => { if (fotoUrl) URL.revokeObjectURL(fotoUrl); dlg.remove(); });
  dlg.addEventListener("change", e => { if (e.target.id === "km_foto" && e.target.files[0]) fotoKiezen(e.target.files[0]); });
  dlg.addEventListener("click", e => {
    if (e.target === dlg) { dlg.close(); return; }
    const b = e.target.closest("button"); if (!b) return;
    if (b.id === "km_sluiten") dlg.close();
    if (b.id === "km_versturen") versturen(b);
    if (b.id === "km_foto_weg") {
      delete o.klaarmailFoto;
      o.log.push({ op: nu(), door: ik.naam, wat: "Foto uit de mail aan de klant gehaald" });
      bewaar(); teken();
    }
    if (b.id === "km_overslaan") {
      o.klaarmail = { status: "overgeslagen", datum: o.afleverdatum, door: ik.naam, op: nu() };
      o.log.push({ op: nu(), door: ik.naam, wat: 'Mail "uw auto staat klaar" overgeslagen' });
      bewaar();
      dlg.close();
      toast("Overgeslagen. De klant krijgt deze mail niet; de taak is afgerond.");
      naAfloop();
    }
  });
  document.body.append(dlg);
  teken();
  dlg.showModal();
  dlg.querySelector("#km_versturen:not(.uit), #km_sluiten")?.focus();
  laadFoto();
}

/* ---------- kleine bouwstenen ---------- */

const STATUS_TEKST = { grijs: "Wacht", oranje: "Loopt", rood: "Te laat", groen: "Afgerond", nvt: "Niet van toepassing" };

function pil(status, tekst = STATUS_TEKST[status]) { return `<span class="pil ${status}"><span class="stip st-${status}"></span>${esc(tekst)}</span>`; }

function nu() { const d = new Date(); return `${naarIso(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; }

/* Voortgangsbalk in delen: elk deel groen zodra het klaar is. */
function delenBalk(delen, wat) {
  const klaar = delen.filter(d => d.klaar).length;
  return `<div class="delen" role="img" aria-label="${wat}: ${klaar} van ${delen.length} klaar">${delen.map(d =>
    `<i class="${d.klaar ? "af" : d.open ? "open" : ""}" title="${esc(d.label)}: ${d.klaar ? "klaar" : d.open ? "nu aan de beurt" : "nog niet"}"></i>`).join("")}</div>`;
}
function importDelen(imp) {
  const stand = importStand(imp);
  return IMPORT_STAPPEN.map((label, i) => ({ label: `${i}. ${label}`, klaar: !!imp?.stappen?.[i], open: i === stand }));
}

/* Gekleurd icoon in een autoblokje. */
const ICOON_TEKST = {
  onderdelen: { grijs: "Werkplaats heeft de onderdelen nog niet bekeken", rood: "Er ontbreekt een onderdeel", oranje: "Onderdelen nog onderweg", groen: "Alle onderdelen binnen" },
  werkplaats: { rood: "Nog niet ingepland in de werkplaats", oranje: "Ingepland in de werkplaats", groen: "Werkplaatsklaar" }
};
function statusIcoon(soort, status, extra = "") {
  return `<span class="sico ${status}" title="${ICOON_TEKST[soort][status]}" ${extra}>${icoon(soort, 15)}<span class="vh">${ICOON_TEKST[soort][status]}</span></span>`;
}

/* ==========================================================================
   Navigatie in het geheugen, zoals de offertemodule.

   Een klik op een menulink herlaadt de pagina niet. In plaats daarvan halen we alleen de
   nieuwe <main> op, wisselen die om, zetten de titel goed en draaien het paginascript
   opnieuw. De gegevens (ORDERS, IK, PERSONEN, LIJSTEN) blijven in het geheugen staan, dus er
   is geen nieuwe aflever_start per klik. Dat scheelt de wachttijd en het verspringen dat je
   bij een volledige herlading zag.

   Alleen de menupagina's gaan zo; orderdetail, de briefjes en inloggen staan niet in
   ROUTEERBAAR en laden gewoon volledig. Voor dat laatste blijven de paginascripts die hier
   opnieuw draaien netjes: elk is in een eigen functiebereik gewikkeld (IIFE), en luisteraars
   op document of window gaan via opDocument/opWindow met een signaal dat bij elke navigatie
   wordt ingetrokken, zodat ze niet opstapelen.
   ========================================================================== */

const ROUTEERBAAR = new Set(["index.html", "verkoop.html", "taken.html", "import.html", "poetsen.html",
  "werkplaats.html", "behandeld.html", "dashboard.html", "premies.html"]);

function paginaNaam(pad) { return pad.split("/").pop() || "index.html"; }

/* Luisteraars van een paginascript op document of window registreren zich hiermee. Het
   signaal wordt bij een navigatie ingetrokken (abort), zodat de oude luisteraar verdwijnt.
   Luisteraars op elementen binnen <main> hoef je zo niet op te ruimen: die gaan vanzelf weg
   als main wordt vervangen. */
let _paginaAfbreek = null;
function paginaSignal() {
  if (!_paginaAfbreek) _paginaAfbreek = new AbortController();
  return _paginaAfbreek.signal;
}
function _paginaVernieuwen() {
  if (_paginaAfbreek) _paginaAfbreek.abort();
  _paginaAfbreek = new AbortController();
}
function opDocument(type, fn, opties) { document.addEventListener(type, fn, { ...opties, signal: paginaSignal() }); }
function opWindow(type, fn, opties) { window.addEventListener(type, fn, { ...opties, signal: paginaSignal() }); }

/* De HTML van elke menupagina is statisch; die bewaren we in het geheugen na de eerste keer.
   Zo is elke klik daarna direct, zonder netwerk. */
const _htmlCache = new Map();
async function _haalPagina(href) {
  const naam = paginaNaam(new URL(href, location.href).pathname);
  if (_htmlCache.has(naam)) return _htmlCache.get(naam);
  const r = await fetch(href, { headers: { "X-Requested-With": "router" } });
  if (!r.ok) throw new Error(`pagina ${r.status}`);
  const tekst = await r.text();
  _htmlCache.set(naam, tekst);
  return tekst;
}

const _scrollPlek = new Map();

async function _toonPagina(href, duwen) {
  const naam = paginaNaam(new URL(href, location.href).pathname);
  let doc;
  try { doc = new DOMParser().parseFromString(await _haalPagina(href), "text/html"); }
  catch (e) { location.href = href; return; }
  const nieuwMain = doc.querySelector("main");
  const starts = [...doc.querySelectorAll("script[data-start]")].map(s => s.dataset.start);
  const huidigMain = document.querySelector("main");
  if (!nieuwMain || !starts.length || !huidigMain) { location.href = href; return; }

  const vanOrder = paginaNaam(location.pathname) === "order.html";
  _scrollPlek.set(paginaNaam(location.pathname), window.scrollY);
  _paginaVernieuwen();

  if (duwen) history.pushState({ router: true }, "", href);
  document.title = doc.title;

  /* Niet alleen <main> wisselen: een pagina kan naast main nog losse elementen onder body
     hebben (zoals het dialoogvenster van de werkplaats). We vervangen alle inhoud, maar laten
     het menu, de aankondiging, de scripts en lopende toasts staan. */
  const menu = document.querySelector("aside.zijmenu");
  [...document.body.children].forEach(el => {
    if (el === menu || el.tagName === "SCRIPT" || el.classList.contains("toasts") || el.classList.contains("aankondiging")) return;
    el.remove();
  });
  const balk = document.querySelector("body > .aankondiging");
  const anker = balk ? balk.nextSibling : menu ? menu.nextSibling : document.body.firstChild;
  for (const el of [...doc.body.children]) {
    if (el.tagName === "SCRIPT") continue;
    const kopie = document.importNode(el, true);
    if (kopie.tagName === "MAIN") kopie.classList.add("pagina-in");
    document.body.insertBefore(kopie, anker);
  }

  document.querySelectorAll("script[data-paginascript]").forEach(s => s.remove());
  try { for (const src of starts) await _laadPaginaScript(src); }
  catch (e) { /* kopbalk kan doorsturen naar een eigen startpagina; dan neemt de browser het over */ }

  /* terug vanuit een order: verder waar je was */
  window.scrollTo(0, duwen ? (vanOrder ? neemTerugScroll(naam) : 0) : (_scrollPlek.get(naam) || 0));
}

function _laadPaginaScript(src) {
  return new Promise((ok, fout) => {
    const s = document.createElement("script");
    s.src = src;
    s.dataset.paginascript = "1";
    s.onload = ok;
    s.onerror = () => fout(new Error(`${src} niet geladen`));
    document.body.append(s);
  });
}

addEventListener("popstate", () => {
  if (typeof onbewaardWeggooien === "function") onbewaardWeggooien();
  if (ROUTEERBAAR.has(paginaNaam(location.pathname))) _toonPagina(location.href, false);
  else location.reload();
});

document.addEventListener("click", e => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest("a[href]");
  if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin) return;
  if (!ROUTEERBAAR.has(paginaNaam(url.pathname))) {                       /* order, briefje: gewoon laden */
    if (paginaNaam(url.pathname) === "order.html") onthoudTerug();
    return;
  }
  if (paginaNaam(url.pathname) === paginaNaam(location.pathname) && url.search === location.search) return;
  e.preventDefault();
  /* een nieuwe order die nog niet is opgeslagen, verdwijnt als je wegklikt: eerst vragen */
  if (typeof ONBEWAARD !== "undefined" && ONBEWAARD.size) {
    if (onbewaardGewijzigd && !confirm("Deze order is nog niet opgeslagen. Ga je weg, dan is wat je hebt ingevuld weg. Toch weggaan?")) return;
    onbewaardWeggooien();
  }
  _toonPagina(url.href, true);
}, true);

/* De menupagina's alvast ophalen zodra het rustig is, zodat elke klik daarna direct is. */
function _prefetchPaginas() {
  for (const naam of ROUTEERBAAR) if (!_htmlCache.has(naam)) _haalPagina(naam).catch(() => { });
}
if (typeof OP_LOGIN !== "undefined" && !OP_LOGIN) {
  (window.requestIdleCallback || ((f) => setTimeout(f, 1500)))(_prefetchPaginas);
}

/* ==========================================================================
   Datum typen (feedback Mark 2026-12-08: "moet je ook met getallen in kunnen vullen").
   Chrome meldt een datumveld al als gewijzigd na het eerste cijfer van het jaar (0002-12-20).
   De module reageerde daar meteen op: te vroeg, veld terug, of de fase opnieuw getekend, en
   typen lukte nooit. Nu telt een getypte datum pas bij Tab of Enter, of als je het veld verlaat.
   Een jaar van twee cijfers (20-12-26) wordt 2026. Kiezen in de kalender werkt als vanouds.
   ========================================================================== */
(() => {
  const isDatum = el => el instanceof HTMLInputElement && el.type === "date";
  const getypt = new WeakSet(), wacht = new WeakSet(), doorlaten = new WeakSet();
  function vrijgeven(el) {
    getypt.delete(el);
    if (!wacht.has(el)) return;
    wacht.delete(el);
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(el.value);
    if (m && Number(m[1]) < 100) el.value = `${2000 + Number(m[1])}-${m[2]}-${m[3]}`;
    else if (m && Number(m[1]) < 1900) { el.value = ""; toast("Die datum klopt niet. Typ hem als dag-maand-jaar, bijvoorbeeld 20-12-2026."); }
    doorlaten.add(el);
    el.dispatchEvent(new Event("change", { bubbles: true }));
    doorlaten.delete(el);
  }
  document.addEventListener("focusin", e => { if (isDatum(e.target) && !e.target.max) e.target.max = "2099-12-31"; });
  document.addEventListener("keydown", e => {
    if (!isDatum(e.target)) return;
    if (/^[0-9]$/.test(e.key) || e.key === "Backspace" || e.key === "Delete" || e.key.startsWith("Arrow")) getypt.add(e.target);
    if (e.key === "Enter") { e.preventDefault(); vrijgeven(e.target); }
    /* Tab gaat in Chrome eerst naar het kalenderknopje binnen het veld; een complete datum telt dan al */
    if (e.key === "Tab" && /^(19|20)\d\d-/.test(e.target.value)) vrijgeven(e.target);
  }, true);
  document.addEventListener("change", e => {
    const el = e.target;
    if (!isDatum(el) || doorlaten.has(el) || !getypt.has(el)) return;
    e.stopImmediatePropagation();
    wacht.add(el);
  }, true);
  document.addEventListener("focusout", e => { if (isDatum(e.target)) vrijgeven(e.target); }, true);
})();
