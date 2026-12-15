/* Orderdetail: één auto, één fase tegelijk. Kies de fase in de stappenbalk; elke fase is
   één checklist met dezelfde regel per punt. Rechts staan open punten, klantcontact en logboek.
   Een afgeronde fase blijft te herstellen door wie hem mag invullen; elke wijziging komt in
   het logboek. Een nieuwe order staat alleen in het geheugen van de pagina tot de verkoper op
   "Opslaan als concept" of "Opslaan" klikt; daarna is hij een concept tot fase 1 is ingevuld
   en opgeslagen. */

const ik = kopbalk("");
const orders = laadOrders();
const params = new URLSearchParams(location.search);
const hoofd = document.getElementById("order");


/* ---------- nieuwe order ---------- */
if (params.get("nieuw") && VERKOOP_ROLLEN.includes(ik.rol)) {
  /* intern nummer; het echte ordernummer vult de verkoper in fase 1 in. De order staat op je
     eigen naam (was: de eerste verkoper van de lijst) en wordt nog niet opgeslagen: dat gebeurt
     pas met "Opslaan als concept" of "Opslaan" (feedback Mark 2026-11-25). */
  const nummer = `N${Date.now()}`;
  /* handel (alleen afleverformulier) en zonder werkplaats hebben een eigen ingang in het menu (feedback Mark 2026-12-08) */
  const alsHandel = params.get("soort") === "handel";
  orders.push({
    id: nummer, ordernummer: "", type: alsHandel ? "handel" : "nieuw", voorraad: alsHandel ? null : "winkel", verkoper: ik.naam, aangemaakt: nu(), concept: true,
    ...(params.get("zonderwp") && !alsHandel ? { zonderWerkplaats: true } : {}),
    klant: {}, auto: {}, accessoires: [], vink: {}, contact: [], opmerkingen: [],
    log: [{ op: nu(), door: ik.naam, wat: "Order aangemaakt" }]
  });
  ONBEWAARD.add(nummer);
}

const o = orders.find(x => x.id === (params.get("id") || orders[orders.length - 1]?.id));
const nogNietOpgeslagen = () => !!o && ONBEWAARD.has(o.id);
/* de nieuwe order naar de database: vanaf nu bewaart elke wijziging zichzelf, zoals bij elk concept */
function vastleggen() {
  if (!nogNietOpgeslagen()) return;
  conceptVastleggen(o.id);
  history.replaceState(null, "", `order.html?id=${o.id}${location.hash}`);
}
/* terug naar de pagina waar je de order opende (feedback Mark 2026-12-10), niet altijd de startpagina */
const terug = terugDoel(ik);
if (!o) hoofd.innerHTML = `<p>Deze order bestaat niet (meer). <a href="${terug.href}">Terug</a></p>`;

function nrUit(s) { return s === "ott" ? "ott" : Number(s); }
const lopend = s => s === "oranje" || s === "rood";

/* Welke fase staat open: uit de link (#fase-3), anders de lopende fase die jij mag doen
   (te laat eerst), anders de eerste lopende, anders de laatst afgeronde. */
