/* ROUTER-WRAP: dit paginascript draait opnieuw bij navigatie in het geheugen (zie js/ui.js).
   Daarom staat alles in een eigen functiebereik: zo botsen de const-namen niet met die van
   een vorige pagina en kan het script zonder herlading opnieuw. */
(() => {
/* Importlijst: elke auto die geïmporteerd wordt, verkocht of niet. Verkopers voegen een auto
   toe bij de inkoop. Elke auto loopt door zeven stappen (0 tot en met 6). Staat er een order
   met hetzelfde chassisnummer, dan werkt die automatisch mee: binnen gemeld, en bij stap 6
   het kenteken. */

const ik = kopbalk("import");
const orders = laadOrders();
const imports = laadImports();
const form = document.getElementById("f_import");
let weergave = "bord";

const orderVan = imp => orders.find(o => o.auto.chassis === imp.chassis);

/* Verwijderen (feedback Mark 2026-12-15): bijvoorbeeld als de auto via Meppel wordt
   geïmporteerd. Alleen de manager, en altijd met een tweede keer bevestigen. */
const magWeg = ik.rol === "manager";
const wegKnop = imp => magWeg ? `<button type="button" class="knop link" data-weg="${esc(imp.chassis)}" aria-label="${esc(`${imp.merk} ${imp.model}, meldcode ${meldcode(imp)} verwijderen`)}">Verwijderen</button>` : "";

function wegVenster(imp) {
  /* een lopende order leest binnenmelding en kenteken uit deze lijst en loopt zonder de auto vast */
  const o = orders.find(x => x.auto.chassis === imp.chassis && !x.vink?.afgeleverd);
  const dlg = document.createElement("dialog");
  dlg.className = "venster taak-venster";
  dlg.setAttribute("aria-labelledby", "weg_titel");
  dlg.innerHTML = `<div class="venster-kop"><div><h2 id="weg_titel">${o ? "Deze auto kan nog niet weg" : "Auto verwijderen uit de importlijst?"}</h2>
      <p>${esc([`${imp.merk} ${imp.model}`, imp.uitvoering, imp.chassis].filter(Boolean).join(" · "))}</p></div></div>
    <div class="tv-inhoud"><p class="tv-doe">${o
      ? `Hij hoort bij de order van ${esc(klantNaam(o))} (${esc(o.verkoper)}). Die order haalt de binnenmelding en het kenteken uit de importlijst. Kies eerst in fase 1 van de order een andere auto, of verwijder de order als hij niet doorgaat.`
      : "De auto verdwijnt voor iedereen uit de importlijst, met alle stappen die zijn vastgelegd. Dit kun je niet terugdraaien."}</p></div>
    <div class="venster-voet rij-knoppen">${o
      ? `<a class="knop donker" href="order.html?id=${esc(o.id)}#fase-1">Order openen</a><button type="button" class="knop" data-sluit="1">Sluiten</button>`
      : `<button type="button" class="knop donker" data-echt="1">Definitief verwijderen</button><button type="button" class="knop" data-sluit="1" autofocus>Annuleren</button>`}</div>`;
  dlg.addEventListener("close", () => dlg.remove());
  dlg.addEventListener("click", e => {
    if (e.target === dlg || e.target.dataset.sluit) { dlg.close(); return; }
    if (!e.target.dataset.echt) return;
    imports.splice(imports.indexOf(imp), 1);
    bewaarImports(imports);
    dlg.close();
    toast(`${imp.merk} ${imp.model} is verwijderd uit de importlijst.`);
    teken();
  });
  document.body.append(dlg);
  dlg.showModal();
}

function rij(imp, i) {
  const o = orderVan(imp);
  const stand = importStand(imp);
  const klaar = stand === IMPORT_STAPPEN.length;
  const volgende = IMPORT_STAPPEN[stand];
  return `<div class="imp-rij in-beeld" style="--i:${i}" id="${esc(imp.chassis)}">
    <div><div class="wie">${esc(imp.merk)} ${esc(imp.model)}</div><div class="sub">${esc([imp.uitvoering, [imp.kleur_ext, imp.kleur_int && "interieur " + imp.kleur_int.toLowerCase()].filter(Boolean).join(", "), imp.bouwjaar,
      typeof imp.km === "number" ? `${imp.km.toLocaleString("nl-NL")} km` : ""].filter(Boolean).join(" · "))}</div></div>
    <div><div class="mono">${esc(imp.chassis)}</div><div class="sub">Meldcode ${esc(meldcode(imp))}${imp.kenteken ? " · " + esc(imp.kenteken) : ""}</div></div>
    <div>${o ? `<a class="wie" href="order.html?id=${o.id}">Verkocht aan ${esc(klantNaam(o))}</a><div class="sub">${esc(o.verkoper)}</div>` : `<div class="wie">Onverkocht</div><div class="sub">Toegevoegd door ${esc(imp.toegevoegd.door)}</div>`}</div>
    <div class="imp-voortgang">${delenBalk(importDelen(imp), "Import")}
      <div class="sub">${klaar ? "Klaar: kenteken bekend" : `Stap ${stand} van 6 · ${esc(volgende)}`}</div>
      <div class="imp-stap">
        ${klaar ? "" : stand === 6
          ? `<label class="vh" for="kent_${i}">Kenteken</label><input id="kent_${i}" class="invoer" placeholder="Kenteken" data-kenteken="${esc(imp.chassis)}"><button type="button" class="knop donker" data-volgende="${esc(imp.chassis)}">Kenteken opslaan</button>`
          : `<button type="button" class="knop donker" data-volgende="${esc(imp.chassis)}">${esc(volgende)}${stand === 1 ? " gestart" : ""}</button>`}
        ${stand ? `<button type="button" class="knop link" data-terug="${esc(imp.chassis)}">Stap terugzetten</button>` : ""}
        ${wegKnop(imp)}
      </div>
    </div>
  </div>`;
}

/* Fasebord (feedback Mark 2026-12-08): een rij per stap, met de auto's die daar nu staan. Klik je
   de volgende stap aan, dan schuift de auto een rij op. Met kenteken is hij van het bord af. */
const RIJ_KOP = ["Onderweg", "Binnen", "Wachten op papieren", "Papieren binnen", "Goedkeuring RDW", "BPM-aangifte op de post", "BPM-aangifte betaald"];

function stapKnoppen(imp, i) {
  const stand = importStand(imp);
  const volgende = IMPORT_STAPPEN[stand];
  return `<div class="imp-stap">
    ${stand === 6
      ? `<label class="vh" for="kent_${i}">Kenteken</label><input id="kent_${i}" class="invoer" placeholder="Kenteken" data-kenteken="${esc(imp.chassis)}"><button type="button" class="knop donker" data-volgende="${esc(imp.chassis)}">Kenteken opslaan</button>`
      : `<button type="button" class="knop donker" data-volgende="${esc(imp.chassis)}">${esc(volgende)}${stand === 1 ? " gestart" : ""}</button>`}
    ${stand ? `<button type="button" class="knop link" data-terug="${esc(imp.chassis)}">Stap terug</button>` : ""}
    ${wegKnop(imp)}
  </div>`;
}

function kaart(imp, i) {
  const o = orderVan(imp);
  return `<article class="blok imp-kaart in-beeld" style="--i:${i}" id="${esc(imp.chassis)}">
    <div class="wie">${esc(imp.merk)} ${esc(imp.model)}</div>
    <div class="sub">${esc([imp.uitvoering, imp.kleur_ext, imp.bouwjaar].filter(Boolean).join(" · "))}</div>
    <div class="sub mono">Meldcode ${esc(meldcode(imp))} · ${esc(imp.chassis.slice(-6))}</div>
    <div class="sub">${o ? `<a href="order.html?id=${o.id}">${esc(klantNaam(o))}</a>, ${esc(o.verkoper)}` : "Onverkocht"}</div>
    ${stapKnoppen(imp, i)}
  </article>`;
}

function bord(lijst) {
  let i = 0;
  return `<div class="imp-bord">${RIJ_KOP.map((kop, stand) => {
    const hier = lijst.filter(x => !x.kenteken && importStand(x) === stand);
    return `<section class="imp-fase"><div class="imp-fase-kop"><h2>${esc(kop)} <span class="n">${hier.length}</span></h2>
        <p>Volgende stap: ${esc(eersteKlein(IMPORT_STAPPEN[stand]))}</p></div>
      <div class="imp-kaarten">${hier.length ? hier.map(x => kaart(x, i++)).join("") : `<div class="kolom-leeg">Geen auto's</div>`}</div></section>`;
  }).join("")}</div>`;
}

function teken() {
  const zoek = document.getElementById("zoek").value.trim().toLowerCase();
  const tel = { lopend: 0, klaar: 0, onverkocht: 0, alles: imports.length };
  imports.forEach(i => { if (i.kenteken) tel.klaar++; else tel.lopend++; if (!orderVan(i)) tel.onverkocht++; });
  tel.bord = tel.lopend;
  document.getElementById("weergave").innerHTML = [["bord", "Fasebord"], ["onverkocht", "Onverkocht"], ["klaar", "Kenteken bekend"], ["alles", "Alles"]]
    .map(([k, t]) => `<button type="button" data-weergave="${k}" class="${weergave === k ? "aan" : ""}" aria-pressed="${weergave === k}">${t} <span class="n">${tel[k]}</span></button>`).join("");

  const zichtbaar = imports.filter(i =>
    (weergave === "alles" || ((weergave === "lopend" || weergave === "bord") && !i.kenteken) || (weergave === "klaar" && i.kenteken) || (weergave === "onverkocht" && !orderVan(i))) &&
    (!zoek || [i.merk, i.model, i.uitvoering, i.chassis, orderVan(i) && klantNaam(orderVan(i))].join(" ").toLowerCase().includes(zoek)))
    .sort((a, b) => importStand(b) - importStand(a) || b.toegevoegd.op.localeCompare(a.toegevoegd.op));

  document.getElementById("lijst").innerHTML = weergave === "bord" ? bord(zichtbaar) : zichtbaar.length
    ? `<div class="rijen">${zichtbaar.map(rij).join("")}</div>`
    : `<div class="leeg-staat"><h2>Geen auto's in deze lijst</h2></div>`;
  const doel = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (doel) { doel.classList.add("gemarkeerd"); doel.scrollIntoView({ block: "center" }); }
}

function bijwerken(imp, wat) {
  const o = orderVan(imp);
  (imp.log ??= []).push({ op: nu(), door: ik.naam, wat });
  if (o) o.log.push({ op: nu(), door: ik.naam, wat: `Importlijst: ${eersteKlein(wat)}` });
  koppelImports(orders, imports);
  bewaarImports(imports); bewaar(orders);
  return o;
}

opDocument("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  const d = b.dataset;
  if (d.weergave) { weergave = d.weergave; history.replaceState(null, "", location.pathname); teken(); return; }
  if (b.id === "toevoegen_open") { form.hidden = false; document.getElementById("i_merk").focus(); return; }
  if (b.id === "toevoegen_dicht") { form.reset(); form.hidden = true; return; }
  if (d.volgende) {
    const imp = imports.find(i => i.chassis === d.volgende);
    const stand = importStand(imp);
    if (stand === 6) {
      const kent = kentekenOpmaak(document.querySelector(`[data-kenteken="${CSS.escape(imp.chassis)}"]`).value);
      if (!kent) { toast("Vul eerst het kenteken in."); return; }
      imp.kenteken = kent;
    }
    imp.stappen[stand] = { door: ik.naam, op: nu() };
    const o = bijwerken(imp, `${IMPORT_STAPPEN[stand]}${stand === 6 ? ": " + imp.kenteken : ""}`);
    toast(o
      ? stand === 6 ? `Kenteken staat ook in de order van ${klantNaam(o)}. De auto schuift in het overzicht naar het afleverproces.`
        : stand === 0 ? `${klantNaam(o)}: auto staat ook in de order als binnen gemeld.` : `Bijgewerkt, ook in de order van ${klantNaam(o)}.`
      : `${IMPORT_STAPPEN[stand]} vastgelegd.`, stand === 6 ? "groen" : "");
    teken();
  }
  if (d.weg && magWeg) { wegVenster(imports.find(i => i.chassis === d.weg)); return; }
  if (d.terug) {
    const imp = imports.find(i => i.chassis === d.terug);
    const stand = importStand(imp) - 1;
    if (!confirm(`"${IMPORT_STAPPEN[stand]}" terugzetten voor ${imp.merk} ${imp.model}?`)) return;
    delete imp.stappen[stand];
    if (stand === 6) delete imp.kenteken;
    const o = orderVan(imp);
    if (stand === 0 && o) delete o.vink.binnen;
    bijwerken(imp, `${IMPORT_STAPPEN[stand]} teruggezet`);
    toast("Teruggezet. Dat staat in het logboek.");
    teken();
  }
});

form.addEventListener("submit", e => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(form));
  v.chassis = v.chassis.trim().toUpperCase();
  if (imports.some(i => i.chassis === v.chassis)) { toast("Dit chassisnummer staat al in de importlijst."); return; }
  imports.unshift({ ...v, bouwjaar: Number(v.bouwjaar), km: Number(v.km), toegevoegd: { door: ik.naam, op: nu() }, stappen: {}, log: [{ op: nu(), door: ik.naam, wat: "Toegevoegd aan de importlijst" }] });
  koppelImports(orders, imports);
  bewaarImports(imports);
  form.reset(); form.hidden = true;
  weergave = "lopend";
  toast(`${v.merk} ${v.model} staat in de importlijst. Verkoop je hem, kies hem dan bij fase 1 van de order.`);
  teken();
});

document.getElementById("zoek").addEventListener("input", teken);
teken();

})();
