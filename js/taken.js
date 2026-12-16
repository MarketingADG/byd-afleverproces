/* ROUTER-WRAP: dit paginascript draait opnieuw bij navigatie in het geheugen (zie js/ui.js).
   Daarom staat alles in een eigen functiebereik: zo botsen de const-namen niet met die van
   een vorige pagina en kan het script zonder herlading opnieuw. */
(() => {
/* Mijn taken: alles wat bij één persoon openstaat, over alle auto's heen. De vijf delen van
   verkoop en aflevering verschijnen pas als ze aan de beurt zijn en staan op naam van de
   verkoper van die auto. Een verkoper of afleverspecialist kan een taak van een collega
   overnemen; die staat dan op zijn naam.

   Feedback Mark 2026-12-10: een taak die je in één keer kunt afhandelen (klant bellen, mail
   "uw auto staat klaar", reageren op de werkplaats, kenteken, volladen, poetsapp, showroom)
   opent een venster waarin staat wat je doet en waarin je het meteen vastlegt. "Taak
   afronden" brengt je terug in de lijst en de taak is weg. De administratie krijgt geen taken
   meer: factuur en uitstel lopen per mail, buiten de module. Een aflevering van vandaag is
   een afspraak, geen taak; "Aflevering afronden" komt pas in de lijst als de dag voorbij is. */

const ik = kopbalk("taken");
const orders = laadOrders();
const kies = document.getElementById("f_persoon");

/* taken van de werkplaats ziet alleen de werkplaats zelf en de manager, ook onder Iedereen
   (feedback Mark, punt 5 en 2026-12-09): de verkoop hoeft ze niet te verwerken */
const VERKOOP = ["verkoper", "afleverspecialist"];
const alsVerkoop = VERKOOP.includes(ik.rol);
const zonderSa = !["serviceadviseur", "manager"].includes(ik.rol);
/* de verkoop kiest alleen tussen verkoopcollega's: de verkopers, de afleverspecialist en wie verder
   een order op zijn naam heeft. Standaard staat de lijst op Iedereen (feedback Mark 2026-12-15) */
const rolVan = naam => PERSONEN.find(p => p.naam === naam)?.rol;
const keuzes = alsVerkoop
  ? [...new Set([...verkopersMetOrders(orders), ik.naam])].sort(opNaam).map(naam => ({ naam, rol: rolVan(naam) }))
  : PERSONEN.filter(p => !(zonderSa && p.rol === "serviceadviseur"));
kies.innerHTML = `<option value="">Iedereen</option>` +
  keuzes.map(p => `<option value="${esc(p.naam)}">${esc(p.naam)}${p.rol ? ` · ${ROLLEN[p.rol]}` : ""}</option>`).join("");
kies.value = alsVerkoop || ik.rol === "manager" ? "" : ik.naam;

const lopend = s => s === "oranje" || s === "rood";

/* de delen van de verkoop die je met één handeling afrondt; deel 2 (factuur aanvragen) niet,
   daar hoort het afleverformulier naar VA bij en dat staat in de order */
const DEEL_VENSTER = {
  1: { doe: "Het kenteken staat in de mail van Kirpestein, een paar dagen na de aanvraag. Vul het hier in; daarna kun je de afleverdatum bevestigen en de factuur aanvragen." },
  3: { doe: "De werkplaats kon de auto niet laden. Zet hem aan de laadpaal en rond de taak af als hij vol is.", vink: "volgeladen", log: "Auto volladen afgevinkt" },
  4: { doe: "Plan de poetsbeurt in de poetsapp, minimaal 24 uur voor de aflevering; later kost het extra.", vink: "poetsapp", log: "In de poetsapp gezet afgevinkt" },
  5: { doe: "Loop de auto na in de showroom en rond de taak af als alles klopt.", vink: "showroom", log: "Gepoetst in de showroom afgevinkt",
    lijst: ["Schoon", "Kabels", "Accessoires", "Mastercare", "Calamiteitenpakket", "Kenteken op de auto"] }
};

/* Elke taak: sleutel, wie, welke auto, wat er moet, uiterste datum en kleur. */
function alleTaken() {
  const lijst = [];
  for (const o of orders) {
    if (huidigeFase(o) === "klaar") continue;
    const taak = (sleutel, rol, t) => {
      const naam = o.opgepakt?.[sleutel] || persoonVanRol(o, rol);
      lijst.push({ o, sleutel, rol, naam, opgepakt: !!o.opgepakt?.[sleutel], ...t });
    };

    /* fases zonder delen: verkoop, onderdelen, werkplaats, OTT */
    for (const nr of [1, 2, 4, "ott"]) {
      const s = faseStatus(o, nr);
      if (!lopend(s)) continue;
      const open = openPunten(o, nr);
      const f = faseInfo(nr);
      taak(`fase-${nr}`, f.eigenaar, { kleur: s, deadline: s === "rood" ? naarIso(vandaag()) : nr === 4 ? wpDeadline(o) : o.afleverdatum || o.levertijd,
        kop: o.concept && nr === 1 ? "Concept afmaken en opslaan" : `Fase ${faseLabel(nr)} · ${f.naam}`, wat: open.length ? `${open.slice(0, 2).map(p => p.label).join(", ")}${open.length > 2 ? ` en nog ${open.length - 2}` : ""}` : "Fase opnieuw afronden na heropenen", anker: nr });
    }

    /* de vijf delen, elk pas als hij aan de beurt is */
    const kentAanvraag = o.vink.kent_aangevraagd?.op?.slice(0, 10);
    const datum = { 1: kentAanvraag ? plusDagen(kentAanvraag, KENTEKEN_TAAK_NA + KENTEKEN_ROOD_NA) : o.afleverdatum || o.levertijd, 2: o.afleverdatum || o.levertijd, 3: wpDeadline(o), 4: o.afleverdatum && plusDagen(o.afleverdatum, -1), 5: o.afleverdatum };
    for (const d of verkoopDelen(o)) {
      if (!d.open || d.klaar || (d.nr === 1 && o.type === "import")) continue;
      const fase = d.nr <= 2 ? 3 : 5;
      const open = d.nr === 2 ? openPunten(o, 3).filter(p => p.key !== "factuur").map(p => p.label) : [];
      taak(`deel-${d.nr}`, "verkoper", { kleur: faseStatus(o, fase) === "rood" ? "rood" : "oranje", deadline: datum[d.nr],
        kop: `Deel ${d.nr} van 5 · ${d.label}`, wat: open.length ? `Nog open: ${open.slice(0, 3).map(eersteKlein).join(", ")}` : TYPES[o.type], anker: fase,
        ...(DEEL_VENSTER[d.nr] ? { venster: "deel", deel: d.nr } : {}) });
    }
    if (verkoopDelen(o)[4].klaar && lopend(faseStatus(o, 5)) && !(o.afleverdatum && dagenTot(o.afleverdatum) >= 0)) {
      const open = openPunten(o, 5);
      taak("aflevering", "verkoper", { kleur: faseStatus(o, 5), deadline: o.afleverdatum,
        kop: "Aflevering afronden", wat: open.map(p => p.label).slice(0, 3).join(", "), anker: 5 });
    }

    /* klant bijpraten over de levertijd; de kleur is die van de auto onderweg */
    const t = contactTimer(o);
    if (levertijdVoorbij(o))
      taak("levertijd", "verkoper", { kleur: "rood", deadline: naarIso(vandaag()), kop: "Nieuwe leverdatum afspreken", wat: `Verwacht was ${datumKort(o.levertijd)}`, venster: "contact" });
    else if (t)
      taak(`contact-${t.soort}`, t.wie, { kleur: onderwegKleur(o) === "grijs" ? "oranje" : onderwegKleur(o), deadline: naarIso(vandaag()), kop: "Contact met de klant", wat: t.tekst, venster: "contact" });

    /* auto werkplaatsklaar en afleverdatum gepland: vanaf 2 dagen vooraf de mail "uw auto staat klaar" */
    if (klaarmailTaak(o))
      taak("klaarmail", "verkoper", { kleur: "oranje", deadline: naarIso(vandaag()), kop: "Mail aan de klant: uw auto staat klaar",
        wat: `Aflevering ${datumKort(o.afleverdatum)}, ${blokTekst(o.aflevertijd)}. Versturen of overslaan`, venster: "klaarmail", anker: 5 });

    /* opmerking van de werkplaats: blijft staan tot de verkoper reageert of hem oplost */
    for (const m of wachtOpVerkoper(o))
      taak(`vraag-${m.id}`, "verkoper", { kleur: "oranje", deadline: naarIso(vandaag()),
        kop: "Reageren op de werkplaats", wat: `"${m.tekst}". De werkplaats kan pas verder na jouw reactie`, anker: m.fase, venster: "vraag", vraag: m.id });

    /* premie met uiterste registratiedatum en nog geen kenteken: oranje vanaf 10 dagen ervoor,
       rood (te laat) als de datum voorbij is */
    if (premieRegKnelt(o)) {
      const reg = premieRegistratie(o), d = dagenTot(reg);
      taak("premie-registratie", "verkoper", { kleur: d < 0 ? "rood" : "oranje", deadline: reg,
        kop: "Kenteken op tijd voor de premie", wat: `${o.premie.soort} ${typeof o.premie.bedrag === "number" ? bedrag(o.premie.bedrag) : premieWaarde(o.premie)}: kenteken uiterlijk ${datumKort(reg)} op naam${d < 0 ? ", datum is verstreken" : ""}`, anker: 3 });
    }

    /* toevoeging past niet vóór de huidige afleverdatum: verkoper kiest een nieuwe */
    const tp = toevoegingProbleem(o);
    if (tp) taak("toevoeging-datum", "verkoper", { kleur: "rood", deadline: naarIso(vandaag()),
      kop: "Nieuwe afleverdatum kiezen", wat: `Door de toevoeging is de auto pas ${datumKort(tp.gereed)} klaar; vroegste aflevering ${datumKort(vroegsteNaGereed(tp.gereed))}`, anker: 3 });

    /* eerder afleveren: de werkplaats beoordeelt, bij afwijzen kiest de verkoper een andere datum */
    if (vervroegingOpen(o))
      taak("vervroeging", "serviceadviseur", { kleur: "oranje", deadline: naarIso(vandaag()), link: "werkplaats.html",
        kop: "Eerder afleveren beoordelen", wat: `${o.vervroeging.door} vraagt ${datumKort(o.vervroeging.datum)}; normaal vroegst ${datumKort(vroegsteAflevering(o))}` });
    /* de melding aan de verkoop dat het niet gaat lukken (feedback Mark 2026-12-15); een concept
       heeft de datum in fase 1, een opgeslagen order in fase 3 */
    if (vervroegingAfgewezen(o))
      taak("vervroeging-af", "verkoper", { kleur: "rood", deadline: naarIso(vandaag()), anker: o.concept ? 1 : 3,
        kop: "Eerder afleveren gaat niet lukken", wat: `De werkplaats wees ${datumKort(o.vervroeging.datum)} af${o.vervroeging.reactie ? `: ${o.vervroeging.reactie}` : ""}. Kies een datum vanaf ${datumKort(vroegsteAflevering(o))}` });

    /* geen taken voor de administratie (feedback Mark 2026-12-10): de factuur en een uitgestelde
       aflevering gaan per mail naar VA en worden daar buiten de module om verwerkt */
  }
  return lijst;
}

function zichtbareTaken() {
  const alles = alleTaken();
  if (alsVerkoop) return alles.filter(t => VERKOOP.includes(t.rol));
  return zonderSa ? alles.filter(t => t.rol !== "serviceadviseur") : alles;
}

function rij(t, wie) {
  const href = t.link || `order.html?id=${t.o.id}${t.anker ? "#fase-" + t.anker : ""}`;
  const kanOppakken = VERKOOP.includes(ik.rol) && VERKOOP.includes(t.rol) && t.naam !== ik.naam;
  const kanVenster = t.venster && magVenster(t);
  return `<div class="taak met-actie ${kanVenster ? "klikbaar" : ""}" ${kanVenster ? `data-venster="${esc(t.o.id)}|${esc(t.sleutel)}"` : ""}>
    <span class="stip st-${t.kleur}"></span>
    <div>${kanVenster ? `<button type="button" class="wie wie-knop">${esc(klantNaam(t.o))}</button>` : `<a class="wie" href="${href}">${esc(klantNaam(t.o))}</a>`}<div class="sub">${esc(t.o.auto.model || "")}${t.o.auto.kenteken ? " · " + esc(t.o.auto.kenteken) : ""}${wie ? "" : " · " + esc(t.naam)}${t.opgepakt ? " (overgenomen)" : ""}</div></div>
    <div class="wat"><div class="kop">${esc(t.kop)}</div><div class="sub">${esc(t.wat)}</div></div>
    <div class="wanneer">${t.deadline ? (t.o.afleverdatum && t.deadline === t.o.afleverdatum ? "Aflevering " : "") + relatief(t.deadline) : ""}</div>
    <div class="actie">${kanOppakken ? `<button type="button" class="knop" data-oppakken="${t.o.id}|${t.sleutel}">Overnemen</button>`
      : kanVenster ? `<button type="button" class="knop">Openen</button>` : ""}</div>
  </div>`;
}

function teken() {
  const wie = kies.value;
  const taken = zichtbareTaken().filter(t => !wie || t.naam === wie)
    .sort((a, b) => (a.kleur === "rood" ? 0 : 1) - (b.kleur === "rood" ? 0 : 1) || (a.deadline || "9").localeCompare(b.deadline || "9"));

  const groepen = [
    ["Te laat", taken.filter(t => t.kleur === "rood")],
    ["Vandaag en morgen", taken.filter(t => t.kleur !== "rood" && t.deadline && dagenTot(t.deadline) <= 1)],
    ["Later", taken.filter(t => t.kleur !== "rood" && !(t.deadline && dagenTot(t.deadline) <= 1))]
  ];

  const rood = groepen[0][1].length;
  const collega = VERKOOP.includes(ik.rol) && wie === ik.naam
    ? zichtbareTaken().filter(t => VERKOOP.includes(t.rol) && t.naam !== ik.naam).length : 0;
  document.getElementById("samenvatting").innerHTML = (taken.length
    ? `${taken.length} ${taken.length === 1 ? "taak" : "taken"} open${rood ? `, ${rood} te laat` : ""}.`
    : "") + (collega ? ` <button type="button" class="knop link" id="team">Bekijk ${collega} ${collega === 1 ? "taak" : "taken"} van collega's om over te nemen</button>` : "");

  document.getElementById("taken").innerHTML = taken.length ? groepen.filter(([, l]) => l.length).map(([titel, l]) => `
    <section class="taken-groep"><h2>${titel} <span class="n ${titel === "Te laat" ? "rood" : ""}">${l.length}</span></h2>
      <div class="rijen">${l.map(t => rij(t, wie)).join("")}</div>
    </section>`).join("")
    : `<div class="leeg-staat"><span class="rondje">${icoon("vink", 22)}</span><h2>Niets open voor ${esc(wie || "het team")}</h2><p>${ik.rol === "administratie" ? "De administratie krijgt geen taken in de module. Een uitgestelde of gewijzigde aflevering komt per mail." : "Nieuwe taken verschijnen hier zodra ze aan de beurt zijn."}</p></div>`;
}

/* ---------- het taakvenster ---------- */

/* wie een taak in het venster mag afronden: de verkoop en de manager (dezelfde regel als de fases 1, 3 en 5) */
function magVenster(t) { return ["verkoper", "afleverspecialist", "manager"].includes(ik.rol) && t.rol === "verkoper"; }

/* een wijziging vanuit het venster: loggen, een fase die erdoor groen wordt ook, en bewaren */
function rondAf(o, fn, logtekst) {
  const voor = Object.fromEntries(FASES.map(f => [f.nr, faseStatus(o, f.nr)]));
  fn();
  if (logtekst) o.log.push({ op: nu(), door: ik.naam, wat: logtekst });
  for (const f of FASES) if (voor[f.nr] !== "groen" && faseStatus(o, f.nr) === "groen") o.log.push({ op: nu(), door: ik.naam, wat: `Fase ${faseLabel(f.nr)} afgerond` });
  bewaar(orders);
}

function contactRegels(o) {
  const k = o.klant || {};
  const tel = String(k.tel || "").trim(), mail = String(k.email || "").trim();
  return `<dl class="tv-feiten">
    <div><dt>Telefoon</dt><dd>${tel ? `<a href="tel:${esc(tel.replace(/[^\d+]/g, ""))}">${esc(tel)}</a>` : "Staat niet in de order"}</dd></div>
    <div><dt>E-mail</dt><dd>${mail ? `<a href="mailto:${esc(mail)}">${esc(mail)}</a>` : "Staat niet in de order"}</dd></div>
    <div><dt>Verwachte levering</dt><dd>${verwachteDatum(o) ? datumKort(verwachteDatum(o)) : "Nog geen datum"}</dd></div>
  </dl>`;
}

function taakVenster(t) {
  const o = t.o;
  if (t.venster === "klaarmail") { klaarmailVenster(o, ik, teken); return; }

  const dlg = document.createElement("dialog");
  dlg.className = "venster taak-venster";
  dlg.setAttribute("aria-labelledby", "tv_titel");
  const sub = [klantNaam(o), autoNaam(o), o.auto.kenteken || (meldcode(o) ? "meldcode " + meldcode(o) : "")].filter(Boolean).join(" · ");
  let doe = "", midden = "", knop = "Taak afronden";

  if (t.venster === "contact") {
    const voorbij = t.sleutel === "levertijd";
    const datum = verwachteDatum(o);
    doe = voorbij ? `De verwachte leverdatum (${datumKort(o.levertijd)}) is ${-dagenTot(o.levertijd)} dagen voorbij. Bel de klant en spreek een nieuwe datum af.`
      : t.sleutel === "contact-drieweken" ? `De auto wordt over 3 weken of minder verwacht. Bel de klant en bespreek of ${datumKort(datum)} blijft staan of dat er een nieuwe datum komt.`
      : `De helft van de levertijd is voorbij. Bel de klant met de stand van zaken en bespreek of ${datumKort(datum)} blijft staan.`;
    /* een afleverdatum die al gepland staat wijzig je in de order: daar gelden de werkdagen en de mail naar VA */
    const vast = !!o.afleverdatum && !voorbij;
    midden = `${contactRegels(o)}
      <label class="veld-lbl" for="tv_tekst">Wat is er besproken?</label>
      <textarea id="tv_tekst" class="invoer" placeholder="Bijvoorbeeld: klant gesproken, levering staat nog op schema"></textarea>
      <fieldset class="keuze-datum"><legend class="veld-lbl">Verwachte levering na dit gesprek</legend>
        ${voorbij ? "" : `<label><input type="radio" name="tv_keuze" value="blijft"> Blijft ${datumKort(datum)}</label>`}
        ${vast ? `<p class="meta">Een andere afleverdatum leg je vast in de order, bij fase 3.</p>` : `<label><input type="radio" name="tv_keuze" value="nieuw" ${voorbij ? "checked" : ""}> Nieuwe datum afgesproken</label>
        <label class="vh" for="tv_datum">Nieuwe datum</label><input id="tv_datum" type="date" class="invoer" min="${naarIso(vandaag())}">`}
      </fieldset>`;
  }
  if (t.venster === "vraag") {
    const m = o.opmerkingen.find(x => x.id == t.vraag);
    doe = "De werkplaats heeft een vraag over deze auto en kan pas verder na jouw antwoord.";
    midden = `<div class="tv-vraag"><div class="tekst">${esc(m.tekst)}</div><div class="meta">${esc(m.auteur)}, ${tijdstip(m.op)}</div>
        ${(m.reacties || []).map(r => `<div class="reactie"><div class="tekst">${esc(r.tekst)}</div><div class="meta">${esc(r.door)}, ${tijdstip(r.op)}</div></div>`).join("")}</div>
      <label class="veld-lbl" for="tv_tekst">Jouw antwoord</label>
      <textarea id="tv_tekst" class="invoer" placeholder="Je antwoord komt direct in de takenlijst van de serviceadviseur"></textarea>`;
    knop = "Antwoord versturen en taak afronden";
  }
  if (t.venster === "deel") {
    const d = DEEL_VENSTER[t.deel];
    doe = d.doe;
    if (t.deel === 1) midden = `<label class="veld-lbl" for="tv_kenteken">Kenteken</label>
      <input id="tv_kenteken" class="invoer half" autocomplete="off" placeholder="Bijvoorbeeld NGR-14-G">`;
    if (d.lijst) midden = `<ul class="tv-lijst">${d.lijst.map(x => `<li>${icoon("vink", 14)}${esc(x)}</li>`).join("")}</ul>`;
    if (t.deel === 3 && o.geladen === "nee") midden = `<p class="meta">Door de werkplaats gemeld: niet geladen, laadpaal was vol.</p>`;
  }

  dlg.innerHTML = `<div class="venster-kop"><div><h2 id="tv_titel">${esc(t.kop.replace(/^Deel \d van 5 · /, ""))}</h2><p>${esc(sub)}</p></div></div>
    <div class="tv-inhoud"><p class="tv-doe">${esc(doe)}</p>${midden}</div>
    <div class="venster-voet rij-knoppen"><button type="button" class="knop donker" id="tv_afronden">${knop}</button>
      <button type="button" class="knop" id="tv_sluiten">Sluiten</button>
      <a class="knop link" href="order.html?id=${esc(o.id)}${t.anker ? "#fase-" + t.anker : ""}">Hele order openen</a></div>`;

  const klaar = melding => { dlg.close(); toast(melding, "groen"); teken(); };
  dlg.addEventListener("close", () => dlg.remove());
  dlg.addEventListener("click", e => {
    if (e.target === dlg || e.target.id === "tv_sluiten") { dlg.close(); return; }
    if (e.target.id !== "tv_afronden") return;
    const tekst = (dlg.querySelector("#tv_tekst")?.value || "").trim();

    if (t.venster === "contact") {
      const keuze = dlg.querySelector("[name=tv_keuze]:checked")?.value || "";
      const nieuw = dlg.querySelector("#tv_datum")?.value || "";
      if (!tekst) { toast("Schrijf kort op wat er besproken is."); dlg.querySelector("#tv_tekst").focus(); return; }
      if (!keuze) { toast("Kies of de datum blijft staan of dat er een nieuwe is afgesproken."); return; }
      if (keuze === "nieuw" && !nieuw) { toast("Vul de nieuwe datum in die je met de klant hebt afgesproken."); dlg.querySelector("#tv_datum").focus(); return; }
      if (keuze === "nieuw" && nieuw < naarIso(vandaag())) { toast("De nieuwe datum ligt in het verleden."); return; }
      rondAf(o, () => contactVastleggen(o, ik.naam, tekst, keuze, nieuw, keuze === "nieuw" ? "levertijd" : undefined), "Contactmoment vastgelegd");
      klaar(keuze === "nieuw" ? `Vastgelegd. Nieuwe verwachte datum: ${datumKort(nieuw)}. De taak is afgerond.` : "Vastgelegd. De taak is afgerond.");
    }
    if (t.venster === "vraag") {
      const m = o.opmerkingen.find(x => x.id == t.vraag);
      if (!tekst) { toast("Schrijf eerst je antwoord."); dlg.querySelector("#tv_tekst").focus(); return; }
      rondAf(o, () => (m.reacties ??= []).push({ door: ik.naam, rol: "verkoper", op: nu(), tekst }), `Reactie aan de werkplaats: ${tekst}`);
      klaar(`Je antwoord staat in de takenlijst van ${persoonVanRol(o, "serviceadviseur")}. De taak is afgerond.`);
    }
    if (t.venster === "deel") {
      const d = DEEL_VENSTER[t.deel];
      if (t.deel === 1) {
        const k = kentekenOpmaak(dlg.querySelector("#tv_kenteken").value);
        if (k.replace(/-/g, "").length !== 6) { toast("Vul het kenteken in, zes tekens, bijvoorbeeld NGR-14-G."); dlg.querySelector("#tv_kenteken").focus(); return; }
        rondAf(o, () => { o.auto.kenteken = k; }, "Kenteken gewijzigd");
        klaar(`Kenteken ${k} staat in de order.${heeftTrekhaak(o) && !o.vink.witteplaat ? ` ${persoonVanRol(o, "serviceadviseur")} krijgt de taak om de witte kentekenplaat te bestellen.` : ""}`);
      } else {
        rondAf(o, () => { o.vink[d.vink] = { door: ik.naam, op: nu() }; }, d.log);
        klaar("Afgerond.");
      }
    }
  });
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector("#tv_tekst, #tv_kenteken")?.focus();
}

opDocument("click", e => {
  if (e.target.id === "team") { kies.value = ""; teken(); return; }
  const b = e.target.closest("[data-oppakken]");
  if (!b) {
    /* een taak met een venster: klik op de rij opent het venster */
    const r = e.target.closest("[data-venster]");
    if (!r || e.target.closest("a, dialog")) return;
    const [vid, vsleutel] = r.dataset.venster.split("|");
    const t = alleTaken().find(x => x.o.id === vid && x.sleutel === vsleutel);
    if (t) taakVenster(t);
    return;
  }
  const [id, sleutel] = b.dataset.oppakken.split("|");
  const o = orders.find(x => x.id === id);
  const taak = alleTaken().find(t => t.o === o && t.sleutel === sleutel);
  (o.opgepakt ??= {})[sleutel] = ik.naam;
  o.log.push({ op: nu(), door: ik.naam, wat: `Taak overgenomen van ${taak.naam}: ${taak.kop}` });
  bewaar(orders);
  toast(`Overgenomen. ${taak.naam} ziet in het logboek dat jij dit doet.`);
  teken();
});

/* kentekenmail van Kirpestein: plakken, op chassisnummer koppelen, kenteken invullen */
const kirp = document.getElementById("kirpestein");
if (kirp && ["verkoper", "afleverspecialist", "manager"].includes(ik.rol)) {
  kirp.hidden = false;
  document.getElementById("kirp_verwerken").addEventListener("click", () => {
    const gevonden = kentekenMailLezen(document.getElementById("kirp_tekst").value);
    const uit = document.getElementById("kirp_uitkomst");
    if (!gevonden.length) { uit.innerHTML = `<p class="meta rood">Geen chassisnummer gevonden. Plak de hele tekst van de mail.</p>`; return; }
    const regels = gevonden.map(({ chassis, kenteken }) => {
      const o = orders.find(x => (x.auto.chassis || "").toUpperCase() === chassis);
      if (!o) return `${chassis}: geen order met dit chassisnummer.`;
      if (!kenteken) return `${klantNaam(o)}: geen kenteken gevonden in de mail.`;
      if (o.auto.kenteken === kenteken) return `${klantNaam(o)}: had ${kenteken} al.`;
      const oud = o.auto.kenteken;
      o.auto.kenteken = kenteken;
      o.log.push({ op: nu(), door: ik.naam, wat: `Kenteken ${kenteken} uit de mail van Kirpestein${oud ? ` (was ${oud})` : ""}` });
      return `${klantNaam(o)}: kenteken ${kenteken} ingevuld.`;
    });
    bewaar(orders);
    uit.innerHTML = `<ul class="lijstje">${regels.map(r => `<li><span>${esc(r)}</span></li>`).join("")}</ul>`;
    document.getElementById("kirp_tekst").value = "";
    teken();
  });
}

kies.addEventListener("input", teken);
teken();

})();