function startFase() {
  const m = location.hash.match(/^#fase-(.+)$/);
  if (m) { const nr = nrUit(m[1]); if (FASES.some(f => f.nr === nr) && faseStatus(o, nr) !== "nvt") return nr; }
  const actief = FASES.filter(f => lopend(faseStatus(o, f.nr)));
  const mijn = actief.filter(f => magBewerken(ik, o, f.nr));
  const rood = l => l.find(f => faseStatus(o, f.nr) === "rood");
  const keuze = rood(mijn) || mijn[0] || rood(actief) || actief[0];
  if (keuze) return keuze.nr;
  const groen = FASES.filter(f => faseStatus(o, f.nr) === "groen");
  return (groen[groen.length - 1] || FASES[0]).nr;
}

let gekozen = o ? startFase() : null;
let vorigeGekozen = null;
let heelLogboek = false;

/* ---------- wijzigen: bewaren, loggen en melden wat er groen werd ---------- */

function alleStatussen() { return Object.fromEntries(FASES.map(f => [f.nr, faseStatus(o, f.nr)])); }

function wijzig(fn, logtekst) {
  const voor = alleStatussen();
  if (nogNietOpgeslagen()) onbewaardGewijzigd = true;
  fn();
  if (logtekst) o.log.push({ op: nu(), door: ik.naam, wat: logtekst });
  const imports = laadImports();
  if (koppelImports(orders, imports)) bewaarImports(imports);
  const na = alleStatussen();
  for (const f of FASES) {
    if (voor[f.nr] !== "groen" && na[f.nr] === "groen") {
      o.log.push({ op: nu(), door: ik.naam, wat: `Fase ${faseLabel(f.nr)} afgerond` });
      const volgende = FASES.find(v => voor[v.nr] === "grijs" && na[v.nr] !== "grijs");
      toast(volgende
        ? `Fase ${faseLabel(f.nr)} is groen. ${ROLLEN[volgende.eigenaar]} krijgt een melding: fase ${faseLabel(volgende.nr)} kan starten.`
        : `Fase ${faseLabel(f.nr)} is groen.`, "groen");
    }
  }
  bewaar(orders);
  /* opnieuw tekenen na de focusverplaatsing, zodat Tab naar het volgende veld blijft werken */
  setTimeout(() => { const id = document.activeElement?.id; teken(); if (id) document.getElementById(id)?.focus(); });
}

/* ---------- één punt: bolletje, label met uitleg, invoer rechts ---------- */

function waardeTekst(p, w) {
  if (w === undefined || w === null || w === "") return "Nog niet ingevuld";
  if (p.soort === "datum") return datumKort(w);
  if (p.soort === "tijd") return w.replace(":", ".");
  if (p.soort === "blok") return blokTekst(w);
  if (p.eenheid === "€") return bedrag(w);
  if (p.eenheid) return `${Number(w).toLocaleString("nl-NL")} ${p.eenheid}`;
  if (p.soort === "keuze") return p.opties[w] || w;
  return w;
}

function puntHtml(p, mag) {
  /* na de factuuraanvraag ligt de afleverdatum vast; wijzigen gaat via de administratie */
  const vast = !!o.vink.factuur && ["afleverdatum", "aflevertijd"].includes(p.key);
  const magWijzigen = mag && vast;
  if (vast) mag = false;
  /* een datum die nog volgt (aanvraag bij de werkplaats) telt mee voor het opslaan, maar krijgt geen vinkje */
  const klaar = puntKlaar(o, p) && !(p.volgt && !lees(o, p.pad));
  const id = `p_${p.key}`;
  const v = o.vink[p.key];
  const lbl = esc(p.label);
  const dl = `data-label="${lbl}"`;
  const wieWanneer = v ? `${v.door}, ${tijdstip(v.op)}${v.bestand ? " · " + v.bestand : ""}` : "";
  const neutraal = p.soort === "info" || p.soort === "lijst";

  let meta = !p.verplicht ? `Optioneel${p.hint ? ". " + p.hint : ""}` : (!klaar && p.hint ? p.hint : "");
  let metaRood = "", ctl = "", onder = "", breed = false, labelFor = true;

  switch (p.soort) {
    case "tekst": case "getal": case "datum": case "tijd": {
      const w = lees(o, p.pad);
      const euro = p.eenheid === "€";
      const type = euro ? "text" : ({ getal: "number", datum: "date", tijd: "time" }[p.soort] || "text");
      const val = euro ? bedrag(w) : (w ?? "");
      const min = p.key === "afleverdatum" ? `min="${vroegsteAflevering(o)}"` : "";
      ctl = mag
        ? `<input id="${id}" class="invoer ${p.soort === "tekst" ? "" : "half"}" type="${type}" ${min} ${euro ? 'inputmode="decimal"' : ""} data-pad="${p.pad}" data-soort="${euro ? "bedrag" : p.soort}" ${dl} value="${esc(val)}">`
        : `<span class="waarde">${esc(waardeTekst(p, w))}</span>`;
      break;
    }
    case "blok": {
      const w = lees(o, p.pad) ?? "";
      ctl = mag
        ? `<select id="${id}" class="invoer" data-pad="${p.pad}" ${dl}><option value="">Kies een blok</option>${Object.keys(AFLEVERBLOKKEN).map(k => `<option value="${k}" ${k === w ? "selected" : ""}>${blokTekst(k)}</option>`).join("")}</select>`
        : `<span class="waarde">${esc(waardeTekst(p, w))}</span>`;
      break;
    }
    case "keuze": {
      const w = lees(o, p.pad) ?? "";
      ctl = mag
        ? `<select id="${id}" class="invoer" data-pad="${p.pad}" ${dl}><option value="">Kies</option>${Object.entries(p.opties).map(([k, t]) => `<option value="${esc(k)}" ${k === w ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>`
        : `<span class="waarde">${esc(waardeTekst(p, w))}</span>`;
      break;
    }
    case "klantsoort": {
      const w = klantSoort(o);
      labelFor = false;
      meta = o.klant?.soort ? "" : "Gekozen op basis van de offerte, het verkoopkanaal of de bedrijfsnaam. Klopt het niet, zet het dan om.";
      ctl = mag
        ? `<div class="janee" role="group" aria-labelledby="l_${p.key}">${Object.entries(KLANTSOORTEN).map(([k, t]) =>
          `<button type="button" id="${id}_${k}" data-klantsoort="${k}" class="${w === k ? "aan" : ""}" aria-pressed="${w === k}">${t}</button>`).join("")}</div>`
        : `<span class="waarde">${KLANTSOORTEN[w]}</span>`;
      break;
    }
    case "janee": {
      const w = lees(o, p.pad);
      labelFor = false;
      ctl = mag
        ? `<div class="janee" role="group" aria-labelledby="l_${p.key}">${[["1", "Ja", true], ["0", "Nee", false]].map(([k, t, b]) =>
          `<button type="button" id="${id}_${k}" data-janee="${p.pad}" data-w="${k}" ${dl} class="${w === b ? "aan" : ""}" aria-pressed="${w === b}">${t}</button>`).join("")}</div>`
        : `<span class="waarde">${w === true ? "Ja" : w === false ? "Nee" : "Nog niet gekozen"}</span>`;
      break;
    }
    case "vink":
      labelFor = false;
      if (klaar) { meta = wieWanneer; if (mag) ctl = `<button type="button" class="knop" id="${id}" data-terug="${p.key}" ${dl}>Terugzetten</button>`; }
      else if (mag) {
        const geblokt = actieGeblokt(p.key);
        if (geblokt) meta = geblokt;
        ctl = `<button type="button" class="knop ${p.key === "wp_klaar" ? "donker" : ""} ${geblokt ? "uit" : ""}" id="${id}" data-vink="${p.key}" ${dl} ${geblokt ? 'aria-disabled="true"' : ""}>${p.key === "wp_klaar" ? "Werkplaatsklaar" : "Afvinken"}</button>`;
      }
      break;
    case "actie":
      labelFor = false;
      if (klaar) { meta = wieWanneer; if (mag) ctl = `<button type="button" class="knop" id="${id}" data-terug="${p.key}" ${dl}>Terugzetten</button>`; }
      else if (mag) {
        const geblokt = actieGeblokt(p.key);
        if (geblokt) meta = geblokt;
        ctl = `<button type="button" class="knop donker ${geblokt ? "uit" : ""}" id="${id}" data-actie="${p.key}" ${dl} ${geblokt ? 'aria-disabled="true"' : ""}>${esc(p.knop)}</button>`;
      }
      break;
    case "upload": {
      /* het bestand zelf staat in de database (aflever.bestanden); in de order alleen wie, wanneer en de naam.
         Een oud vinkje zonder bestand ("staat in CarIt") blijft gelden */
      const bron = v?.fleetVan ? orders.find(x => x.id === v.fleetVan) : null;
      if (klaar) meta = v.bestand ? wieWanneer
        : v.fleetVan ? `Fleetorder: zelfde contract als order ${bron?.ordernummer || v.fleetVan}${bron?.vink.contract?.bestand ? "" : ", daar staat geen bestand (meer)"}`
        : `${wieWanneer} · afgevinkt als: staat in CarIt`;
      const open = v?.bestand ? `<button type="button" class="knop" data-open-bestand="${p.key}">Openen en printen</button>`
        : bron?.vink.contract?.bestand ? `<button type="button" class="knop" data-open-bestand="${p.key}" data-van="${esc(bron.id)}">Openen en printen</button>` : "";
      const up = mag && !p.alleenLezen && !o.gewist
        ? `<label class="knop ${klaar ? "" : "donker"}" for="${id}">${v?.bestand ? "Vervangen" : "Uploaden"}</label><input type="file" id="${id}" class="vh" accept="application/pdf,image/jpeg,image/png" data-upload="${p.key}" ${dl}>`
        : "";
      if (open || up) ctl = `<div class="rij-knoppen">${open}${up}</div>`;
      labelFor = false;
      break;
    }
    case "klaarmail": {
      /* de mail "uw auto staat klaar": status hier, versturen of overslaan in het venster (ui.js) */
      labelFor = false;
      const km = o.klaarmail, gedaan = klaarmailGedaan(o), verstuurd = gedaan && km.status === "verstuurd";
      if (verstuurd) meta = `Verstuurd door ${km.door}, ${tijdstip(km.op)}.`;
      else if (gedaan) meta = `Overgeslagen door ${km.door}, ${tijdstip(km.op)}.`;
      else if (!klaarmailGepland(o)) meta = "Optioneel. Kan zodra de auto binnen en werkplaatsklaar is en de afleverdatum met tijdsblok gepland staat.";
      else if (!klaarmailKan(o)) meta = "Optioneel. Kan zodra de werkplaats de auto klaar heeft gemeld.";
      else meta = `Optioneel. Vanaf ${datumKort(klaarmailVanaf(o))}, 2 dagen voor de aflevering, staat dit als taak bij ${o.verkoper}. Eerder versturen kan hier.`;
      if (klaarmailKan(o) && (mag || verstuurd)) ctl = `<button type="button" class="knop" id="${id}" data-klaarmail="1">${verstuurd ? "Bekijken" : gedaan ? "Alsnog versturen" : "Bekijken en versturen"}</button>`;
      break;
    }
    case "tekstvak": {
      breed = true;
      const w = lees(o, p.pad);
      onder = mag
        ? `<textarea id="${id}" class="invoer" data-pad="${p.pad}" ${dl}>${esc(w)}</textarea>`
        : `<p>${esc(w || "Nog niets ingevuld")}</p>`;
      if (!mag) labelFor = false;
      break;
    }
    case "info":
      labelFor = false;
      meta = p.tekst;
      break;
    case "lijst": {
      breed = true; labelFor = false;
      if (p.alleenLezen) mag = false;
      meta = o.accessoires.length ? (p.alleenLezen ? p.hint : "") : "Geen accessoires.";
      onder = (o.accessoires.length ? `<ul class="lijstje">${o.accessoires.map((a, i) => `<li><span>${esc(a.naam)}</span>${mag ? `<button type="button" class="knop link" data-weg="${i}">Verwijderen</button>` : ""}</li>`).join("")}</ul>` : "")
        + (mag ? `<div class="toevoegen"><label class="vh" for="nieuw_acc">Accessoire toevoegen</label><input id="nieuw_acc" class="invoer" placeholder="Bijvoorbeeld: trekhaak, inclusief montage"><button type="button" class="knop" id="acc_toevoegen">Toevoegen</button></div>` : "");
      if (!onder) breed = false;
      break;
    }
    case "regels": {
      breed = true; labelFor = false;
      const regels = o.werkplaatsregels || [];
      const magRegels = mag && !p.alleenLezen;
      if (!regels.length && p.alleenLezen) meta = "Geen regels voor de werkplaats.";
      onder = (regels.length ? `<ul class="lijstje">${regels.map((r, i) => `<li><span>${esc(r)}</span>${magRegels ? `<button type="button" class="knop link" data-regel-weg="${i}">Verwijderen</button>` : ""}</li>`).join("")}</ul>` : "")
        + (magRegels ? `<div class="toevoegen"><label class="vh" for="nieuwe_regel">Regel toevoegen</label><input id="nieuwe_regel" class="invoer" placeholder="Bijvoorbeeld: krasje linksvoor bijlakken"><button type="button" class="knop" id="regel_toevoegen">Toevoegen</button></div>` : "");
      if (!onder) breed = false;
      break;
    }
    case "onderdelen": {
      labelFor = false;
      if (!o.accessoires.length) { meta = "Geen accessoires in de order, niets te bestellen."; break; }
      breed = true;
      const grens = wpDeadline(o) || (o.levertijd && plusDagen(o.levertijd, -2));
      if (grens && o.accessoires.some(a => a.verwacht > grens))
        metaRood = `Een onderdeel komt pas na ${datumKort(grens)} binnen, de dag dat de werkplaats klaar moet zijn. Serviceadviseur en afleverspecialist krijgen een melding.`;
      const vak = (a, i, veld, naam) => mag
        ? `<label><input type="checkbox" data-acc="${i}" data-veld="${veld}" ${a[veld] ? "checked" : ""}><span class="vh">${naam}: ${esc(a.naam)}</span></label>`
        : (a[veld] ? "Ja" : "Nee");
      onder = `<table class="tabel"><thead><tr><th>Onderdeel</th><th>Besteld</th><th>Verwacht binnen</th></tr></thead><tbody>
        ${o.accessoires.map((a, i) => `<tr class="${grens && a.verwacht > grens ? "te-laat" : ""}"><td>${esc(a.naam)}${/all.?season|allseason|winterband/i.test(a.naam || "") ? `<div class="meta">Bandenmaat: ${esc(o.auto.banden || "nog niet ingevuld door de verkoop")}</div>` : ""}</td>
          <td>${vak(a, i, "besteld", "Besteld")}</td>
          <td>${mag ? `<label class="vh" for="acc_${i}_verwacht">Verwacht binnen: ${esc(a.naam)}</label><input id="acc_${i}_verwacht" class="invoer" type="date" data-acc="${i}" data-veld="verwacht" value="${a.verwacht || ""}">` : esc(a.verwacht ? datumKort(a.verwacht) : "Onbekend")}</td>
</tr>`).join("")}
        </tbody></table>`;
      break;
    }
    case "importkeuze": {
      const imports = laadImports();
      const vrij = imports.filter(i => i.chassis === o.auto.chassis || !orders.some(x => x !== o && x.auto.chassis === i.chassis));
      const imp = imports.find(i => i.chassis === o.auto.chassis);
      if (imp) meta = `${imp.merk} ${imp.model} ${imp.uitvoering}, ${imp.kleur_ext}, ${imp.bouwjaar}. Meldcode ${meldcode(o)}.`;
      ctl = mag
        ? `<select id="${id}" class="invoer" data-importkeuze="1" ${dl}><option value="">Kies een auto</option>${vrij.map(i => `<option value="${esc(i.chassis)}" ${i.chassis === o.auto.chassis ? "selected" : ""}>${esc(`${i.merk} ${i.model}, ${i.kleur_ext} · ${i.chassis.slice(-6)}`)}</option>`).join("")}</select>`
        : `<span class="waarde">${esc(o.auto.chassis || "Nog niet gekozen")}</span>`;
      if (mag) onder = `<a class="knop link" href="import.html">Staat hij er niet tussen? Voeg hem toe aan de importlijst</a>`;
      breed = mag;
      break;
    }
    case "premiekeuze": {
      /* de gekozen premie wordt met bedrag en code in de order vastgelegd, zodat een latere
         wijziging in de premielijst een verkochte auto niet meer raakt */
      const keus = o.premie;
      const lijst = o.auto.model ? premiesVoor(o.auto.model, o.auto.uitvoering) : [];
      const tekst = x => premieLabel(x);
      if (!o.auto.model) { meta = "Kies eerst een model."; labelFor = false; break; }
      if (keus?.id === "geen") meta = "De klant krijgt geen premie uit de premielijst.";
      else if (keus) meta = `Premiecode ${keus.code}${keus.tot ? `, geldig tot en met ${datumKort(keus.tot)}` : ""}.${keus.reg ? ` Kenteken uiterlijk ${datumKort(keus.reg)} op naam, anders vervalt de premie.` : ""}`;
      else meta = lijst.length ? `Optioneel. ${lijst.length} ${lijst.length === 1 ? "premie" : "premies"} voor de ${o.auto.model} in de premielijst van de manager.` : `Geen premie voor de ${o.auto.model} in de premielijst.`;
      if (!mag) { ctl = `<span class="waarde">${esc(keus?.id === "geen" ? "Geen premie" : keus ? tekst(keus) : "Nog niet gekozen")}</span>`; break; }
      if (!lijst.length && !keus) { labelFor = false; break; }
      const opties = [...lijst];
      if (keus && keus.id !== "geen" && !opties.some(x => x.id === keus.id)) opties.unshift(keus);
      ctl = `<select id="${id}" class="invoer" data-premie="1" ${dl}><option value="">Kies een premie</option>${opties.map(x => `<option value="${esc(x.id)}" ${x.id === keus?.id ? "selected" : ""}>${esc(tekst(x))}</option>`).join("")}<option value="geen" ${keus?.id === "geen" ? "selected" : ""}>Geen premie</option></select>`;
      break;
    }
    case "import": {
      labelFor = false;
      const imp = laadImports().find(i => i.chassis === o.auto.chassis);
      const stand = importStand(imp);
      meta = o.auto.kenteken ? "Uit de importlijst." : imp ? `Importlijst: ${eersteKlein(IMPORT_STAPPEN[stand])}, stap ${stand} van 6.` : "Deze auto staat niet in de importlijst.";
      ctl = o.auto.kenteken ? `<span class="waarde">${esc(o.auto.kenteken)}</span>` : `<a class="knop" href="import.html#${esc(o.auto.chassis || "")}">Naar de importlijst</a>`;
      break;
    }
    case "poets": {
      labelFor = false;
      const pt = o.poets || {};
      const vorm = pt.vorm || (o.mastercare ? "Mastercare" : "Standaard");
      if (pt.gedaan) meta = `Gepoetst. ${vorm}, ${datumKort(pt.datum)}.`;
      else if (pt.datum && o.afleverdatum && pt.datum > o.afleverdatum) metaRood = `De poetsbeurt staat na de aflevering van ${datumKort(o.afleverdatum)}. Plan hem eerder in.`;
      else if (pt.datum && dagenTot(pt.datum) < 1) metaRood = "Minder dan 24 uur van tevoren ingepland. Dat kost extra.";
      ctl = mag
        ? `<label class="vh" for="${id}">Poetsdatum</label><input id="${id}" class="invoer half" type="date" data-poets="datum" value="${pt.datum || ""}">
           <label class="vh" for="${id}_vorm">Poetsvorm</label><select id="${id}_vorm" class="invoer half" data-poets="vorm">${["Mastercare", "Standaard"].map(x => `<option ${x === vorm ? "selected" : ""}>${x}</option>`).join("")}</select>`
        : `<span class="waarde">${pt.datum ? `${datumKort(pt.datum)} · ${vorm}` : "Nog niet ingepland"}</span>`;
      break;
    }
  }

  /* uitleg die van de rest van de order afhangt */
  if (p.key === "afleverdatum" && !vast) {
    const vr = o.vervroeging;
    meta = o.zonderWerkplaats
      ? "Zonder werkplaats: je kiest de datum vrij, er zitten geen werkdagen tussen."
      : `Vroegst ${datumKort(vroegsteAflevering(o))}: ${o.vink.binnen ? "binnen" : "vanaf binnenkomst"} plus ${wpDagen()} werkdagen werkplaats plus ${VERKOOP_DAGEN} werkdagen verkoop. Eerder kan alleen als de werkplaats akkoord geeft.`;
    if (vr?.status === "open") metaRood = `Aangevraagd bij de werkplaats: ${datumKort(vr.datum)}, ${blokTekst(vr.blok)}. ${o.concept ? "Opslaan kan al" : "De order loopt door"}: keurt de werkplaats goed, dan staat deze datum er vanzelf in. Bij afkeuren krijg je een taak.`;
    else if (vr?.status === "afgewezen" && !o.afleverdatum) metaRood = `De werkplaats heeft ${datumKort(vr.datum)} afgewezen${vr.reactie ? `: ${vr.reactie}` : ""}. Kies een datum vanaf ${datumKort(vroegsteAflevering(o))}.`;
    else if (vr?.status === "akkoord" && o.afleverdatum === vr.datum) meta = `Eerder afleveren goedgekeurd door ${vr.beoordeeldDoor}.`;
    if (vr?.status === "open" && mag) { breed = true; onder = `<button type="button" class="knop link" id="vv_intrekken">Aanvraag intrekken</button>`; }
    if (mag && vr?.status !== "open" && !o.zonderWerkplaats) {
      breed = true;
      onder = `<details class="vervroeg"><summary>Eerder nodig? Vraag het de werkplaats</summary><div class="wijziging">
        <label class="vh" for="vv_datum">Gewenste afleverdatum</label><input id="vv_datum" class="invoer half" type="date" min="${plusDagen(naarIso(vandaag()), 1)}" max="${plusDagen(vroegsteAflevering(o), -1)}">
        <label class="vh" for="vv_blok">Tijdsblok</label><select id="vv_blok" class="invoer half">${Object.keys(AFLEVERBLOKKEN).map(k => `<option value="${k}">${blokTekst(k)}</option>`).join("")}</select>
        <label class="vh" for="vv_reden">Waarom eerder</label><input id="vv_reden" class="invoer" placeholder="Bijvoorbeeld: klant gaat op vakantie">
        <button type="button" class="knop" id="vv_sturen">Aanvragen bij de werkplaats</button></div></details>`;
    }
  }
  if (p.key === "afleverdatum" && vast) {
    meta = `Bevestigd bij de factuuraanvraag. Wijzigen gaat via de administratie.`;
    if (magWijzigen) {
      breed = true;
      onder = `<div class="wijziging">
        <label class="vh" for="wijz_datum">Nieuwe afleverdatum</label><input id="wijz_datum" class="invoer half" type="date" value="${o.afleverdatum}">
        <label class="vh" for="wijz_blok">Nieuw tijdsblok</label><select id="wijz_blok" class="invoer half">${Object.keys(AFLEVERBLOKKEN).map(k => `<option value="${k}" ${k === o.aflevertijd ? "selected" : ""}>${blokTekst(k)}</option>`).join("")}</select>
        <label class="vh" for="wijz_reden">Reden</label><input id="wijz_reden" class="invoer" placeholder="Reden van de wijziging (verplicht)">
        <button type="button" class="knop" id="wijz_sturen">Wijziging naar administratie</button></div>`;
    }
  }
  if (p.key === "te_betalen") {
    if (btwControleNodig(o)) {
      metaRood = "Zakelijke order uit de offertemodule: dit bedrag kwam exclusief btw en afgerond op hele euro's binnen. Vul hier het bedrag inclusief btw in; dat gaat naar de administratie.";
      if (mag) { breed = true; onder = `<button type="button" class="knop" id="btw_klopt">Dit bedrag is al inclusief btw</button>`; }
    } else if (typeof o.te_betalen_excl === "number") meta = `Inclusief btw, zo gaat het naar de administratie. Exclusief btw is het ${bedrag(o.te_betalen_excl)}.`;
  }
  if (p.key === "wp_deadline") {
    const weekend = o.afleverdatum && wpDeadline(o) !== plusDagen(o.afleverdatum, -2);
    meta = o.afleverdatum ? `${wpKlaarTekst(o)}, 48 uur voor de aflevering${weekend ? ". Dat valt in het weekend, dus de vrijdag ervoor" : ""}. Dit ziet de serviceadviseur in zijn agenda.` : "Volgt uit de afleverdatum.";
  }
  if (p.key === "i_kenteken" && o.inruil?.kenteken) {
    if (o.inruil.merk) meta = `RDW: ${o.inruil.merk} ${o.inruil.model || ""}`.trim();
    else if (o.inruil.rdw === false) metaRood = "Niet gevonden bij de RDW. Controleer het kenteken.";
  }
  if (p.key === "kenteken" && o.vink.kent_aangevraagd && !o.auto.kenteken) {
    const d = -dagenTot(o.vink.kent_aangevraagd.op.slice(0, 10));
    const t = `Aangevraagd ${relatief(o.vink.kent_aangevraagd.op.slice(0, 10))}.`;
    if (d > 4) metaRood = `${t} Normaal duurt het 1 tot 4 dagen.`; else meta = t;
  }

  /* een lege waarde is geen inhoud: rustiger dan een ingevulde waarde */
  ctl = ctl.replace('<span class="waarde">Nog ', '<span class="waarde leeg">Nog ');
  const labelTag = labelFor && ctl + onder ? `<label class="lbl" id="l_${p.key}" for="${id}">${lbl}</label>` : `<span class="lbl" id="l_${p.key}">${lbl}</span>`;
  return `<div class="punt ${klaar && !neutraal ? "klaar" : ""} ${p.verplicht ? "" : "optioneel"} ${neutraal ? "info" : ""} ${breed ? "breed" : ""}">
    <span class="bol">${neutraal ? icoon("info", 18) : klaar ? icoon("vink", 12) : ""}</span>
    <div>${labelTag}${meta ? `<div class="meta">${esc(meta)}</div>` : ""}${metaRood ? `<div class="meta rood">${esc(metaRood)}</div>` : ""}</div>
    <div class="ctl">${ctl}</div>
    ${onder ? `<div class="onder">${onder}</div>` : ""}
  </div>`;
}

function actieGeblokt(key) {
  if (key === "binnen" && !(o.afleverdatum && o.aflevertijd) && !vervroegingOpen(o)) return "Plan eerst de afleverdatum en het tijdsblok. Die leg je vast bij binnenkomst.";
  if (key === "factuur" && handel(o)) {
    const open = openPunten(o, 1).filter(p => p.key !== "factuur");
    if (open.length) return `Vul eerst in: ${open.slice(0, 4).map(p => eersteKlein(p.label)).join(", ")}${open.length > 4 ? ` en nog ${open.length - 4}` : ""}.`;
  }
  if (key === "factuur" && !handel(o) && !(o.auto.kenteken && o.afleverdatum && o.aflevertijd)) return "Kan pas als kenteken, afleverdatum en tijdsblok er zijn.";
  if (key === "factuur" && o.heeftDeal && !String(o.deal?.toegezegd || "").trim()) return "Vul bij fase 1 in wie de speciale deal heeft toegezegd. Dat staat in het afleverformulier.";
  if (key === "factuur" && btwControleNodig(o)) return "Controleer eerst het toe te betalen bedrag in fase 1: bij deze zakelijke order kwam het exclusief btw binnen, de administratie heeft het inclusief btw nodig.";
  if (key === "factuur" && !o.ordernummer) return "Vul eerst het CarIt-ordernummer in bij fase 1. Zonder dat nummer kan VA het afleverformulier niet verwerken.";
  if (key === "factuur" && typeof o.auto.km !== "number") return "Vul eerst de actuele kilometerstand in. Die staat in het afleverformulier voor VA.";
  if (key === "factuur" && factuurNaar(o) !== "verkoper" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(factuurMail(o).trim()))
    return factuurNaar(o) === "ander" ? "Vul het e-mailadres voor de factuur in." : "De klant heeft geen geldig e-mailadres. Vul het in bij fase 1 of kies een ander e-mailadres voor de factuur.";
  if (key === "afgeleverd" && faseStatus(o, 3) !== "groen") return "Kan pas als fase 3 rond is: kenteken, afspraak en factuur.";
  /* werkplaatsklaar is de afsluiting van fase 4: eerst inplannen, laden en tanken */
  if (key === "wp_klaar") {
    const open = openPunten(o, 4).filter(p => p.key !== "wp_klaar");
    if (open.length) return `Kan pas als de rest van de werkplaats klaar is: ${open.map(p => p.label.toLowerCase()).join(", ")}.`;
    if (wachtOpVerkoper(o).length) return `Kan pas na de reactie van ${o.verkoper} op de opmerking van de werkplaats.`;
  }
  return "";
}

/* ---------- de gekozen fase ---------- */

function faseHtml(f) {
  const status = faseStatus(o, f.nr);
  const punten = puntenVoor(o, f.nr);
  const verplicht = punten.filter(p => p.verplicht);
  const gedaan = verplicht.filter(p => puntKlaar(o, p)).length;
  const magRol = magBewerken(ik, o, f.nr);
  const mag = magRol && (lopend(status) || status === "groen");
  const eigenaar = persoonVanRol(o, f.eigenaar);
  const wie = lopend(status) ? (eigenaar === ik.naam ? "Jij bent aan zet" : `${eigenaar} is aan zet`) : `${eigenaar}, ${ROLLEN[f.eigenaar].toLowerCase()}`;
  const pct = verplicht.length ? Math.round(gedaan / verplicht.length * 100) : 100;

  const m = [];
  if (f.nr === 1 && o.concept) m.push(nogNietOpgeslagen()
    ? `<div class="melding oranje"><b>Nog niet opgeslagen.</b> Deze order bestaat pas als je onderaan op Opslaan als concept of op Opslaan klikt. Ga je eerder weg, dan is hij weg.</div>`
    : `<div class="melding oranje"><b>Concept.</b> Deze order staat nog niet in het overzicht. Vul alles in en klik onderaan op Opslaan.</div>`);
  if (status === "rood") m.push(`<div class="melding rood"><b>Te laat.</b> ${esc(waaromTeLaat(o, f.nr))}.</div>`);
  if (!magRol && status !== "grijs") m.push(`<div class="melding met-icoon">${icoon("oog", 20)}<div><b>Alleen meelezen.</b> Deze fase is van ${esc(eigenaar)} (${ROLLEN[f.eigenaar].toLowerCase()}).${lopend(status) ? " Mist er iets? Plaats rechts een open punt." : ""}</div></div>`);
  if (o.heropend?.[f.nr]) m.push(`<div class="melding oranje">Heropend door ${esc(o.heropend[f.nr].door)}, ${tijdstip(o.heropend[f.nr].op)}.${magRol ? `<button type="button" class="knop" data-afronden="${f.nr}">Opnieuw afronden</button>` : ""}</div>`);
  if (status === "groen") {
    const af = [...o.log].reverse().find(l => l.wat === `Fase ${faseLabel(f.nr)} afgerond`);
    m.push(`<div class="melding groen">Afgerond${af ? ` door ${esc(af.door)}, ${tijdstip(af.op)}` : ""}.${magRol ? " Iets verkeerd ingevuld? Je kunt het hieronder herstellen; elke wijziging komt in het logboek." : ""}${ik.rol === "manager" ? `<button type="button" class="knop" data-heropen="${f.nr}">Fase heropenen</button>` : ""}</div>`);
  }
  if (status === "grijs") {
    const kop = f.nr === 5 ? "Je kunt de aflevering nog niet voorbereiden." : `Fase ${faseLabel(f.nr)} is nog niet begonnen.`;
    m.push(`<div class="melding slot">${icoon("slot", 20)}<div><b>${kop}</b> ${waaromOpSlot(o, f.nr).map(esc).join(" ")}</div></div>`);
  }
  if (f.nr === 5) {
    const wp = o.opmerkingen.filter(x => x.open && [2, 4].includes(x.fase));
    if (wp.length) m.push(`<div class="melding oranje"><b>Open punten van de werkplaats</b><br>${wp.map(x => esc(x.tekst)).join("<br>")}</div>`);
  }
  if (f.nr === 3 || f.nr === 5) {
    const d = verkoopDelen(o);
    m.push(`<div class="balk-blok"><div class="veld-lbl">Voortgang verkoop en aflevering</div>${delenBalk(d, "Verkoop en aflevering")}<div class="delen-labels">${d.map(x => `<span class="${x.klaar ? "af" : x.open ? "nu" : ""}">${x.nr}. ${esc(x.label)}</span>`).join("")}</div></div>`);
  }
  /* het CarIt-ordernummer goed zichtbaar voor de serviceadviseur (feedback Mark) */
  if (f.nr === 2) m.push(`<div class="melding ordernr"><span>Ordernummer CarIt</span><b>${esc(o.ordernummer || "Nog niet ingevuld door de verkoop")}</b></div>`);
  if (f.nr === "ott") m.push(`<div class="melding">Loopt tegelijk met fase 4. Aflevering kan pas groen als de OTT-code er is.</div>`);

  const groepen = [...new Set(punten.map(p => p.groep))];
  let voet = "";
  if (f.nr === 2 && mag) voet = `<div class="fase-voet stapel">
      <label class="veld-lbl" for="afwijking">Afwijking melden</label>
      <textarea id="afwijking" class="invoer" placeholder="Bijvoorbeeld: trekhaak niet leverbaar, komt over drie weken"></textarea>
      <button type="button" class="knop" id="afwijking_melden">Melden aan verkoper en afleverspecialist</button></div>`;
  /* auto staat al op de winkel: briefje voor de voorruit meteen te printen (feedback Mark) */
  const briefje = f.nr === 1 && o.voorraad === "winkel" ? `<a class="knop" href="briefje.html?id=${o.id}" target="_blank">Print briefje voorruit</a>` : "";
  if (f.nr === 1 && handel(o)) {
    voet = nogNietOpgeslagen() && mag ? `<div class="fase-voet"><button type="button" class="knop" id="concept_opslaan">Opslaan als concept</button>
      <span>Klaar? Verstuur het afleverformulier hierboven; dan is de order rond.</span></div>` : "";
  } else if (f.nr === 1 && o.concept && mag) {
    const open = openPunten(o, 1).length;
    const nieuw = nogNietOpgeslagen();
    const nogOpen = `Nog ${open} ${open === 1 ? "punt" : "punten"} open.`;
    voet = `<div class="fase-voet">
      <button type="button" class="knop donker ${open ? "uit" : ""}" id="opslaan" ${open ? 'aria-disabled="true"' : ""}>Opslaan</button>
      ${nieuw ? `<button type="button" class="knop" id="concept_opslaan">Opslaan als concept</button>` : briefje}
      <span>${open ? (nieuw ? `${nogOpen} Later verder? Klik op Opslaan als concept.` : `${nogOpen} Tot die tijd blijft de order een concept.`) : "Alles ingevuld."}</span></div>`;
  } else if (briefje) voet = `<div class="fase-voet">${briefje}</div>`;
  if (f.nr === 5 && o.vink.afgeleverd && o.heeftInruil) voet = `<div class="fase-voet">
      <a class="knop" href="briefje-handelsauto.html?id=${o.id}" target="_blank">Briefje handelsauto (A4)</a>
      <span>Voor achter de ruit van de inruil ${esc(o.inruil?.kenteken || "")}.</span></div>`;
  /* aflevering uitstellen: kan niet doorgaan (betaling, klant wil later), administratie krijgt direct een melding */
  else if (f.nr === 5 && !o.vink.afgeleverd && o.afleverdatum && mag) voet = `<div class="fase-voet stapel">
      <button type="button" class="knop" id="uitstel_toon" aria-expanded="false">Aflevering uitstellen</button>
      <div class="wijziging" id="uitstel_form" hidden>
        <label class="vh" for="uitstel_datum">Nieuwe afleverdatum</label><input id="uitstel_datum" class="invoer half" type="date" min="${plusDagen(o.afleverdatum, 1)}">
        <label class="vh" for="uitstel_blok">Nieuw tijdsblok</label><select id="uitstel_blok" class="invoer half">${Object.keys(AFLEVERBLOKKEN).map(k => `<option value="${k}" ${k === o.aflevertijd ? "selected" : ""}>${blokTekst(k)}</option>`).join("")}</select>
        <label class="vh" for="uitstel_reden">Reden</label><input id="uitstel_reden" class="invoer" placeholder="Reden (verplicht), bijvoorbeeld: betaling nog niet rond">
        <button type="button" class="knop donker" id="uitstel_sturen">Uitstellen, administratie en adoornweerd@ krijgen een mail</button>
      </div></div>`;
  if (f.nr === 3) voet = `<div class="fase-voet">
      <button type="button" class="knop" id="agenda" ${o.afleverdatum && o.aflevertijd ? "" : "disabled"}>Zet in agenda</button>
      <a class="knop" href="briefje.html?id=${o.id}" target="_blank">Print briefje voorruit</a></div>`;

  return `<section class="fase ${status === "grijs" ? "op-slot" : magRol ? "" : "alleen-lezen"}" id="fase-${f.nr}" aria-labelledby="fase-titel">
    <div class="fase-kop">
      <div class="boven"><div><h2 id="fase-titel">Fase ${faseLabel(f.nr)} · ${f.naam}</h2><p>${esc(wie)} · ${gedaan} van ${verplicht.length} klaar</p></div>${pil(status)}</div>
      <div class="voortgang"><i class="st-${status}" style="width:${pct}%"></i></div>
    </div>
    ${m.length ? `<div class="fase-meldingen">${m.join("")}</div>` : ""}
    ${groepen.map(g => `<div class="groep"><h3>${esc(g)}</h3>${punten.filter(p => p.groep === g).map(p => puntHtml(p, mag)).join("")}</div>`).join("")}
    ${voet}
  </section>`;
}

/* ---------- zijkolom ---------- */

function zijHtml() {
  const open = o.opmerkingen.filter(m => m.open);
  const opgelost = o.opmerkingen.filter(m => !m.open);
  const timer = contactTimer(o);
  const keuzeNodig = !!timer || levertijdVoorbij(o);
  const docs = Object.values(o.vink).filter(v => v.bestand);
  const log = [...o.log].sort((a, b) => b.op.localeCompare(a.op));
  const fase = faseInfo(gekozen);
  /* een opmerking van de serviceadviseur is een vraag aan de verkoper: reactie verplicht,
     wie aan zet is wisselt per reactie, en de werkplaats kan intussen niet verder */
  /* alleen de afdeling die het punt plaatste zet het op opgelost, en de manager (feedback Mark) */
  const afdeling = r => r === "afleverspecialist" ? "verkoper" : r;
  const magOplossen = m => ik.rol === "manager" || afdeling(ik.rol) === afdeling(m.auteurRol);
  const item = m => {
    const aanZet = vraagAanZet(m);
    const reacties = (m.reacties || []).map(r => `<div class="reactie"><div class="tekst">${esc(r.tekst)}</div><div class="meta"><span>${esc(r.door)}, ${tijdstip(r.op)}</span></div></div>`).join("");
    let voet = "";
    if (m.open && !aanZet && magOplossen(m)) voet = `<div class="meta"><button type="button" class="knop link" data-opgelost="${m.id}">Opgelost</button></div>`;
    if (m.open && !aanZet && !magOplossen(m)) voet = `<div class="meta">${esc(m.auteur)} zet dit op opgelost.</div>`;
    if (aanZet) {
      const magNu = aanZet === "verkoper" ? ["verkoper", "afleverspecialist", "manager"].includes(ik.rol) : ["serviceadviseur", "manager"].includes(ik.rol);
      const status = aanZet === "verkoper"
        ? `De werkplaats kan pas verder na een reactie van ${esc(o.verkoper)}.`
        : `${esc(persoonVanRol(o, "serviceadviseur"))} zet dit op opgelost als het echt is opgelost.`;
      voet = `<div class="meta rood">${status}</div>` + (magNu ? `
        <form class="zij-form reactie-form" data-reactie="${m.id}">
          <label class="vh" for="re_${m.id}">Reactie</label>
          <textarea id="re_${m.id}" name="tekst" class="invoer" placeholder="${aanZet === "verkoper" ? "Je reactie komt direct in de takenlijst van de serviceadviseur" : "Antwoord aan de verkoper"}"></textarea>
          <div class="rij-knoppen"><button class="knop">Reageren</button>${magOplossen(m) ? `<button type="button" class="knop" data-opgelost="${m.id}">Opgelost</button>` : ""}</div>
        </form>` : "")
        + (aanZet === "verkoper" && !magNu && magOplossen(m) ? `<div class="meta"><button type="button" class="knop link" data-intrekken="${m.id}">Vraag intrekken</button></div>` : "");
    }
    return `<div class="item ${m.open ? "" : "af"}"><div class="tekst">${esc(m.tekst)}</div>
      <div class="meta"><span>Fase ${faseLabel(m.fase)} · ${esc(m.auteur)}, ${tijdstip(m.op)}${m.auteurRol === "serviceadviseur" ? " · werkplaats" : ""}</span></div>
      ${reacties}${m.ingetrokken ? `<div class="meta">Ingetrokken door ${esc(m.ingetrokken.door)}, ${tijdstip(m.ingetrokken.op)}.</div>` : ""}${voet}</div>`;
  };

  /* toevoegingen: de klant wil er na de verkoop nog iets bij (feedback Mark, punt 4) */
  const toevoegingen = o.toevoegingen || [];
  const magToevoegen = ["verkoper", "afleverspecialist", "manager"].includes(ik.rol) && !o.concept && !o.vink.afgeleverd;
  const toevoegingItem = t => {
    let st = "";
    if (t.status === "nieuw") st = `<div class="meta">Wacht op ${esc(persoonVanRol(o, "serviceadviseur"))}: past dit vóór de aflevering?${magToevoegen ? ` <button type="button" class="knop link" data-toe-intrekken="${t.id}">Intrekken</button>` : ""}</div>`;
    if (t.status === "ingetrokken") st = `<div class="meta">Ingetrokken${t.ingetrokken ? ` door ${esc(t.ingetrokken.door)}, ${tijdstip(t.ingetrokken.op)}` : ""}.</div>`;
    if (t.status === "past") st = `<div class="meta">Past vóór de aflevering. Bevestigd door ${esc(t.beoordeeldDoor)}, ${tijdstip(t.beoordeeldOp)}.</div>`;
    if (t.status === "past-niet") {
      const vroegst = vroegsteNaGereed(t.gereed);
      const knelt = o.afleverdatum && o.afleverdatum < vroegst && !o.vink.afgeleverd;
      st = `<div class="meta ${knelt ? "rood" : ""}">Past niet: auto klaar op ${datumKort(t.gereed)}, vroegste aflevering ${datumKort(vroegst)} (48 uur later).${knelt ? ` Kies een nieuwe afleverdatum, de huidige (${datumKort(o.afleverdatum)}) is te vroeg.` : ""}</div>`;
    }
    return `<div class="item ${t.status === "nieuw" ? "" : "af"}"><div class="tekst">${esc(t.tekst)}</div>
      <div class="meta"><span>${esc(t.door)}, ${tijdstip(t.op)}</span></div>${st}</div>`;
  };
  const toevoegingenBlok = `<section class="zij-blok"><h2>Toevoegingen${toevoegingen.length ? ` <span class="n">${toevoegingen.length}</span>` : ""}</h2>
      ${toevoegingen.length ? `<div class="items">${[...toevoegingen].reverse().map(toevoegingItem).join("")}</div>` : `<p class="zij-leeg">Niets bijgekomen na de verkoop.</p>`}
      ${magToevoegen ? `<form class="zij-form" id="f_toevoeging">
        <label class="veld-lbl" for="toe_tekst">De klant wil er iets bij</label>
        <textarea id="toe_tekst" name="tekst" class="invoer" required placeholder="Bijvoorbeeld: all-season banden"></textarea>
        <button class="knop">Naar de serviceadviseur</button>
      </form>` : ""}
    </section>`;

  return `
    <section class="zij-blok"><h2>Open punten${open.length ? ` <span class="n">${open.length}</span>` : ""}</h2>
      ${open.length ? `<div class="items">${open.map(item).join("")}</div>` : `<p class="zij-leeg">Geen open punten.</p>`}
      ${opgelost.length ? `<details class="opgelost"><summary>${opgelost.length} opgelost</summary><div class="items">${opgelost.map(item).join("")}</div></details>` : ""}
      <form class="zij-form" id="f_opmerking">
        <label class="veld-lbl" for="opm_tekst">Open punt bij fase ${faseLabel(fase.nr)} · ${fase.naam}</label>
        <textarea id="opm_tekst" name="tekst" class="invoer" required placeholder="${ik.rol === "serviceadviseur" ? `Jouw opmerking komt direct in de takenlijst van ${esc(o.verkoper)}` : "Wat moet er nog gebeuren?"}"></textarea>
        <button class="knop">Plaatsen</button>
      </form>
    </section>
    ${toevoegingenBlok}
    <section class="zij-blok"><h2>Klantcontact</h2>
      ${timer ? `<div class="melding oranje">${esc(timer.tekst)}. Taak voor ${esc(persoonVanRol(o, timer.wie))}. Leg na het gesprek vast of de datum blijft of welke nieuwe datum is afgesproken.</div>` : ""}
      ${levertijdVoorbij(o) ? `<div class="melding rood"><b>Verwachte leverdatum ${-dagenTot(o.levertijd)} dagen voorbij.</b> Spreek een nieuwe datum af met de klant.</div>` : ""}
      ${o.contact.length ? `<div class="items">${[...o.contact].reverse().map(c => `<div class="item"><div class="tekst">${esc(c.tekst)}</div><div class="meta">${esc(c.door)}, ${tijdstip(c.op)}</div></div>`).join("")}</div>` : `<p class="zij-leeg">Nog geen contact vastgelegd.</p>`}
      <form class="zij-form" id="f_contact">
        <label class="veld-lbl" for="contact_tekst">Contactmoment vastleggen</label>
        <textarea id="contact_tekst" name="tekst" class="invoer" required placeholder="Wat is er besproken?"></textarea>
        ${keuzeNodig ? `<fieldset class="keuze-datum"><legend class="veld-lbl">Verwachte levering na dit gesprek</legend>
          ${verwachteDatum(o) && !levertijdVoorbij(o) ? `<label><input type="radio" name="datum_keuze" value="blijft" required> Blijft ${datumKort(verwachteDatum(o))}</label>` : ""}
          <label><input type="radio" name="datum_keuze" value="nieuw" required> Nieuwe datum afgesproken</label>
          <label class="vh" for="nieuwe_datum">Nieuwe datum</label><input id="nieuwe_datum" name="nieuwe_datum" type="date" class="invoer">
        </fieldset>` : ""}
        <button class="knop">Vastleggen</button>
      </form>
    </section>
    ${docs.length ? `<section class="zij-blok"><h2>Documenten</h2><div class="items">${docs.map(d => `<div class="item"><div class="tekst">${esc(d.bestand)}</div><div class="meta">${esc(d.door)}, ${tijdstip(d.op)}</div></div>`).join("")}</div></section>` : ""}
    <section class="zij-blok"><h2>Logboek</h2>
      <div class="items">${(heelLogboek ? log : log.slice(0, 5)).map(l => `<div class="item"><div class="tekst">${esc(l.wat)}</div><div class="meta">${esc(l.door)}, ${tijdstip(l.op)}</div></div>`).join("")}</div>
      ${log.length > 5 && !heelLogboek ? `<button type="button" class="knop link meer" id="log_meer">Toon alles (${log.length})</button>` : ""}
    </section>`;
}

/* ---------- alles ---------- */

function teken() {
  if (faseStatus(o, gekozen) === "nvt") gekozen = startFase();
  const klaar = huidigeFase(o) === "klaar";
  const status = klaar ? "groen" : kaartStatus(o);
  const wis = wisDatum(o);
  const scroll = window.scrollY;
  const nieuweFase = vorigeGekozen !== gekozen;
  vorigeGekozen = gekozen;
  const nieuw = nogNietOpgeslagen();
  const magVerwijderen = nieuw || ik.rol === "manager" || (o.concept && ik.naam === o.verkoper);
  /* fleetorder: dezelfde auto meerdere keren voor dezelfde klant (feedback Mark 2026-11-25) */
  const magKopieren = !nieuw && !o.gewist && VERKOOP_ROLLEN.includes(ik.rol);
  const feit = (dt, dd) => `<div><dt>${dt}</dt><dd>${dd}</dd></div>`;
  const stappen = FASES.filter(f => faseVanToepassing(o, f.nr));

  hoofd.innerHTML = `
    <div class="order-kop">
      <a class="terug" href="${terug.href}">${icoon("pijl-links", 16)}${terug.titel}</a>
      <div class="order-titel"><h1>${esc(klantNaam(o))}</h1>${o.concept ? pil("grijs", nieuw ? "Niet opgeslagen" : "Concept") : pil(status, klaar ? "Afgeleverd" : STATUS_TEKST[status])}${o.fleet ? pil("grijs", "Fleetorder") : ""}${o.zonderWerkplaats ? pil("grijs", "Zonder werkplaats") : ""}
        <span class="order-acties">${magKopieren ? `<button type="button" class="knop link" id="kopieren">Kopiëren voor fleetorder</button>` : ""}
        ${magVerwijderen ? `<button type="button" class="knop link verwijder" id="verwijderen">${nieuw ? "Niet opslaan" : `${o.concept ? "Concept" : "Order"} verwijderen`}</button>` : ""}</span></div>
      <p class="order-sub">${esc([autoNaam(o) || "Model nog kiezen", o.auto.kenteken || (meldcode(o) ? "meldcode " + meldcode(o) : ""), o.type === "nieuw" ? "" : TYPES[o.type]].filter(Boolean).join(" · "))}</p>
      <dl class="feiten">
        ${feit("Verkoper", esc(o.verkoper))}
        ${feit("Order", esc(o.ordernummer || "Nog geen nummer"))}
        ${o.bron === "offertemodule" ? feit("Offerte", esc(o.id)) : ""}
        ${feit("VIN", o.auto.chassis ? `<span title="${esc(o.auto.chassis)}">${esc(o.auto.chassis)}</span>` : "Nog niet bekend")}
        ${feit("Levertijd", o.levertijd ? datumKort(o.levertijd) : "Nog invullen")}
        ${feit("Aflevering", o.afleverdatum ? datumKort(o.afleverdatum) + (o.aflevertijd ? ", " + o.aflevertijd.replace(":", ".") : "") : "Nog niet gepland")}
        ${feit("Te betalen", o.te_betalen != null && o.te_betalen !== "" ? bedrag(o.te_betalen) : "Nog invullen")}
        ${feit("Mastercare", o.mastercare === true ? "Ja" : o.mastercare === false ? "Nee" : "Nog kiezen")}
      </dl>
      ${wachtOpVerkoper(o).length ? `<div class="melding rood"><b>De werkplaats kan niet verder.</b> ${wachtOpVerkoper(o).length === 1 ? "Een opmerking van de werkplaats wacht" : wachtOpVerkoper(o).length + " opmerkingen van de werkplaats wachten"} op een reactie van ${esc(o.verkoper)}, zie Open punten.</div>` : ""}
      ${o.vaOpnieuw ? `<div class="melding rood"><b>De mail naar VA is niet verstuurd</b> (${esc(o.vaOpnieuw.soort)}). <button type="button" class="knop" id="va_opnieuw">Opnieuw versturen</button></div>` : ""}
      ${toevoegingProbleem(o) ? `<div class="melding rood"><b>De afleverdatum past niet meer.</b> Door de toevoeging is de auto pas ${datumKort(toevoegingProbleem(o).gereed)} klaar; vroegste aflevering ${datumKort(vroegsteNaGereed(toevoegingProbleem(o).gereed))}. Wijzig de datum in fase 3 of stel de aflevering uit in fase 5.</div>` : ""}
      ${o.uitgesteld && !o.uitgesteld.verwerkt && !o.vink.afgeleverd ? `<div class="melding oranje">Aflevering uitgesteld door ${esc(o.uitgesteld.door)}: was ${datumKort(o.uitgesteld.van)}, wordt ${datumKort(o.afleverdatum)}${o.uitgesteld.reden ? `. Reden: ${esc(o.uitgesteld.reden)}` : ""}. VA heeft de nieuwe datum per mail.</div>` : ""}
      ${wis ? `<div class="melding">Klantgegevens gaan er op ${datumKort(wis)} uit, 30 dagen na aflevering. ${o.nps != null ? `NPS ${o.nps}, review ${o.review} van 5.` : `NPS en review komen vanaf ${datumKort(npsDatum(o))} binnen.`}</div>` : ""}
    </div>
    <nav class="stappen" aria-label="Fases">${stappen.map((f, i) => {
      const s = faseStatus(o, f.nr);
      const vorige = i ? faseStatus(o, stappen[i - 1].nr) : "";
      return `<button type="button" class="stap ${s} ${f.nr === gekozen ? "gekozen" : ""} ${vorige === "groen" ? "na-groen" : ""}" data-naar="${f.nr}" ${f.nr === gekozen ? 'aria-current="step"' : ""}>
        <span class="bol">${s === "groen" ? icoon("vink", 14) : s === "grijs" ? icoon("slot", 14) : faseLabel(f.nr)}</span><span class="nm">${f.naam}</span><span class="st">${STATUS_TEKST[s]}</span></button>`;
    }).join("")}</nav>
    <div class="order-grid">
      <div class="${nieuweFase ? "vervaag-in" : ""}">${faseHtml(faseInfo(gekozen))}</div>
      <aside class="zij">${zijHtml()}</aside>
    </div>`;
  window.scrollTo(0, scroll);
}

/* ---------- agenda-afspraak als .ics, tot de Graph-koppeling er is ---------- */
function agendaBestand() {
  const meldcode = o.auto.meldcode || (o.auto.chassis || "").slice(-4);
  const start = `${o.afleverdatum.replaceAll("-", "")}T${o.aflevertijd.replace(":", "")}00`;
  const eind = `${o.afleverdatum.replaceAll("-", "")}T${(AFLEVERBLOKKEN[o.aflevertijd] || o.aflevertijd).replace(":", "")}00`;
  const titel = `Afl. ${klantNaam(o)} BYD ${o.auto.model} #${meldcode}${o.type !== "nieuw" ? " (" + TYPES[o.type].toLowerCase() + ")" : ""}`;
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ADG Groep//Afleverproces BYD//NL", "METHOD:PUBLISH", "BEGIN:VEVENT",
    `UID:aflevering-${o.id}@adggroep.nl`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    `DTSTART:${start}`, `DTEND:${eind}`, `SUMMARY:${titel}`, "CATEGORIES:Oranje categorie",
    `DESCRIPTION:Verkoper: ${o.verkoper}\\nMastercare: ${o.mastercare ? "ja" : "nee"}\\nOrder: ${o.ordernummer}`,
    "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  a.download = `${titel}.ics`;
  a.click();
  toast("Afspraak gedownload. Open hem en sla hem op in de agenda van bydgroningen@.");
}

/* ---------- afleverformulier naar de voertuigadministratie (VA) ----------
   De server (edge function aflever-mail) verstuurt het afleverformulier vanaf bydgroningen@
   naar va@adggroep.nl, met bydgroningen@ en de verkoopleider in de cc en de verkoper als
   reply-to. Het formulier komt uit de opgeslagen order, dus eerst wachten tot alles bewaard
   is. Soort: factuur (bij de factuuraanvraag), wijziging (andere datum na de aanvraag) of
   uitstel. Mislukt het, dan blijft er een melding met een knop om opnieuw te versturen. */
let vaBezig = false;
async function stuurVa(soort, van = "", naar = "", reden = "") {
  if (vaBezig) return false;
  vaBezig = true;
  try {
    bewaar();
    await wachtOpOpslaan();
    const r = await fetch(`${SB_URL}/functions/v1/aflever-mail`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` },
      body: JSON.stringify({ token: sessieToken(), actie: "va", dossier: o.id, soort, van, naar, reden })
    });
    const d = await r.json().catch(() => null);
    if (!r.ok) throw new Error(d && d.fout || "De mail kon niet worden verstuurd");
    wijzig(() => { delete o.vaOpnieuw; }, `Afleverformulier${soort === "factuur" ? "" : ` (${soort})`} gemaild naar VA`);
    return true;
  } catch (e) {
    wijzig(() => { o.vaOpnieuw = { soort, van, naar, reden }; }, `Mail naar VA mislukt (${soort})`);
    toast(`${e.message}. De mail naar VA is niet verstuurd; probeer het opnieuw met de knop bovenaan.`, "rood");
    return false;
  } finally {
    vaBezig = false;
  }
}

/* Factuur aanvragen: eerst het ingevulde afleverformulier laten zien, dan in één klik
   versturen en de factuur aanvragen. Zo kan factuur aanvragen niet zonder de mail (feedback Mark). */
function factuurVenster() {
  const dlg = document.createElement("dialog");
  dlg.className = "venster va-venster";
  dlg.setAttribute("aria-labelledby", "va_titel");
  dlg.innerHTML = `<div class="venster-kop"><div><h2 id="va_titel">Afleverformulier naar VA</h2>
      <p>Naar va@adggroep.nl, cc bydgroningen@ en de verkoopleider. Antwoorden komen bij ${esc(o.verkoper)}.</p></div></div>
    <div class="va-tabel"><table>${afleverRijen(o).map(([a, b]) => b === null
      ? `<tr class="kop"><td colspan="2">${esc(a)}</td></tr>`
      : `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join("")}</table></div>
    <div class="melding">${handel(o) ? "Handel: afleverdatum ZSM. Na het versturen is de order klaar." : `Afleverdatum ${datumKort(o.afleverdatum)}, ${blokTekst(o.aflevertijd)}. Na het versturen wijzig je hem alleen nog via de administratie.`}</div>
    <div class="venster-voet rij-knoppen"><button type="button" class="knop donker" id="va_versturen">${handel(o) ? "Versturen" : "Versturen en factuur aanvragen"}</button>
      <button type="button" class="knop" id="va_annuleren">Annuleren</button></div>`;
  document.body.append(dlg);
  const weg = () => { dlg.close(); dlg.remove(); };
  dlg.addEventListener("close", () => dlg.remove());
  dlg.querySelector("#va_annuleren").addEventListener("click", weg);
  dlg.querySelector("#va_versturen").addEventListener("click", async e => {
    e.target.disabled = true; e.target.textContent = "Versturen...";
    /* een nieuwe handelorder moet eerst in de database staan: de server leest het formulier daaruit */
    if (handel(o)) vastleggen();
    const ok = await stuurVa("factuur");
    weg();
    if (!ok) return;
    if (handel(o)) {
      wijzig(() => { const v = { door: ik.naam, op: nu() }; o.vink.factuur = v; o.vink.afgeleverd = { ...v }; delete o.concept; },
        "Handel: afleverformulier naar VA, afleverdatum ZSM");
      toast("Afleverformulier verstuurd naar VA, afleverdatum ZSM. De order is klaar; de klantgegevens gaan er over 30 dagen uit.", "groen");
      return;
    }
    wijzig(() => { o.vink.factuur = { door: ik.naam, op: nu() }; },
      `Afleverdatum bevestigd (${datumKort(o.afleverdatum)}, ${blokTekst(o.aflevertijd)}) en factuur aangevraagd`);
    toast("Afleverformulier verstuurd naar VA en factuur aangevraagd. De afleverdatum ligt nu vast.", "groen");
  });
  dlg.showModal();
}

/* ---------- fleetorder: een order een aantal keer kopiëren (feedback Mark 2026-11-25) ----------
   Dezelfde auto meerdere keren voor dezelfde klant. Elke kopie is een eigen concept met
   dezelfde klant, auto, accessoires, premie en bedragen. Wat per auto verschilt, blijft leeg:
   CarIt-ordernummer, chassisnummer, kenteken, inruil en alles wat al is afgevinkt. Het
   contract is voor alle auto's hetzelfde en verwijst naar deze order. */
function fleetKopieen(aantal) {
  const groep = o.fleet || o.id;
  const basis = Date.now();
  const onzeker = btwControleNodig(o);
  const kopie = x => JSON.parse(JSON.stringify(x));
  for (let i = 0; i < aantal; i++) {
    const k = {
      id: `N${basis + i}`, ordernummer: "", concept: true, fleet: groep, type: o.type, voorraad: o.voorraad ?? null,
      verkoper: o.verkoper, aangemaakt: nu(), levertijd: o.levertijd || "",
      klant: kopie(o.klant || {}),
      auto: { model: o.auto.model || "", uitvoering: o.auto.uitvoering || "", kleur: o.auto.kleur || "", phev: !!o.auto.phev },
      accessoires: (o.accessoires || []).map(a => ({ naam: a.naam })),
      werkplaatsregels: [...(o.werkplaatsregels || [])],
      heeftInruil: false,
      vink: {}, contact: [], opmerkingen: [],
      log: [{ op: nu(), door: ik.naam, wat: `Gekopieerd van order ${o.ordernummer || o.id} voor een fleetorder` }]
    };
    for (const veld of ["mastercare", "ott", "ott_via", "bnp", "te_betalen", "te_betalen_excl", "te_betalen_incl", "zakelijk", "kanaal", "verkoopprijs", "heeftDeal", "opm_verkoop", "factuur_naar"])
      if (o[veld] !== undefined) k[veld] = kopie(o[veld]);
    if (o.premie) k.premie = kopie(o.premie);
    if (o.heeftDeal && o.deal) k.deal = kopie(o.deal);
    if (onzeker) k.btw_onzeker = true;
    if (o.vink.contract) k.vink.contract = { door: ik.naam, op: nu(), fleetVan: o.vink.contract.fleetVan || o.id };
    orders.push(k);
  }
  wijzig(() => { o.fleet = groep; }, `${aantal} ${aantal === 1 ? "kopie" : "kopieën"} gemaakt voor een fleetorder`);
}

function kopieVenster() {
  const dlg = document.createElement("dialog");
  dlg.className = "venster kopie-venster";
  dlg.setAttribute("aria-labelledby", "kopie_titel");
  dlg.innerHTML = `<div class="venster-kop"><h2 id="kopie_titel">Kopiëren voor een fleetorder</h2></div>
    <p>Elke kopie wordt een eigen concept voor ${esc(klantNaam(o))}: zelfde ${esc(autoNaam(o) || "auto")}, accessoires, premie en bedragen. Ordernummer, chassisnummer, kenteken en inruil vul je per auto in.</p>
    <div class="kopie-veld"><label class="veld-lbl" for="kopie_aantal">Hoeveel auto's komen erbij</label>
      <input id="kopie_aantal" class="invoer" type="number" inputmode="numeric" min="1" max="25" value="1"></div>
    <div class="venster-voet rij-knoppen"><button type="button" class="knop donker" id="kopie_maken">Kopieën maken</button>
      <button type="button" class="knop" id="kopie_annuleren">Annuleren</button></div>`;
  document.body.append(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.querySelector("#kopie_annuleren").addEventListener("click", () => dlg.close());
  dlg.querySelector("#kopie_maken").addEventListener("click", async e => {
    const aantal = Math.round(Number(dlg.querySelector("#kopie_aantal").value));
    if (!(aantal >= 1 && aantal <= 25)) { toast("Vul een aantal in van 1 tot en met 25."); return; }
    e.target.disabled = true; e.target.textContent = "Kopiëren...";
    fleetKopieen(aantal);
    await wachtOpOpslaan();
    dlg.close();
    toast(`${aantal} ${aantal === 1 ? "concept" : "concepten"} gemaakt. Je vindt ze bovenaan het overzicht, elk met het label fleetorder.`, "groen");
  });
  dlg.showModal();
}

/* ---------- getekend contract: uploaden en openen ----------
   Het bestand gaat via aflever_bestand_opslaan naar de database (alleen eigen vestiging) en
   verdwijnt met de klantgegevens, 30 dagen na de aflevering. In de order staat alleen wie,
   wanneer en de bestandsnaam. */
const BESTAND_TYPES = ["application/pdf", "image/jpeg", "image/png"];
/* per soort bestand: hoe het heet in meldingen en logboek, en onder welke naam het in de order
   staat. Het leaseformulier krijgt een vaste naam: de bestandsnaam van de leasemaatschappij
   bevat vaak de klantnaam en die hoort na 30 dagen niet in de order achter te blijven. */
const BESTAND_SOORT = {
  contract: { naam: "Getekend contract", kort: "Contract", tip: "scan het contract als pdf" },
  berijdersformulier: { naam: "Afleverformulier leasemaatschappij", kort: "Formulier", tip: "bewaar het formulier als pdf", vast: "afleverformulier-lease" }
};
const BESTAND_MAX = 8 * 1024 * 1024;
let uploadBezig = false;

function alsBase64(bestand) {
  return new Promise((ok, fout) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] || "");
    r.onerror = () => fout(new Error("Het bestand kon niet worden gelezen"));
    r.readAsDataURL(bestand);
  });
}

async function uploadBestand(key, bestand) {
  if (uploadBezig) return;
  if (!BESTAND_TYPES.includes(bestand.type)) { toast("Upload een pdf, jpg of png. Een foto van de iPhone (heic) kun je eerst als pdf of jpg bewaren.", "rood"); return; }
  const soort = BESTAND_SOORT[key] || BESTAND_SOORT.contract;
  if (bestand.size > BESTAND_MAX) { toast(`Het bestand is ${(bestand.size / 1048576).toFixed(1).replace(".", ",")} MB. Maximaal 8 MB; ${soort.tip}.`, "rood"); return; }
  const naam = soort.vast ? `${soort.vast}.${{ "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" }[bestand.type]}` : bestand.name;
  uploadBezig = true;
  /* het bestand hoort bij een order in de database: een nieuwe order wordt daarom nu een concept */
  const werdConcept = nogNietOpgeslagen();
  vastleggen();
  toast(werdConcept ? `Order opgeslagen als concept, ${soort.kort.toLowerCase()} uploaden...` : `${soort.kort} uploaden...`);
  try {
    bewaar(orders);
    await wachtOpOpslaan();
    await rpc("aflever_bestand_opslaan", {
      p_token: sessieToken(), p_dossier: o.id, p_soort: key, p_naam: naam, p_mime: bestand.type, p_inhoud: await alsBase64(bestand)
    });
    const vervangen = !!o.vink[key]?.bestand;
    wijzig(() => { o.vink[key] = { door: ik.naam, op: nu(), bestand: naam }; }, `${soort.naam} ${vervangen ? "vervangen" : "geüpload"}: ${naam}`);
    toast(`${soort.kort} staat in de order.`, "groen");
  } catch (e) {
    toast(`Uploaden mislukt: ${/fetch|network/i.test(e.message) ? "geen verbinding" : e.message}. Probeer het opnieuw.`, "rood");
  } finally {
    uploadBezig = false;
  }
}

async function openBestand(key, knop, dossier = o.id) {
  /* het venster meteen openen, anders houdt de popupblokker het tegen na het wachten op de database */
  const venster = window.open("", "_blank");
  const tekst = knop.textContent;
  knop.disabled = true; knop.textContent = "Openen...";
  try {
    const rij = (await rpc("aflever_bestand_ophalen", { p_token: sessieToken(), p_dossier: dossier, p_soort: key }))?.[0];
    if (!rij) throw new Error("Het bestand staat niet (meer) in de module");
    const bytes = Uint8Array.from(atob(rij.inhoud.replace(/\s/g, "")), c => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: rij.mime }));
    if (venster) venster.location.href = url;
    else { const a = document.createElement("a"); a.href = url; a.download = rij.naam; a.click(); }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) {
    venster?.close();
    toast(`Openen mislukt: ${/fetch|network/i.test(e.message) ? "geen verbinding" : e.message}.`, "rood");
  } finally {
    knop.disabled = false; knop.textContent = tekst;
  }
}

/* ---------- invoer ---------- */

const ACTIE_MELDING = {
  team_info: () => `Melding met chassisnummer ${o.auto.chassis || "(nog leeg)"} naar het team in Groningen en Meppel.`,
  binnen: () => `Auto staat als binnen gemeld. De werkplaats kan ingepland worden.${o.type === "import" ? " De importlijst is bijgewerkt." : ""}`,
  kent_aangevraagd: () => "Kenteken-timer gestart. Verwacht binnen 1 tot 4 dagen.",
  afgeleverd: () => "Aflevering afgerond. NPS volgt na 28 dagen, klantgegevens gaan er na 30 dagen uit."
};

hoofd.addEventListener("change", e => {
  const t = e.target, d = t.dataset;
  if (d.pad) {
    let w = t.value;
    if (d.pad === "afleverdatum" && datumTeVroeg(o, w)) {
      toast(`Vroegst mogelijk is ${datumKort(vroegsteAflevering(o))}. Eerder? Vraag het de werkplaats onder de afleverdatum.`, "rood");
      t.value = o.afleverdatum || "";
      return;
    }
    if (d.soort === "getal") w = w === "" ? "" : Number(w);
    /* kenteken altijd zoals op de plaat, met streepjes (feedback Mark 2026-12-08) */
    if (["auto.kenteken", "inruil.kenteken"].includes(d.pad) && w) { w = kentekenOpmaak(w); t.value = w; }
    else if (d.soort === "bedrag") w = leesBedrag(t.value);
    /* een order zonder verkoper kan niet: terug naar wie er stond */
    if (d.pad === "verkoper" && !w) { t.value = o.verkoper; return; }
    wijzig(() => {
      zet(o, d.pad, w);
      if (d.pad === "type" && w !== "nieuw") o.voorraad = null;
      if (d.pad === "type" && w === "nieuw") o.voorraad ||= "winkel";
      if (d.pad === "inruil.kenteken") { delete o.inruil.merk; delete o.inruil.model; delete o.inruil.rdw; }
      if (d.pad === "auto.model" && o.premie && o.premie.model !== w) delete o.premie;
      /* wie het bedrag zelf invult, vult het inclusief btw in: de controle is daarmee gedaan */
      if (d.pad === "te_betalen" && w !== "") { o.te_betalen_incl = true; delete o.te_betalen_excl; delete o.btw_onzeker; }
    }, d.pad === "verkoper" ? `Verkoper gewijzigd in ${w}` : `${d.label} gewijzigd`);
    if (d.pad === "auto.kenteken" && t.value && heeftTrekhaak(o) && !o.vink.witteplaat)
      toast(`Trekhaak op de order: ${persoonVanRol(o, "serviceadviseur")} krijgt direct de taak om de witte kentekenplaat te bestellen.`);
    /* merk en model van de inruil komen uit de open data van de RDW */
    if (d.pad === "inruil.kenteken" && w) rdwAuto(w).then(auto => {
      if (o.inruil.kenteken !== w) return;
      wijzig(() => { if (auto) Object.assign(o.inruil, auto, { rdw: true }); else o.inruil.rdw = false; },
        auto ? `RDW: inruil is een ${auto.merk} ${auto.model}` : "");
    });
  } else if (d.premie) {
    const pr = laadPremies().find(x => x.id === t.value);
    wijzig(() => {
      /* bij een percentage vult de verkoper daarna zelf het bedrag incl. btw in */
      if (pr) o.premie = { id: pr.id, model: pr.model, uitvoering: pr.uitvoering || "", soort: pr.soort, bedrag: typeof pr.pct === "number" ? "" : pr.bedrag, ...(typeof pr.pct === "number" ? { pct: pr.pct } : {}), code: pr.code, tot: pr.tot, reg: pr.reg || "" };
      else if (t.value === "geen") o.premie = { id: "geen", model: o.auto.model };
      else delete o.premie;
    }, pr ? `Premie gekozen: ${premieLabel(pr)}, premiecode ${pr.code}${pr.reg ? `, registreren uiterlijk ${datumKort(pr.reg)}` : ""}` : t.value === "geen" ? "Premie: geen premie" : "Premie leeggemaakt");
  } else if (d.importkeuze) {
    const imp = laadImports().find(i => i.chassis === t.value);
    wijzig(() => {
      o.auto.chassis = t.value;
      if (imp) o.auto.model = `${imp.merk === "BYD" ? "" : imp.merk + " "}${imp.model}`;
    }, imp ? `Gekoppeld aan importauto ${imp.merk} ${imp.model} (${imp.chassis})` : "Importauto losgekoppeld");
  } else if (d.upload) {
    const bestand = t.files[0]; t.value = "";
    if (bestand) uploadBestand(d.upload, bestand);
  } else if (d.acc) {
    const a = o.accessoires[d.acc];
    wijzig(() => { a[d.veld] = t.type === "checkbox" ? t.checked : t.value; }, `Onderdeel ${a.naam}: ${d.veld} bijgewerkt`);
  } else if (d.poets) {
    wijzig(() => { o.poets = { ...(o.poets || {}), [d.poets]: t.value }; }, "Poetser ingepland");
    if (d.poets === "datum" && t.value && o.afleverdatum && t.value > o.afleverdatum) toast(`Let op: de poetsbeurt (${datumKort(t.value)}) staat na de aflevering (${datumKort(o.afleverdatum)}). Plan hem eerder in.`, "rood");
    else if (d.poets === "datum" && t.value && dagenTot(t.value) < 1) toast("Minder dan 24 uur vooraf ingepland bij de poetser. Dat kost extra.");
  }
});

hoofd.addEventListener("click", e => {
  const t = e.target.closest("button");
  if (!t) return;
  const d = t.dataset;
  if (d.naar) {
    gekozen = nrUit(d.naar);
    history.replaceState(null, "", `#fase-${d.naar}`);
    teken(); return;
  }
  if (d.openBestand) { openBestand(d.openBestand, t, d.van || o.id); return; }
  if (d.klaarmail) { klaarmailVenster(o, ik, teken); return; }
  /* wie de vraag stelde, kan hem intrekken: het probleem heeft zich dan vanzelf opgelost (feedback Mark 2026-12-10) */
  if (d.intrekken) {
    const m = o.opmerkingen.find(x => x.id == d.intrekken);
    wijzig(() => { m.open = false; m.ingetrokken = { door: ik.naam, op: nu() }; }, m.auteurRol === "serviceadviseur" ? "Opmerking van de werkplaats ingetrokken" : "Open punt ingetrokken");
    toast(m.auteurRol === "serviceadviseur" ? `Ingetrokken. De taak verdwijnt bij ${o.verkoper} en de werkplaats kan verder.` : "Ingetrokken.", "groen");
    return;
  }
  if (d.toeIntrekken) {
    const toe = o.toevoegingen.find(x => x.id == d.toeIntrekken);
    wijzig(() => { toe.status = "ingetrokken"; toe.ingetrokken = { door: ik.naam, op: nu() }; }, `Toevoeging ingetrokken: ${toe.tekst}`);
    toast(`Ingetrokken. ${persoonVanRol(o, "serviceadviseur")} hoeft hem niet meer te beoordelen.`, "groen");
    return;
  }
  if (t.id === "vv_intrekken") {
    wijzig(() => { delete o.vervroeging; }, "Aanvraag eerder afleveren ingetrokken");
    toast(`Ingetrokken. De werkplaats hoeft de aanvraag niet meer te beoordelen.${o.afleverdatum ? "" : ` Kies nu zelf een afleverdatum vanaf ${datumKort(vroegsteAflevering(o))}.`}`, "groen");
    return;
  }
  if (d.klantsoort) { wijzig(() => zet(o, "klant.soort", d.klantsoort), `Klant: ${KLANTSOORTEN[d.klantsoort].toLowerCase()}`); return; }
  if (d.janee) { wijzig(() => zet(o, d.janee, d.w === "1"), `${d.label}: ${d.w === "1" ? "ja" : "nee"}`); return; }
  if (d.vink) {
    if (actieGeblokt(d.vink)) { toast(actieGeblokt(d.vink)); return; }
    wijzig(() => { o.vink[d.vink] = { door: ik.naam, op: nu() }; }, `${d.label} afgevinkt`);
    if (d.vink === "wp_klaar") toast("WP-klaar. Zet dit ook bij de afspraak in de agenda van bydgroningen@.");
    return;
  }
  if (d.actie) {
    if (actieGeblokt(d.actie)) { toast(actieGeblokt(d.actie)); return; }
    if (d.actie === "factuur") { factuurVenster(); return; }
    wijzig(() => { o.vink[d.actie] = { door: ik.naam, op: nu() }; },
      d.actie === "factuur" ? `Afleverdatum bevestigd (${datumKort(o.afleverdatum)}, ${blokTekst(o.aflevertijd)}) en factuur aangevraagd` : t.textContent);
    toast(ACTIE_MELDING[d.actie]?.() || `${t.textContent}.`);
    return;
  }
  if (d.terug) { wijzig(() => delete o.vink[d.terug], `${d.label} teruggezet`); o.log[o.log.length - 1].terug = true; bewaar(orders); return; }
  if (d.weg) { wijzig(() => o.accessoires.splice(Number(d.weg), 1), "Accessoire verwijderd"); return; }
  if (d.regelWeg != null) { wijzig(() => o.werkplaatsregels.splice(Number(d.regelWeg), 1), "Regel voor de werkplaats verwijderd"); return; }
  if (d.opgelost) {
    const m = o.opmerkingen.find(x => x.id == d.opgelost);
    const afd = r => r === "afleverspecialist" ? "verkoper" : r;
    if (ik.rol !== "manager" && afd(ik.rol) !== afd(m.auteurRol)) { toast(`${m.auteur} zet dit op opgelost.`); return; }
    wijzig(() => { m.open = false; }, m.auteurRol === "serviceadviseur" ? "Opmerking van de werkplaats opgelost" : "Open punt opgelost");
    if (m.auteurRol === "serviceadviseur") toast("Opgelost. De werkplaats kan weer verder.", "groen");
    return;
  }
  if (d.heropen) { wijzig(() => { (o.heropend ??= {})[nrUit(d.heropen)] = { door: ik.naam, op: nu() }; }, `Fase ${faseLabel(nrUit(d.heropen))} heropend`); return; }
  if (d.afronden) { wijzig(() => { delete o.heropend[d.afronden]; }, `Fase ${faseLabel(nrUit(d.afronden))} opnieuw afgerond`); return; }
  if (t.id === "acc_toevoegen") {
    const naam = document.getElementById("nieuw_acc").value.trim(); if (!naam) return;
    wijzig(() => o.accessoires.push({ naam }), `Accessoire ${naam} toegevoegd`); return;
  }
  if (t.id === "regel_toevoegen") {
    const regel = document.getElementById("nieuwe_regel").value.trim(); if (!regel) return;
    wijzig(() => (o.werkplaatsregels ??= []).push(regel), `Regel voor de werkplaats: ${regel}`);
    toast("De serviceadviseur ziet de regel bij fase 2 en in zijn werkplaatsscherm.");
    return;
  }
  if (t.id === "uitstel_toon") {
    const vorm = document.getElementById("uitstel_form");
    vorm.hidden = !vorm.hidden;
    t.setAttribute("aria-expanded", String(!vorm.hidden));
    return;
  }
  if (t.id === "uitstel_sturen") {
    const datum = document.getElementById("uitstel_datum").value, blok = document.getElementById("uitstel_blok").value;
    const reden = document.getElementById("uitstel_reden").value.trim();
    if (!datum) { toast("Kies de nieuwe afleverdatum."); return; }
    if (!reden) { toast("Schrijf de reden erbij. Die gaat mee naar de administratie."); document.getElementById("uitstel_reden").focus(); return; }
    if (datum <= o.afleverdatum) { toast(`Uitstellen kan alleen naar later: kies een dag na ${datumKort(o.afleverdatum)}.`); return; }
    const van = `${datumKort(o.afleverdatum)}, ${blokTekst(o.aflevertijd)}`;
    wijzig(() => {
      o.uitgesteld = { van: o.afleverdatum, vanTijd: o.aflevertijd, naar: datum, reden, door: ik.naam, op: nu() };
      o.afleverdatum = datum; o.aflevertijd = blok;
    }, `Aflevering uitgesteld: ${van} wordt ${datumKort(datum)}, ${blokTekst(blok)}${reden ? `. Reden: ${reden}` : ""}. Mail naar de administratie`);
    stuurVa("uitstel", "", "", reden).then(ok => ok && toast(`Uitgesteld naar ${datumKort(datum)}. VA en adoornweerd@ hebben de nieuwe datum en de reden; de agenda schuift vanzelf mee.`, "groen"));
    return;
  }
  if (t.id === "afwijking_melden") {
    const tekst = document.getElementById("afwijking").value.trim(); if (!tekst) return;
    wijzig(() => o.opmerkingen.push({ id: Date.now(), fase: 2, tekst, open: true, auteur: ik.naam, auteurRol: ik.rol, op: nu() }), "Afwijking gemeld");
    toast(`Staat direct in de takenlijst van ${o.verkoper}; de afleverspecialist ziet hem ook. De werkplaats kan verder na zijn reactie.`); return;
  }
  if (t.id === "agenda") agendaBestand();
  if (t.id === "va_opnieuw" && o.vaOpnieuw) {
    const { soort, van, naar, reden } = o.vaOpnieuw;
    stuurVa(soort, van, naar, reden).then(ok => ok && toast("Afleverformulier alsnog verstuurd naar VA.", "groen"));
  }
  if (t.id === "vv_sturen") {
    const datum = document.getElementById("vv_datum").value, blok = document.getElementById("vv_blok").value;
    const reden = document.getElementById("vv_reden").value.trim();
    if (!datum) { toast("Kies de gewenste afleverdatum."); return; }
    if (!datumTeVroeg(o, datum)) { toast("Die datum kan gewoon, daar is geen akkoord voor nodig. Vul hem in als afleverdatum."); return; }
    if (!reden) { toast("Schrijf erbij waarom het eerder moet; dat helpt de werkplaats beslissen."); return; }
    /* de werkplaats moet de aanvraag meteen zien: een nieuwe order wordt daarom nu een concept */
    const werdConcept = nogNietOpgeslagen();
    if (werdConcept) o.log.push({ op: nu(), door: ik.naam, wat: "Opgeslagen als concept" });
    vastleggen();
    wijzig(() => { o.vervroeging = { datum, blok, reden, door: ik.naam, op: nu(), status: "open" }; },
      `Eerder afleveren aangevraagd bij de werkplaats: ${datumKort(datum)}, ${blokTekst(blok)}. Reden: ${reden}`);
    toast(`${persoonVanRol(o, "serviceadviseur")} ziet de aanvraag nu in het werkplaatsscherm.${werdConcept ? " De order is opgeslagen als concept." : ""} Je hoeft niet op het antwoord te wachten: vul de rest in en sla op.`);
    return;
  }
  if (t.id === "wijz_sturen") {
    const datum = document.getElementById("wijz_datum").value, blok = document.getElementById("wijz_blok").value;
    const reden = document.getElementById("wijz_reden").value.trim();
    if (!datum) { toast("Kies de nieuwe afleverdatum."); return; }
    if (!reden) { toast("Schrijf de reden van de wijziging erbij. Die gaat mee naar de administratie."); document.getElementById("wijz_reden").focus(); return; }
    if (datum === o.afleverdatum && blok === o.aflevertijd) { toast("Datum en tijdsblok zijn niet veranderd."); return; }
    if (datum < o.afleverdatum && datumTeVroeg(o, datum)) { toast(`Vroegst mogelijk is ${datumKort(vroegsteAflevering(o))}. Eerder kan alleen met akkoord van de werkplaats.`, "rood"); return; }
    const van = `${datumKort(o.afleverdatum)}, ${blokTekst(o.aflevertijd)}`, naar = `${datumKort(datum)}, ${blokTekst(blok)}`;
    wijzig(() => { o.afleverdatum = datum; o.aflevertijd = blok; }, `Wijziging afleverdatum naar de administratie: ${van} wordt ${naar}. Reden: ${reden}`);
    stuurVa("wijziging", van, naar, reden).then(ok => ok && toast(`Wijziging met reden gemaild naar VA en adoornweerd@: ${naar}. De werkplaats schuift mee.`, "groen"));
  }
  if (t.id === "btw_klopt") { wijzig(() => { o.te_betalen_incl = true; delete o.btw_onzeker; }, `Toe te betalen bedrag bevestigd als inclusief btw: ${bedrag(o.te_betalen)}`); return; }
  if (t.id === "kopieren") { kopieVenster(); return; }
  if (t.id === "concept_opslaan") {
    o.log.push({ op: nu(), door: ik.naam, wat: "Opgeslagen als concept" });
    vastleggen();
    toast("Opgeslagen als concept. Je vindt hem bovenaan het overzicht terug.", "groen");
    teken(); return;
  }
  if (t.id === "opslaan") {
    const open = openPunten(o, 1);
    if (open.length) { toast(`Nog open: ${open.slice(0, 3).map(p => eersteKlein(p.label)).join(", ")}${open.length > 3 ? ` en nog ${open.length - 3}` : ""}.`); return; }
    vastleggen();
    wijzig(() => { delete o.concept; }, "Order opgeslagen");
    toast("Opgeslagen. De order staat nu in het overzicht.", "groen");
  }
  if (t.id === "verwijderen" && nogNietOpgeslagen()) {
    if (onbewaardGewijzigd && !confirm("Deze order is nog niet opgeslagen. Wat je hebt ingevuld is dan weg. Toch weggaan?")) return;
    onbewaardWeggooien();
    location.href = terug.href;
    return;
  }
  if (t.id === "verwijderen") {
    const wat = o.concept ? "het concept" : "de order";
    if (!confirm(`Weet je zeker dat je ${wat} van ${klantNaam(o)} (${o.auto.model || "geen model"}) wilt verwijderen?${o.concept ? "" : " Doe dit alleen als de order is geannuleerd."}`)) return;
    if (!confirm(`Echt verwijderen? ${o.concept ? "Het concept" : "De order"} en het logboek verdwijnen. Dit kun je niet terugdraaien.`)) return;
    orders.splice(orders.indexOf(o), 1);
    bewaar(orders);
    wachtOpOpslaan().then(() => { location.href = terug.href; });
  }
  if (t.id === "log_meer") { heelLogboek = true; teken(); }
});

hoofd.addEventListener("keydown", e => {
  if (e.key === "Enter" && e.target.id === "nieuw_acc") { e.preventDefault(); document.getElementById("acc_toevoegen").click(); }
  if (e.key === "Enter" && e.target.id === "nieuwe_regel") { e.preventDefault(); document.getElementById("regel_toevoegen").click(); }
});

hoofd.addEventListener("submit", e => {
  e.preventDefault();
  const tekst = (new FormData(e.target).get("tekst") || "").trim();
  if (e.target.dataset.reactie) {
    const m = o.opmerkingen.find(x => x.id == e.target.dataset.reactie);
    if (!tekst) { toast("Schrijf eerst een reactie."); return; }
    const kant = vraagAanZet(m);
    wijzig(() => (m.reacties ??= []).push({ door: ik.naam, rol: kant, op: nu(), tekst }),
      kant === "verkoper" ? `Reactie aan de werkplaats: ${tekst}` : `Reactie van de werkplaats: ${tekst}`);
    toast(kant === "verkoper"
      ? `Je reactie staat in de takenlijst van ${persoonVanRol(o, "serviceadviseur")}. Hij zet het punt op opgelost als het echt is opgelost.`
      : `Reactie staat in de takenlijst van ${o.verkoper}.`);
    return;
  }
  if (e.target.id === "f_toevoeging") {
    if (!tekst) return;
    wijzig(() => (o.toevoegingen ??= []).push({ id: Date.now(), tekst, door: ik.naam, op: nu(), status: "nieuw" }), `Toevoeging aan de order: ${tekst}`);
    toast(`${persoonVanRol(o, "serviceadviseur")} ziet de toevoeging direct bij zijn taken en beoordeelt of hij vóór de aflevering past.`);
    return;
  }
  if (e.target.id === "f_opmerking") {
    wijzig(() => o.opmerkingen.push({ id: Date.now(), fase: gekozen, tekst, open: true, auteur: ik.naam, auteurRol: ik.rol, op: nu() }), "Open punt geplaatst");
    if (ik.rol === "serviceadviseur") toast(`Staat direct in de takenlijst van ${o.verkoper}. Hij ziet erbij dat de werkplaats wacht op zijn reactie.`);
  }
  if (e.target.id === "f_contact") {
    const fd = new FormData(e.target);
    const keuze = fd.get("datum_keuze");
    const nieuw = fd.get("nieuwe_datum");
    if (keuze === "nieuw" && !nieuw) { toast("Vul de nieuwe datum in die je met de klant hebt afgesproken."); document.getElementById("nieuwe_datum").focus(); return; }
    const veld = o.afleverdatum ? "afleverdatum" : "levertijd";
    const oud = o[veld];
    const viaAdministratie = veld === "afleverdatum" && keuze === "nieuw" && !!o.vink.factuur;
    if (veld === "afleverdatum" && keuze === "nieuw" && nieuw < oud && datumTeVroeg(o, nieuw)) { toast(`Vroegst mogelijk is ${datumKort(vroegsteAflevering(o))}. Eerder kan alleen met akkoord van de werkplaats.`, "rood"); return; }
    wijzig(() => contactVastleggen(o, ik.naam, tekst, keuze, nieuw, veld), "Contactmoment vastgelegd");
    toast(keuze === "nieuw" ? `Vastgelegd. Nieuwe verwachte datum: ${datumKort(nieuw)}.${viaAdministratie ? " De factuur was al aangevraagd, dus de wijziging gaat per mail naar VA." : ""}` : "Contactmoment vastgelegd.");
    if (viaAdministratie) stuurVa("wijziging", datumKort(oud), datumKort(nieuw), tekst);
  }
});

if (o) teken();
