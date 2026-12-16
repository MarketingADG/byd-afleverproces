/* ROUTER-WRAP: dit paginascript draait opnieuw bij navigatie in het geheugen (zie js/ui.js).
   Daarom staat alles in een eigen functiebereik: zo botsen de const-namen niet met die van
   een vorige pagina en kan het script zonder herlading opnieuw. */
(() => {
/* Mijn dashboard voor verkoper en afleverspecialist (feedback Mark 2026-12-08): alles rond de
   verkoop van één persoon, niets over de werkplaats. Cijfers bovenaan, daaronder wat er nu
   van jou gevraagd wordt, de afleveringen van de komende twee weken, de auto's onderweg en
   wat er per maand is afgeleverd, en de omzet van deze maand. Alles wordt uit de orders berekend. */

const ik = kopbalk("mijn");
const orders = laadOrders();
const kies = document.getElementById("f_wie");
const bak = document.getElementById("dashboard");

kies.innerHTML = `<option value="">Iedereen</option>` + verkopersMetOrders(orders).map(n => `<option>${esc(n)}</option>`).join("");
kies.value = verkopersMetOrders(orders).includes(ik.naam) ? ik.naam : "";

const MAAND = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
const afgeleverdOp = o => o.vink.afgeleverd?.op?.slice(0, 10);

/* Wat er van de verkoper gevraagd wordt, per order de belangrijkste. Volgorde = urgentie. */
function acties(o) {
  const a = [];
  const v = o.vink;
  if (o.concept) a.push({ kleur: "grijs", wat: "Concept afmaken en opslaan", fase: 1 });
  if (!o.concept && !o.ordernummer && !handel(o)) a.push({ kleur: "oranje", wat: "CarIt-ordernummer invullen", fase: 1 });
  for (const m of wachtOpVerkoper(o)) a.push({ kleur: "rood", wat: `Werkplaats wacht op je reactie: "${m.tekst}"`, fase: m.fase });
  const tp = toevoegingProbleem(o);
  if (tp) a.push({ kleur: "rood", wat: `Nieuwe afleverdatum kiezen, vroegst ${datumKort(vroegsteNaGereed(tp.gereed))}`, fase: 3 });
  if (levertijdVoorbij(o)) a.push({ kleur: "rood", wat: "Nieuwe leverdatum afspreken met de klant" });
  else if (contactTimer(o)) a.push({ kleur: "oranje", wat: contactTimer(o).tekst });
  if (premieRegKnelt(o)) a.push({ kleur: dagenTot(premieRegistratie(o)) < 0 ? "rood" : "oranje", wat: `Kenteken uiterlijk ${datumKort(premieRegistratie(o))} op naam voor de premie`, fase: 3 });
  if (o.type === "nieuw" && v.binnen && !v.kent_aangevraagd && !o.auto.kenteken) a.push({ kleur: "oranje", wat: "Kenteken aanvragen", fase: 3 });
  if (o.type === "nieuw" && v.kent_aangevraagd && !o.auto.kenteken && kentekenTaakOpen(o)) a.push({ kleur: faseStatus(o, 3) === "rood" ? "rood" : "oranje", wat: "Kenteken toevoegen (kijk in de mail van Kirpestein)", fase: 3 });
  /* eerder afleveren: afgewezen is een actie voor de verkoper, een open aanvraag ligt bij de werkplaats */
  if (vervroegingAfgewezen(o)) a.push({ kleur: "rood", wat: `Eerder afleveren gaat niet lukken${o.vervroeging.reactie ? `: ${o.vervroeging.reactie}` : ""}. Kies een datum vanaf ${datumKort(vroegsteAflevering(o))}`, fase: o.concept ? 1 : 3 });
  else if (v.binnen && !o.afleverdatum && !vervroegingOpen(o)) a.push({ kleur: "oranje", wat: "Afleverdatum plannen", fase: 3 });
  if (!o.concept && v.binnen && o.auto.kenteken && o.afleverdatum && !v.factuur && !handel(o)) a.push({ kleur: o.afleverdatum && dagenTot(o.afleverdatum) <= 8 ? "rood" : "oranje", wat: "Afleverdatum bevestigen en factuur aanvragen", fase: 3 });
  if (o.bnp && !v.bnp_contract && o.afleverdatum && dagenTot(o.afleverdatum) <= 7) a.push({ kleur: "oranje", wat: "BNP-contract nog niet binnen", fase: 5 });
  return a;
}

function teken() {
  const wie = kies.value;
  const mijn = orders.filter(o => !wie || o.verkoper === wie);
  const lopend = mijn.filter(o => !o.concept && huidigeFase(o) !== "klaar");
  const concepten = mijn.filter(o => o.concept);
  const komend = lopend.filter(o => o.afleverdatum && dagenTot(o.afleverdatum) >= 0 && dagenTot(o.afleverdatum) <= 14)
    .sort((a, b) => a.afleverdatum.localeCompare(b.afleverdatum) || (a.aflevertijd || "").localeCompare(b.aflevertijd || ""));
  const week = komend.filter(o => dagenTot(o.afleverdatum) <= 7);
  const onderweg = lopend.filter(o => !o.vink.binnen).sort((a, b) => (a.levertijd || "9").localeCompare(b.levertijd || "9"));
  const bijpraten = lopend.filter(o => contactTimer(o) || levertijdVoorbij(o));
  const zonderKenteken = lopend.filter(o => o.type === "nieuw" && o.vink.kent_aangevraagd && !o.auto.kenteken);
  const factuurOpen = lopend.filter(o => o.vink.binnen && o.auto.kenteken && !o.vink.factuur && !handel(o));

  const lijst = [...concepten, ...lopend].flatMap(o => acties(o).map(a => ({ o, ...a })))
    .sort((a, b) => ({ rood: 0, oranje: 1, grijs: 2 }[a.kleur] - { rood: 0, oranje: 1, grijs: 2 }[b.kleur]));

  /* afgeleverd per maand, alle soorten, zes maanden terug */
  const v = vandaag();
  const maanden = [...Array(6)].map((_, n) => {
    const begin = new Date(v.getFullYear(), v.getMonth() - n, 1), eind = new Date(begin.getFullYear(), begin.getMonth() + 1, 0);
    const van = naarIso(begin), tot = naarIso(eind);
    return { naam: MAAND[begin.getMonth()], n: mijn.filter(o => afgeleverdOp(o) && afgeleverdOp(o) >= van && afgeleverdOp(o) <= tot).length };
  });
  const max = Math.max(...maanden.map(m => m.n), 1);
  /* Omzet (Jasper 2026-12-09, in plaats van de premies): wat de afgeleverde auto's deze maand
     opbrengen, incl. btw. Per auto de verkoopprijs, anders het toe te betalen bedrag. */
  const prijs = o => typeof o.verkoopprijs === "number" ? o.verkoopprijs : typeof o.te_betalen === "number" ? o.te_betalen : 0;
  const maandStart = naarIso(new Date(v.getFullYear(), v.getMonth(), 1));
  const dezeMaand = mijn.filter(o => afgeleverdOp(o) && afgeleverdOp(o) >= maandStart);
  const verkochtDezeMaand = mijn.filter(o => !o.concept && (o.aangemaakt || "").slice(0, 10) >= maandStart);
  const omzet = dezeMaand.reduce((t, o) => t + prijs(o), 0);
  const omzetVerkocht = verkochtDezeMaand.reduce((t, o) => t + prijs(o), 0);
  const zonderBedrag = dezeMaand.filter(o => !prijs(o)).length;

  const tegel = (n, lbl, kleur = "") => `<div><div class="getal ${kleur}">${n}</div><div class="lbl">${lbl}</div></div>`;
  const regel = (o, kop, sub, kleur, fase, wanneer = "") => `<a class="taak" href="order.html?id=${o.id}${fase ? "#fase-" + fase : ""}"><span class="stip st-${kleur}"></span>
    <div><div class="wie">${esc(klantNaam(o))}</div><div class="sub">${esc([autoNaam(o), o.auto.kenteken, wie ? "" : o.verkoper].filter(Boolean).join(" · "))}</div></div>
    <div class="wat"><div class="kop">${esc(kop)}</div><div class="sub">${esc(sub)}</div></div><div class="wanneer">${esc(wanneer)}</div></a>`;

  document.getElementById("samenvatting").textContent = `${wie || "Iedereen"}: ${lopend.length} lopend, ${lijst.length} ${lijst.length === 1 ? "ding" : "dingen"} te doen.`;
  bak.innerHTML = `
    <div class="kpi drie-rijen">
      ${tegel(lopend.length, "Lopende orders")}
      ${tegel(week.length, "Afleveringen komende 7 dagen")}
      ${tegel(onderweg.length, "Verkocht, nog onderweg")}
      ${tegel(bijpraten.length, "Klant bijpraten", bijpraten.length ? "oranje" : "")}
      ${tegel(zonderKenteken.length, "Kenteken aangevraagd, nog niet binnen", zonderKenteken.length ? "oranje" : "")}
      ${tegel(factuurOpen.length, "Kenteken binnen, factuur nog aanvragen", factuurOpen.length ? "oranje" : "")}
    </div>
    <section class="taken-groep dash-sectie" style="margin-bottom:16px"><h2>Te doen <span class="n ${lijst.some(x => x.kleur === "rood") ? "rood" : ""}">${lijst.length}</span></h2>
      ${lijst.length ? `<div class="rijen">${lijst.map(x => regel(x.o, x.wat, x.o.concept ? "Concept" : TYPES[x.o.type] || "", x.kleur, x.fase,
        x.o.afleverdatum ? "Aflevering " + relatief(x.o.afleverdatum) : x.o.levertijd ? "Levertijd " + relatief(x.o.levertijd) : "")).join("")}</div>`
        : `<div class="leeg-staat"><span class="rondje">${icoon("vink", 22)}</span><h2>Niets te doen</h2></div>`}
    </section>
    <div class="dash-grid">
      <section class="paneel"><h2>Afleveringen komende 2 weken</h2>
        ${komend.length ? `<div class="rijen">${komend.map(o => {
          const open = verkoopDelen(o).find(d => !d.klaar);
          return regel(o, `${datumKort(o.afleverdatum)}${o.aflevertijd ? ", " + blokTekst(o.aflevertijd) : ""}`, open ? `Nog: ${eersteKlein(open.label)}` : "Klaar voor aflevering", kaartStatus(o), 5);
        }).join("")}</div>` : `<p class="toelichting">Geen afleveringen gepland.</p>`}
      </section>
      <section class="paneel"><h2>Onderweg</h2>
        ${onderweg.length ? `<div class="rijen">${onderweg.slice(0, 8).map(o => regel(o, o.levertijd ? `Verwacht ${datumKort(o.levertijd)}` : "Levertijd nog invullen",
          o.type === "import" ? "Import" : ({ winkel: "Op voorraad, nog niet binnen gemeld", "andere-locatie": "Andere vestiging", bestelling: "Bestelling", gekocht: "Gekocht, onderweg" }[o.voorraad] || TYPES[o.type]), onderwegKleur(o), 1)).join("")}</div>
          ${onderweg.length > 8 ? `<p class="toelichting">En nog ${onderweg.length - 8}. Zie het overzicht.</p>` : ""}` : `<p class="toelichting">Geen auto's onderweg.</p>`}
      </section>
      <section class="paneel"><h2>Afgeleverd per maand</h2>
        ${maanden.slice().reverse().map(m => `<div class="balk-rij"><span>${m.naam}</span><div class="baan"><div class="balk" style="width:${Math.round(m.n / max * 100)}%"></div></div><span class="n">${m.n}</span></div>`).join("")}
      </section>
      <section class="paneel"><h2>Omzet ${MAAND[v.getMonth()]}</h2>
        <div class="afl-cijfers"><div><div class="getal">${bedrag(omzet) || "€ 0"}</div><div class="lbl">${dezeMaand.length} ${dezeMaand.length === 1 ? "auto" : "auto's"} afgeleverd, incl. btw</div></div></div>
        <p class="toelichting">Verkocht deze maand: ${verkochtDezeMaand.length} ${verkochtDezeMaand.length === 1 ? "auto" : "auto's"}, ${bedrag(omzetVerkocht) || "€ 0"} incl. btw.${zonderBedrag ? ` ${zonderBedrag} afgeleverd zonder bedrag, die tellen niet mee.` : ""} Per auto de verkoopprijs, anders het toe te betalen bedrag.</p>
      </section>
    </div>`;
}

kies.addEventListener("input", teken);
teken();

})();
