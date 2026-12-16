/* ==========================================================================
   Het afleverproces: fases, wie ze afrondt, welke punten erin zitten en hoe de
   stoplichtkleur wordt bepaald. Bron: docs/bron/Systeemuitleg Digitaal Afleverproces
   BYD versie 1.docx.

   Dit bestand bevat alleen regels, geen schermcode. Straks moet de database dezelfde
   regels afdwingen (RPC fase_afronden); tot die tijd is dit de enige plek waar ze staan.
   ========================================================================== */

const ROLLEN = {
  verkoper: "Verkoper",
  afleverspecialist: "Afleverspecialist",
  serviceadviseur: "Serviceadviseur",
  poetser: "Poetser",
  administratie: "Administratie",
  manager: "Manager"
};

/* Handel (feedback Mark 2026-12-08): auto verkocht aan een handelaar. Alleen het afleverformulier
   naar VA, met afleverdatum ZSM: geen werkplaats, geen afleverdatum, geen contract. */
const TYPES = { nieuw: "Nieuw", gebruikt: "Gebruikt", import: "Import", handel: "Handel, alleen afleverformulier" };
const handel = o => o.type === "handel";

/* Particulier of zakelijk (feedback Mark 2026-12-08). Kiest het systeem zelf uit de offerte, het
   verkoopkanaal of een ingevulde bedrijfsnaam; de verkoper kan het omzetten. Zakelijk: bedrijfsnaam
   verplicht, contactpersoon of berijder niet, want soms is er geen berijder. */
const KLANTSOORTEN = { particulier: "Particulier", zakelijk: "Zakelijk" };
function klantSoort(o) {
  const s = o.klant?.soort;
  if (s === "particulier" || s === "zakelijk") return s;
  return o.zakelijk || /^zakelijk/.test(o.kanaal || "") || String(o.klant?.bedrijf || "").trim() ? "zakelijk" : "particulier";
}

/* Kenteken zoals op de plaat, met streepjes, hoe het ook is ingetypt (feedback Mark 2026-12-08).
   Nederlandse kentekens hebben zes tekens; de streepjes staan waar letters en cijfers wisselen,
   en een blok van vier wordt twee keer twee (XX-99-99, 99-XX-XX). Iets anders blijft zoals het is. */
function kentekenOpmaak(k) {
  const kaal = String(k || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (kaal.length !== 6) return String(k || "").trim().toUpperCase();
  const blokken = kaal.match(/[A-Z]+|[0-9]+/g);
  if (blokken.length === 3) return blokken.join("-");
  if (blokken.length === 2) {
    const [a, b] = blokken;
    if (a.length === 2 && b.length === 4) return `${a}-${b.slice(0, 2)}-${b.slice(2)}`;
    if (a.length === 4 && b.length === 2) return `${a.slice(0, 2)}-${a.slice(2)}-${b}`;
  }
  return kaal;
}

/* All-season banden op de order: dan wil de werkplaats de bandenmaat weten om ze te bestellen
   (feedback Mark 2026-12-08). De verkoper vult hem in bij de verkoop, in fase 1 (Mark 2026-12-09);
   is hij dan nog niet bekend, dan komt de vraag terug als de auto binnen is. Invullen mag, het
   hoeft nergens (Mark 2026-12-10). Hij staat ook op het briefje voor de voorruit, met een lijn
   om hem met de hand in te vullen als hij leeg is. */
function heeftAllseason(o) { return (o.accessoires || []).some(a => /all.?season|allseason|winterband/i.test(a.naam || "")); }

const VOORRAAD = {
  winkel: "Eigen voorraad, op de winkel",
  "andere-locatie": "Eigen voorraad, andere locatie",
  bestelling: "Niet op voorraad, bestellen"
};

/* Herkomst bij een gebruikte auto (feedback vestiging 2026-11-04). Eigen voorraad op de
   winkel dekt negen van de tien gevallen en is daarom de standaard. */
const VOORRAAD_GEBRUIKT = {
  winkel: "Eigen voorraad, op de winkel",
  "andere-locatie": "Eigen voorraad, andere locatie",
  gekocht: "Gekocht, onderweg"
};

/* Verkoopkanaal, met de schrijfwijze die BYD in het Rebate-rapport eist (tabblad Explanation). */
const KANALEN = {
  "particulier-koop": "Particulier, koop",
  "particulier-lease": "Particulier, private lease",
  "zakelijk-koop": "Zakelijk, koop",
  "zakelijk-lease": "Zakelijk, lease",
  verhuur: "Verhuur",
  demo: "Demo"
};
/* Waar de factuur heen gaat (feedback Mark 2026-11-23). Bij zakelijke lease altijd naar de
   verkoper, niet naar de klant. Dezelfde regel staat in de edge function aflever-mail. */
const FACTUUR_NAAR = { klant: "E-mailadres van de klant", ander: "Ander e-mailadres", verkoper: "E-mailadres van de verkoper (zakelijke lease)" };
/* Alleen een regel in het afleverformulier: VA stuurt de factuur, de module mailt die niet. De enige mail
   van de module aan een klant is "uw auto staat klaar" (klaarmailInhoud, verderop). */
function zakelijkeLease(o) { return o.kanaal === "zakelijk-lease"; }
function factuurNaar(o) { return zakelijkeLease(o) ? "verkoper" : (o.factuur_naar || "klant"); }
const KANAAL_BYD = {
  "particulier-koop": "Private Purchase", "particulier-lease": "Private Lease", "zakelijk-koop": "Business Purchase",
  "zakelijk-lease": "Business Lease", verhuur: "RaC", demo: "Retail Demo"
};

const MODELLEN = ["DOLPHIN SURF", "DOLPHIN G", "ATTO 2", "ATTO 2 DM-i", "ATTO 3 EVO", "SEAL",
  "SEAL 6 DM-i", "SEAL U", "SEAL U DM-i", "SEALION 7"];

/* Afleveringen gaan altijd in een vast blok van anderhalf uur. Bewaard wordt de begintijd. */
const AFLEVERBLOKKEN = { "09:30": "11:00", "11:00": "12:30", "13:00": "14:30", "14:30": "16:00", "16:00": "17:30" };
function blokTekst(t) { return t ? `${t.replace(":", ".")} tot ${(AFLEVERBLOKKEN[t] || "").replace(":", ".")}` : ""; }

/* Laden na de werkplaats: is de laadpaal vrij, dan laadt de werkplaats; zit hij vol, dan zet
   de werkplaats "niet geladen" en is volladen daarna aan de verkoop. */
const LADEN = { ja: "Geladen door de werkplaats", nee: "Niet geladen, laadpaal vol" };
function volGeladen(o) { return o.geladen === "ja" || !!o.vink?.volgeladen; }

/* Kolommen op het bord. "ott" (5.1) is geen eigen kolom: hij hoort bij aflevering maar
   start al tegelijk met fase 4. Auto binnen (3) en aflevering (5) staan op naam van de
   verkoper; de afleverspecialist kan ze overnemen (`overname`). */
const FASES = [
  { nr: 1, naam: "Verkoop", eigenaar: "verkoper" },
  { nr: 2, naam: "Onderdelen", eigenaar: "serviceadviseur" },
  { nr: 3, naam: "Auto binnen", eigenaar: "verkoper", overname: "afleverspecialist" },
  { nr: 4, naam: "Werkplaats", eigenaar: "serviceadviseur" },
  { nr: "ott", naam: "OTT-code", eigenaar: "afleverspecialist" },
  { nr: 5, naam: "Aflevering", eigenaar: "verkoper", overname: "afleverspecialist" }
];
const BORD_FASES = FASES.filter(f => f.nr !== "ott");

function faseInfo(nr) { return FASES.find(f => f.nr === nr); }

/* ---------- datums ---------- */

function vandaag() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
function naarDatum(iso) { if (!iso) return null; const [j, m, d] = iso.slice(0, 10).split("-").map(Number); return new Date(j, m - 1, d); }
function naarIso(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function plusDagen(iso, n) { const d = naarDatum(iso); d.setDate(d.getDate() + n); return naarIso(d); }
function dagenTot(iso) { return Math.round((naarDatum(iso) - vandaag()) / 864e5); }

/* Werkdagen = maandag t/m vrijdag. Of zaterdag meetelt is open vraag 8 in docs/plan.md. */
function plusWerkdagen(iso, n) {
  const d = naarDatum(iso);
  while (n > 0) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) n--; }
  return naarIso(d);
}

function nuMoment() { const d = new Date(); return `${naarIso(d)}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; }
function datumKortP(iso) { return typeof datumKort === "function" ? datumKort(iso) : iso; }

/* ---------- waarden in een order lezen en zetten via een pad als "klant.naam" ---------- */

function lees(o, pad) { return pad.split(".").reduce((v, k) => (v == null ? v : v[k]), o); }
function zet(o, pad, waarde) {
  const delen = pad.split("."); const laatste = delen.pop();
  const doel = delen.reduce((v, k) => (v[k] ??= {}), o);
  doel[laatste] = waarde;
}

/* ---------- de punten per fase ----------
   soort: tekst, getal, datum, tijd, keuze, janee, vink, actie, upload, tekstvak,
          onderdelen, poets, info
   Een punt met `pad` bewaart zijn waarde in de order zelf; een vink of actie in
   order.vink[key] als { door, op }. */

function puntenVoor(o, nr) {
  const nieuw = o.type === "nieuw";
  const p = [];
  const add = (groep, punt) => p.push({ groep, verplicht: true, ...punt });
  /* De afleverdatum plan je bij binnenkomst. Bij de factuuraanvraag bevestig je hem; daarna
     gaat een wijziging via de administratie. */
  /* volgt: in fase 1 mag de datum nog volgen als de werkplaats een aanvraag voor eerder afleveren
     beoordeelt (zie datumVolgt). In fase 3 niet: de factuur kan pas met een echte datum. */
  const afspraak = (groep, volgt = false) => {
    add(groep, { key: "afleverdatum", label: "Afleverdatum", soort: "datum", pad: "afleverdatum", volgt,
      hint: o.type === "import" && !o.auto?.kenteken ? "Import: verwachte datum, definitief zodra het kenteken er is" : "Plan je bij binnenkomst. Zet de afspraak daarna in de agenda van bydgroningen@" });
    add(groep, { key: "aflevertijd", label: "Tijdsblok", soort: "blok", pad: "aflevertijd", volgt });
  };

  if (nr === 1 && handel(o)) return puntenHandel(o);
  if (nr === 1) {
    /* het getekende contract staat in de module, niet in CarIt (feedback Mark 2026-11-23); het gaat
       weg met de rest van de klantgegevens, 30 dagen na de aflevering */
    /* de order staat standaard op je eigen naam; wie fase 1 mag invullen kan hem op een collega zetten
       (feedback Mark 2026-11-25) */
    add("Order", { key: "verkoper", label: "Verkoper", soort: "keuze", pad: "verkoper", opties: Object.fromEntries(verkoopNamen(o).map(n => [n, n])) });
    add("Order", { key: "contract", label: "Getekend contract", soort: "upload", hint: "Upload het getekende contract als pdf, jpg of png (maximaal 8 MB). Bij de aflevering open en print je het hier" });
    /* bij sommige leaseorders tekent de berijder een afleverformulier van de leasemaatschappij; dat staat
       dan vooraf in de module, zodat bij de aflevering alles compleet is (feedback Mark 2026-12-10) */
    add("Order", { key: "berijdersformulier", label: "Afleverformulier leasemaatschappij", soort: "upload", verplicht: false,
      hint: "Alleen bij lease als de berijder bij de aflevering een formulier moet tekenen. Upload het als pdf, jpg of png (maximaal 8 MB); bij de aflevering open en print je het" });
    add("Order", { key: "orderbev", label: "Orderbevestiging staat in CarIt", soort: "vink" });
    add("Order", { key: "ordernummer", label: "Ordernummer CarIt", soort: "tekst", pad: "ordernummer", hint: "Neem over uit CarIt zodra de order daar staat. Komt bewust niet uit de offertemodule" });
    add("Order", { key: "type", label: "Soort", soort: "keuze", pad: "type", opties: TYPES });
    /* werkplaats overslaan kies je alleen bij het aanmaken, links in het menu (feedback Mark 2026-12-10);
       de regel hier in fase 1 is daarom weg */
    if (nieuw) add("Order", { key: "voorraad", label: "Waar komt de auto vandaan", soort: "keuze", pad: "voorraad", opties: VOORRAAD });
    if (o.type === "gebruikt") add("Order", { key: "voorraad", label: "Waar komt de auto vandaan", soort: "keuze", pad: "voorraad", opties: VOORRAAD_GEBRUIKT });
    add("Order", { key: "levertijd", label: "Afgesproken levertijd", soort: "datum", pad: "levertijd", hint: "Start de levertijd-timer" });
    add("Order", { key: "te_betalen", label: "Totaal toe te betalen bedrag incl. btw", soort: "getal", pad: "te_betalen", eenheid: "€", hint: "Heeft de administratie nodig voor de factuur. Altijd inclusief btw, ook bij een zakelijke order" });
    add("Order", { key: "mastercare", label: "Mastercare", soort: "janee", pad: "mastercare" });
    add("Order", { key: "ott", label: "OTT-tenaamstelling", soort: "janee", pad: "ott" });
    if (o.ott) add("Order", { key: "ott_via", label: "Via wie wordt de OTT opgevraagd", soort: "tekst", pad: "ott_via" });
    add("Order", { key: "bnp", label: "Financiering via BNP Paribas", soort: "janee", pad: "bnp" });
    if (o.bnp) add("Order", { key: "bnp_contract", label: "BNP-contract ontvangen", soort: "vink", verplicht: false, hint: "Afvinken zodra BNP het contract stuurt; moet er zijn vóór de aflevering" });

    klantPunten(o, add);
    add("Klant", { key: "k_postcode", label: "Postcode", soort: "tekst", pad: "klant.postcode" });
    add("Klant", { key: "k_huisnr", label: "Huisnummer", soort: "tekst", pad: "klant.huisnr" });
    add("Klant", { key: "k_email", label: "E-mail", soort: "tekst", pad: "klant.email" });
    add("Klant", { key: "k_tel", label: "Telefoon", soort: "tekst", pad: "klant.tel" });

    if (o.type === "gebruikt") add("Auto", { key: "model", label: "Merk en model", soort: "tekst", pad: "auto.model" });
    else add("Auto", { key: "model", label: "Model", soort: "keuze", pad: "auto.model", opties: Object.fromEntries(MODELLEN.map(m => [m, m])) });
    if (nieuw) {
      add("Auto", { key: "uitvoering", label: "Uitvoering", soort: "tekst", pad: "auto.uitvoering", verplicht: false, hint: "Bijvoorbeeld Boost of Comfort. Nodig voor het premierapport aan BYD" });
      add("Auto", { key: "kleur", label: "Kleur", soort: "tekst", pad: "auto.kleur", verplicht: false });
    }
    if (o.voorraad === "bestelling" && nieuw) {
      add("Auto", { key: "bgpc", label: "Besteld in BGPC", soort: "vink" });
      add("Auto", { key: "chassis", label: "Chassisnummer", soort: "tekst", pad: "auto.chassis", verplicht: false, hint: "Koppelen zodra bekend" });
    } else if (o.type === "import") {
      add("Auto", { key: "chassis", label: "Auto uit de importlijst", soort: "importkeuze", pad: "auto.chassis", hint: "Kenteken en binnenmelding lopen via de importlijst" });
    } else if (o.type === "gebruikt") {
      /* een occasion heeft al een kenteken; dat komt uit de offerte en hoeft in fase 3 niet opnieuw (feedback Mark) */
      add("Auto", { key: "kenteken", label: "Kenteken", soort: "tekst", pad: "auto.kenteken", kenteken: true, hint: "Komt mee uit de offerte" });
      add("Auto", { key: "chassis", label: "Chassisnummer", soort: "tekst", pad: "auto.chassis", verplicht: false });
    } else {
      add("Auto", { key: "chassis", label: "Chassisnummer of kenteken", soort: "tekst", pad: "auto.chassis" });
    }
    if (o.voorraad === "andere-locatie" && nieuw) {
      add("Auto", { key: "rdc", label: "Transport ingepland via RDC", soort: "vink", verplicht: false, hint: "Indien nodig" });
      add("Auto", { key: "team_info", label: "Team geïnformeerd, ook Meppel", soort: "actie", knop: "Stuur melding met chassisnummer" });
    }
    if (o.voorraad === "winkel" && (nieuw || o.type === "gebruikt")) {
      afspraak("Auto", true);
      add("Auto", { key: "binnen", label: "Auto binnen gemeld", soort: "actie", knop: "Auto is binnen", hint: "Staat al op de vestiging, dus meteen binnen melden" });
    }
    /* de verkoper ziet welke accessoires er uit de offerte zijn meegekomen (feedback Mark) */
    /* de verkoper kan ze in fase 1 aanvullen (feedback Mark 2026-12-08), tot de werkplaats ze heeft
       gecontroleerd; daarna gaat iets erbij via Toevoegingen */
    const accVast = !!o.vink?.w_gecontroleerd || fase1Vergrendeld(o);
    add("Auto", { key: "accessoires", label: "Accessoires", soort: "lijst", alleenLezen: accVast, verplicht: false,
      hint: accVast ? "De werkplaats heeft ze gecontroleerd. Komt er iets bij, gebruik dan Toevoegingen rechts." : "Uit de offerte; vul aan wat de klant erbij neemt. De serviceadviseur controleert ze in fase 2 tegen de orderbevestiging uit CarIt." });
    if (heeftAllseason(o)) add("Auto", { key: "banden", label: "Bandenmaat", soort: "tekst", pad: "auto.banden", verplicht: false,
      hint: "All-season banden op de order. Vul de maat in, bijvoorbeeld 225/50 R18. De werkplaats bestelt de banden ermee en hij komt op het briefje" });

    if (nieuw) {
      add("Premie en deal", { key: "premie", label: "Premie", soort: "premiekeuze", pad: "premie.id", verplicht: false });
      if (typeof o.premie?.pct === "number") add("Premie en deal", { key: "premie_bedrag", label: "Premiebedrag incl. btw", soort: "getal", pad: "premie.bedrag", eenheid: "€",
        hint: `${o.premie.soort}: ${o.premie.pct.toLocaleString("nl-NL")}% van de netto catalogusprijs excl. btw en bpm, inclusief fabrieksopties. Reken het om naar incl. btw (× 1,21); dit bedrag komt in het afleverformulier` });
      add("Premie en deal", { key: "kanaal", label: "Verkoopkanaal", soort: "keuze", pad: "kanaal", opties: KANALEN, verplicht: false, hint: "Nodig voor het premierapport aan BYD" });
      add("Premie en deal", { key: "verkoopprijs", label: "Verkoopprijs inclusief btw", soort: "getal", pad: "verkoopprijs", eenheid: "€", verplicht: false });
      /* premie en deal horen alleen bij een nieuwe auto (feedback vestiging 2026-11-04) */
      add("Premie en deal", { key: "deal", label: "Speciale deal", soort: "janee", pad: "heeftDeal", verplicht: false, hint: "Eigen afspraak met de klant, buiten de premielijst" });
    }
    if (nieuw && o.heeftDeal) {
      add("Premie en deal", { key: "deal_oms", label: "Omschrijving deal", soort: "tekst", pad: "deal.omschrijving" });
      add("Premie en deal", { key: "deal_bedrag", label: "Bedrag deal", soort: "getal", pad: "deal.bedrag", eenheid: "€" });
      add("Premie en deal", { key: "deal_code", label: "BYD-code van de deal", soort: "tekst", pad: "deal.code", hint: "Bijvoorbeeld DB_2026051. Komt als BYD-premiecode in het afleverformulier" });
      add("Premie en deal", { key: "deal_toegezegd", label: "Wie heeft de deal toegezegd", soort: "tekst", pad: "deal.toegezegd", hint: "Komt in het afleverformulier voor VA" });
    }

    add("Inruil", { key: "inruil", label: "Inruil", soort: "janee", pad: "heeftInruil" });
    if (o.heeftInruil) {
      add("Inruil", { key: "i_kenteken", label: "Kenteken inruil", soort: "tekst", pad: "inruil.kenteken", kenteken: true });
      /* bewust leeg bij binnenkomst: de boekwaarde is vaak lager dan de inruilprijs uit de offerte (feedback Mark 2026-11-23) */
      const offerteWaarde = typeof o.inruil?.offerteWaarde === "number" ? `Inruilprijs in de offerte: € ${o.inruil.offerteWaarde.toLocaleString("nl-NL")}. ` : "";
      add("Inruil", { key: "i_boekwaarde", label: "Boekwaarde", soort: "getal", pad: "inruil.boekwaarde", eenheid: "€", hint: `${offerteWaarde}De boekwaarde is vaak lager dan de inruilprijs, bijvoorbeeld door premies. Vul de echte boekwaarde in` });
      add("Inruil", { key: "i_opm", label: "Opmerkingen inruil", soort: "tekst", pad: "inruil.opm", verplicht: false, hint: "Bijvoorbeeld losse inkoop" });
    }
    add("Opmerkingen", { key: "wpregels", label: "Regels voor de werkplaats", soort: "regels", verplicht: false, hint: "Afspraken met de klant waar de werkplaats op moet letten, zoals bijlakken of een krasje linksvoor. Komt mee uit de offerte als de verkoper ze daar invult." });
    add("Opmerkingen", { key: "opm_verkoop", label: "Opmerkingen voor het team", soort: "tekstvak", pad: "opm_verkoop", verplicht: false, hint: "Bijvoorbeeld: levering op verjaardag" });
  }

  if (nr === 2) {
    if ((o.werkplaatsregels || []).length) add("Werkplaats", { key: "wpregels", label: "Regels voor de werkplaats", soort: "regels", alleenLezen: true, verplicht: false, hint: "Van de verkoop, uit de offerte of fase 1." });
    add("Werkplaats", { key: "accessoires", label: "Accessoires", soort: "lijst", verplicht: false, hint: "Uit de offerte. Controleer ze tegen de orderbevestiging in CarIt en vul aan wat mist." });
    add("Werkplaats", { key: "w_gecontroleerd", label: "Orderbevestiging gecontroleerd en accessoires ingevoerd", soort: "vink",
      hint: o.ordernummer ? `Ordernummer CarIt: ${o.ordernummer}. Zoek daarop in CarIt om de orderbevestiging en de accessoires na te lopen` : "De verkoop heeft het CarIt-ordernummer nog niet ingevuld; zoek in CarIt op klantnaam of vraag ernaar" });
    add("Werkplaats", { key: "onderdelen", label: "Onderdelen besteld, met verwachte leverdatum", soort: "onderdelen", hint: "Na het bestellen alleen de verwachte leverdatum invullen; binnen melden hoeft niet meer" });
    add("Werkplaats", { key: "werkorder", label: "Werkordernummer", soort: "tekst", pad: "werkorder" });
    add("Afronden", { key: "f2_klaar", label: "Onderdelen geregeld", soort: "vink", donker: true, knopTekst: "Fase 2 afgerond", hint: "Hiermee rond je fase 2 af; de verkoop ziet dat de onderdelen geregeld zijn" });
  }

  if (nr === 3) {
    afspraak("Ontvangst");
    add("Ontvangst", { key: "binnen", label: "Auto binnen gemeld", soort: "actie", knop: "Auto is binnen" });
    if (heeftAllseason(o)) add("Ontvangst", { key: "banden", label: "Bandenmaat", soort: "tekst", pad: "auto.banden", verplicht: false,
      hint: "All-season banden op de order. Bij de verkoop niet ingevuld? Lees de maat dan af van de band, bijvoorbeeld 225/50 R18. Komt op het briefje" });
    if (o.type === "nieuw") {
      add("Kenteken", { key: "kent_aangevraagd", label: "Kenteken aangevraagd", soort: "actie", knop: "Kenteken aangevraagd" });
      const reg = premieRegistratie(o);
      add("Kenteken", { key: "kenteken", label: "Kenteken", soort: "tekst", pad: "auto.kenteken", kenteken: true, hint: [
        reg && `${o.premie.soort}: kenteken uiterlijk ${datumKortP(reg)} op naam, anders vervalt de premie`,
        heeftTrekhaak(o) && "Trekhaak op de order: zodra het kenteken er staat, krijgt de serviceadviseur de taak om de witte kentekenplaat te bestellen"
      ].filter(Boolean).join(". ") });
    }
    /* een occasion heeft al een kenteken: niets aanvragen, alleen overnemen (feedback vestiging) */
    if (o.type === "gebruikt") add("Kenteken", { key: "kenteken_info", label: "Kenteken", soort: "info", tekst: o.auto?.kenteken ? `${o.auto.kenteken}, uit fase 1. Een occasion heeft al een kenteken.` : "Vul het kenteken in bij fase 1.", verplicht: false });
    if (o.type === "import") add("Kenteken", { key: "kenteken", label: "Kenteken", soort: "import", hint: "Komt vanzelf binnen zodra de importlijst op kenteken bekend staat" });
    add("Ontvangst", { key: "wp_deadline", label: "Werkplaats klaar uiterlijk", soort: "info", tekst: "Volgt uit de afleverdatum.", verplicht: false });
    add("Afspraak met klant", { key: "k_geboorte", label: "Geboortedatum klant", soort: "datum", pad: "klant.geboortedatum", verplicht: false, hint: "Voor de verzekeringsofferte" });
    add("Afspraak met klant", { key: "k_schadevrij", label: "Schadevrije jaren", soort: "getal", pad: "klant.schadevrij", verplicht: false });
    add("Afspraak met klant", { key: "verzekering", label: "Verzekering besproken", soort: "janee", pad: "verzekering", hint: "Alles onder één dak, originele onderdelen, BYD-monteurs" });
    /* gaan mee in het afleverformulier naar VA (feedback Mark 2026-11-23) */
    add("Administratie", { key: "km", label: "Actuele kilometerstand", soort: "getal", pad: "auto.km", eenheid: "km", hint: "Komt in het afleverformulier voor VA" });
    add("Administratie", { key: "km_jaar", label: "Aantal km per jaar", soort: "getal", pad: "km_per_jaar", eenheid: "km", verplicht: false, hint: "Bij lease of financiering. Komt in het afleverformulier als het is ingevuld" });
    if (zakelijkeLease(o)) add("Administratie", { key: "factuur_naar_info", label: "E-mailadres voor de factuur", soort: "info", verplicht: false, tekst: "Zakelijke lease: in het afleverformulier voor VA staat altijd het e-mailadres van de verkoper." });
    else {
      add("Administratie", { key: "factuur_naar", label: "E-mailadres voor de factuur", soort: "keuze", pad: "factuur_naar", opties: FACTUUR_NAAR, verplicht: false, hint: `Komt in het afleverformulier; VA stuurt de factuur. Leeg laten is het e-mailadres van de klant${o.klant?.email ? `: ${o.klant.email}` : ", maar dat staat nog niet in fase 1"}` });
      if (o.factuur_naar === "ander") add("Administratie", { key: "factuur_email", label: "Ander e-mailadres voor de factuur", soort: "tekst", pad: "klant.factuur_email" });
    }
    add("Administratie", { key: "factuur", label: "Afleverdatum bevestigd en factuur aangevraagd", soort: "actie", knop: "Bevestigen en factuur aanvragen", hint: "Laatste moment om de afleverdatum zelf aan te passen" });
  }

  if (nr === 4) {
    add("Planning", { key: "wp_ingepland", label: "Ingepland in de werkplaats", soort: "vink" });
    add("Afleverklaar", { key: "geladen", label: "Laden", soort: "keuze", pad: "geladen", opties: LADEN, hint: "Laadpaal vrij: laden. Vol: niet geladen, dan laadt de verkoop" });
    if (o.auto?.phev) add("Afleverklaar", { key: "getankt", label: "Getankt", soort: "vink", hint: "Plug-in hybride" });
    /* onderaan, als afsluiting van de fase */
    add("Afronden", { key: "wp_klaar", label: "Auto werkplaatsklaar", soort: "vink", hint: "Hiermee rond je de werkplaats af. De afspraak in de agenda gaat vanzelf naar WP-klaar" });
  }

  if (nr === "ott") {
    add("OTT", { key: "ott_code", label: "OTT-code opgevraagd bij financiering of lease", soort: "tekst", pad: "ott_code" });
  }

  if (nr === 5) {
    add("Voorbereiding", { key: "w_gelezen", label: "Opmerkingen werkplaats gelezen en open punten opgelost", soort: "vink" });
    if (o.bnp) add("Voorbereiding", { key: "bnp_contract", label: "BNP-contract ontvangen", soort: "vink", hint: "Zodat het contract bij de aflevering klaarligt. Afvinken kan ook al in fase 1" });
    if (o.geladen === "ja") add("Voorbereiding", { key: "volgeladen_info", label: "Auto volgeladen", soort: "info", tekst: "Geladen door de werkplaats.", verplicht: false });
    else add("Voorbereiding", { key: "volgeladen", label: "Auto volladen", soort: "vink", hint: o.geladen === "nee" ? "De werkplaats kon niet laden, laadpaal was vol" : "" });
    /* het poetsen loopt via de aparte poetsapp; hier alleen vastleggen dat hij erin staat */
    add("Voorbereiding", { key: "poetsapp", label: "In de poetsapp gezet", soort: "vink", hint: "Plan de poetsbeurt in de poetsapp, minimaal 24 uur vooraf, anders extra kosten" });
    add("Voorbereiding", { key: "showroom", label: "Gepoetst in de showroom. Check: schoon, kabels, accessoires, mastercare, calamiteitenpakket, kenteken op de auto", soort: "vink" });
    add("Voorbereiding", { key: "km", label: "Kilometerstand", soort: "getal", pad: "auto.km", eenheid: "km" });
    if (o.vink?.contract?.bestand || o.vink?.contract?.fleetVan) add("Voorbereiding", { key: "contract", label: "Getekend contract", soort: "upload", alleenLezen: true, verplicht: false, hint: "Open en print het voor de aflevering" });
    if (o.vink?.berijdersformulier?.bestand || /lease/.test(o.kanaal || "")) add("Voorbereiding", { key: "berijdersformulier", label: "Afleverformulier leasemaatschappij", soort: "upload", verplicht: false,
      hint: "Moet de berijder een formulier van de leasemaatschappij tekenen? Upload het hier en print het voor de aflevering" });
    add("Voorbereiding", { key: "klaarmail", label: "Mail aan de klant: uw auto staat klaar", soort: "klaarmail", verplicht: false });
    /* alleen als er na de verkoop iets is toegevoegd: dan kan het totaal afwijken van de order */
    if ((o.toevoegingen || []).some(t => t.status !== "ingetrokken")) add("Voorbereiding", { key: "bedragen_klopt", label: "Bedragen gecontroleerd met de order", soort: "vink", hint: "Er is na de verkoop een accessoire toegevoegd: controleer of het toe te betalen bedrag klopt met de bedragen op de order" });
    add("Voorbereiding", { key: "betaling", label: "Betaling gecontroleerd", soort: "vink", hint: o.te_betalen != null && o.te_betalen !== "" ? `Toe te betalen: € ${Number(o.te_betalen).toLocaleString("nl-NL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "Ontvangen bankbetalingen" });
    add("Aflevering", { key: "afgeleverd", label: "Aflevering afgerond", soort: "actie", knop: "Aflevering afgerond" });
  }
  return p;
}

/* Is één punt ingevuld? */
function puntKlaar(o, punt) {
  /* na 30 dagen zijn de klantgegevens gewist; dat heropent fase 1 niet */
  if (o.gewist && punt.pad?.startsWith("klant.")) return true;
  if (punt.soort === "info" || punt.soort === "lijst" || punt.soort === "regels" || punt.soort === "klantsoort") return true;
  if (punt.volgt && datumVolgt(o)) return true;
  if (punt.soort === "klaarmail") return klaarmailGedaan(o);
  if (punt.soort === "vink" || punt.soort === "actie" || punt.soort === "upload") return !!o.vink?.[punt.key];
  if (punt.soort === "janee") return typeof lees(o, punt.pad) === "boolean";
  if (punt.soort === "onderdelen") return (o.accessoires || []).every(a => a.besteld && a.verwacht);
  /* een poetsbeurt na de aflevering telt niet als ingepland */
  if (punt.soort === "poets") return !!o.poets?.datum && !(o.afleverdatum && o.poets.datum > o.afleverdatum);
  if (punt.soort === "import") return !!o.auto?.kenteken;
  const v = lees(o, punt.pad);
  return v !== undefined && v !== null && String(v).trim() !== "";
}

function openPunten(o, nr) { return puntenVoor(o, nr).filter(p => p.verplicht && !puntKlaar(o, p)); }

/* ---------- welke fase wacht op welke ----------
   Binnen melden, kenteken en afspraak (3) wachten alleen op de verkoop (1). De werkplaats (4)
   start zodra de onderdelen geregeld zijn (2) en de auto binnen is, ook bij import zonder
   kenteken. Aflevering (5) start na WP-klaar; "Aflevering afgerond" kan pas als 3 groen is.
   5.1 (OTT) start na fase 3. */
function vereist(o, nr) {
  if (nr === 5 && o.zonderWerkplaats) return o.ott ? [1, "ott"] : [1];
  return { 1: [], 2: [1], 3: [1], 4: [2], ott: [3], 5: o.ott ? [4, "ott"] : [4] }[nr];
}

/* Werkplaats overslaan (feedback Mark 2026-12-08): fase 2 en 4 vallen weg. Handel: alleen fase 1. */
function faseVanToepassing(o, nr) {
  if (handel(o)) return nr === 1;
  if (nr === "ott") return !!o.ott;
  if (o.zonderWerkplaats && (nr === 2 || nr === 4)) return false;
  return true;
}

/* Kleur van één fase: grijs, oranje, rood of groen. */
function faseStatus(o, nr) {
  if (!faseVanToepassing(o, nr)) return "nvt";
  /* een concept blijft in fase 1 tot de verkoper op Opslaan klikt */
  if (o.concept) return nr === 1 ? "oranje" : "grijs";
  const vorigeGroen = vereist(o, nr).every(v => ["groen", "nvt"].includes(faseStatus(o, v)));
  if (!vorigeGroen) return "grijs";
  if (nr === 4 && !o.vink?.binnen) return "grijs";
  if (nr === 5 && o.zonderWerkplaats && !o.vink?.binnen) return "grijs";
  /* een fase die een manager heeft heropend, telt als lopend tot de eigenaar hem opnieuw afrondt */
  if (!o.heropend?.[nr] && openPunten(o, nr).length === 0) return "groen";
  return faseTeLaat(o, nr) ? "rood" : "oranje";
}

/* Waarom een fase nog op slot zit (grijs), in woorden voor op het scherm. */
function waaromOpSlot(o, nr) {
  const open = v => !["groen", "nvt"].includes(faseStatus(o, v));
  if (o.concept) return ["De order is nog een concept."];
  const r = [];
  if (nr === 2 || nr === 3) r.push("De verkoop heeft fase 1 nog niet afgerond.");
  if (nr === 4) {
    if (open(2)) r.push("De onderdelen zijn nog niet geregeld.");
    if (!o.vink?.binnen) r.push("De auto is nog niet binnen.");
  }
  if (nr === "ott") r.push("Fase 3 is nog niet rond: auto binnen, kenteken en afspraak met de klant.");
  if (nr === 5) {
    if (!o.vink?.binnen) r.push("De auto is nog niet binnen.");
    else if (o.zonderWerkplaats) { /* geen werkplaats om op te wachten */ }
    else if (open(4)) {
      /* benoem wat er in de werkplaats nog openstaat, anders snapt niemand waarom dit op slot zit */
      const open4 = openPunten(o, 4).map(p => p.label.toLowerCase());
      r.push(`De werkplaats is nog niet klaar. Daar staat nog open: ${open4.join(", ")}.`);
    }
    if (o.ott && open("ott")) r.push("De OTT-code is er nog niet.");
  }
  return r;
}

/* Wanneer staat een lopende fase op rood? De deadlines uit de tabel "Timers en meldingen". */
function faseTeLaat(o, nr) {
  if (levertijdVoorbij(o)) return true;
  if (nr === 2) {
    /* onderdeel komt pas na de WP-deadline binnen, of zonder afleverdatum na levertijd min 2 dagen */
    const grens = wpDeadline(o) || (o.levertijd && plusDagen(o.levertijd, -2));
    return !!grens && (o.accessoires || []).some(a => a.verwacht && a.verwacht > grens && !a.nalevering);
  }
  if (nr === 3) {
    const aangevraagd = o.vink?.kent_aangevraagd?.op;
    return !!aangevraagd && !o.auto?.kenteken && dagenTot(aangevraagd.slice(0, 10)) <= -(KENTEKEN_TAAK_NA + KENTEKEN_ROOD_NA);
  }
  if (nr === 4) return !!wpDeadline(o) && wpMoment(o) < nuMoment();
  if (nr === 5) return !!o.afleverdatum && dagenTot(o.afleverdatum) < 0;
  return false;
}

/* Kenteken aangevraagd: de dag erna krijgt de verkoper de taak het toe te voegen, 2 dagen
   later staat hij op rood (feedback Mark 2026-11-09). */
const KENTEKEN_TAAK_NA = 1, KENTEKEN_ROOD_NA = 2;

/* Uiterste registratiedatum van de gekozen premie: het kenteken moet uiterlijk dan op naam
   staan, anders betaalt BYD de premie niet uit. Alleen relevant zolang er geen kenteken is. */
const PREMIE_REG_WAARSCHUW = 10;   /* dagen vooraf een taak voor de verkoper */
function premieRegistratie(o) { return o.premie && o.premie.id !== "geen" && o.premie.reg ? o.premie.reg : null; }
function premieRegKnelt(o) {
  const reg = premieRegistratie(o);
  return !!reg && !o.auto?.kenteken && !o.vink?.afgeleverd && dagenTot(reg) <= PREMIE_REG_WAARSCHUW;
}
function kentekenTaakOpen(o) {
  if (o.type !== "nieuw") return !!o.vink?.binnen;
  const op = o.vink?.kent_aangevraagd?.op;
  return !!op && dagenTot(op.slice(0, 10)) <= -KENTEKEN_TAAK_NA;
}

/* Dezelfde regels als faseTeLaat, maar dan als zin voor op het scherm. */
function waaromTeLaat(o, nr) {
  if (levertijdVoorbij(o)) return "Verwachte leverdatum is 4 dagen of meer voorbij";
  if (nr === 2) return "Onderdeel komt na de WP-deadline binnen";
  if (nr === 3) return `Kenteken ${KENTEKEN_ROOD_NA} dagen na de taak nog niet toegevoegd`;
  if (nr === 4) return `Nog niet werkplaatsklaar, moest ${datumKortP(wpDeadline(o))}${o.aflevertijd ? " om " + o.aflevertijd.replace(":", ".") : ""} klaar zijn`;
  if (nr === 5) return "Afleverdatum is voorbij";
  return "";
}

/* In welke kolom staat de kaart: de vroegste fase die nog niet groen is. */
function huidigeFase(o) {
  const fases = BORD_FASES.filter(f => faseVanToepassing(o, f.nr));
  if (o.vink?.afgeleverd && faseStatus(o, fases[fases.length - 1].nr) === "groen") return "klaar";
  for (const f of fases) { const s = faseStatus(o, f.nr); if (s === "oranje" || s === "rood") return f.nr; }
  for (const f of fases) if (faseStatus(o, f.nr) !== "groen") return f.nr;
  return "klaar";
}

/* Kleur van de kaart: de ergste kleur van alle fases die nu lopen. */
function kaartStatus(o) {
  const lopend = FASES.map(f => faseStatus(o, f.nr));
  if (lopend.includes("rood")) return "rood";
  if (lopend.includes("oranje")) return "oranje";
  return "groen";
}

/* ---------- timers voor contact met de klant ----------
   Alleen bij een nieuwe auto die besteld moet worden (feedback Mark 2026-12-10): op de helft
   van de opgegeven levertijd belt de verkoper met de stand van zaken, en 3 weken voor de
   verwachte leverdatum nog een keer. Staat de auto op voorraad, hier of op een andere
   vestiging, dan komt er geen beltaak; bij een auto op voorraad gaat 2 dagen voor de aflevering
   de mail "uw auto staat klaar" (zie klaarmail). Is de auto binnen, dan vervalt de beltaak: de
   afspraak voor de aflevering is dan het contact. Wie de klant bijpraat, legt vast of de datum
   blijft of welke nieuwe datum is afgesproken; daarmee is dat belmoment klaar. */
function verwachteDatum(o) { return o.afleverdatum || o.levertijd; }

function contactTimer(o) {
  if (o.vink?.afgeleverd || o.vink?.binnen || o.concept) return null;
  if (o.type !== "nieuw" || o.voorraad !== "bestelling") return null;
  const eind = verwachteDatum(o);
  if (!eind || !o.aangemaakt) return null;
  const gedaan = new Set((o.contact || []).flatMap(c => c.momenten || []));
  const start = o.aangemaakt.slice(0, 10);
  const totaal = dagenTot(eind) - dagenTot(start);
  if (dagenTot(eind) <= 21 && !gedaan.has("drieweken"))
    return { soort: "drieweken", wie: "verkoper", tekst: "Klant bellen, 3 weken voor de verwachte levering" };
  if (-dagenTot(start) >= totaal / 2 && !gedaan.has("helft") && !gedaan.has("drieweken"))
    return { soort: "helft", wie: "verkoper", tekst: "Klant bellen met de stand van zaken, helft van de levertijd voorbij" };
  return null;
}

/* Een contactmoment vastleggen, vanuit de order of vanuit het taakvenster. keuze: "blijft",
   "nieuw" (met de nieuwe datum) of leeg. veld: welke datum er verschuift; standaard de
   afleverdatum als die er is, anders de verwachte leverdatum. Geeft terug wat er veranderde. */
function contactVastleggen(o, door, tekst, keuze, nieuw, veld) {
  const timer = contactTimer(o);
  veld = veld || (o.afleverdatum ? "afleverdatum" : "levertijd");
  const oud = o[veld];
  const op = nuMoment();
  (o.contact ??= []).push({ op, door, tekst, momenten: timer ? [timer.soort, ...(timer.soort === "drieweken" ? ["helft"] : [])] : [] });
  const viaAdministratie = veld === "afleverdatum" && keuze === "nieuw" && !!o.vink?.factuur;
  if (keuze === "nieuw") {
    o[veld] = nieuw;
    o.log.push({ op, door, wat: `${veld === "afleverdatum" ? "Afleverdatum" : "Verwachte leverdatum"} na klantcontact: ${datumKortP(oud)} wordt ${datumKortP(nieuw)}${viaAdministratie ? ". Wijziging naar de administratie" : ""}` });
  } else if (keuze === "blijft") {
    o.log.push({ op, door, wat: `Na klantcontact: ${datumKortP(oud)} blijft staan` });
  }
  return { veld, oud, viaAdministratie };
}

/* ---------- mail aan de klant: uw auto staat klaar (feedback Mark 2026-12-10) ----------
   Is de auto werkplaatsklaar en de afleverdatum gepland, dan krijgt de verkoper 2 dagen voor de
   aflevering de taak om de mail te versturen of over te slaan (bijvoorbeeld bij een bedrijf
   waar het er niet toe doet). Valt 2 dagen ervoor in het weekend, dan de vrijdag. De mail gaat
   vanaf bydgroningen@ met de naam van de verkoper eronder; antwoorden komen bij de verkoper.
   Verschuift de afleverdatum daarna, dan komt de taak terug voor de nieuwe datum. De tekst
   staat ook in de edge function aflever-mail (wip/m365/edge-mail/index.ts): wijzig ze samen. */
/* Alles geregeld voor de mail, los van de werkplaats. */
function klaarmailGepland(o) { return !handel(o) && !o.concept && !o.gewist && !!o.vink?.binnen && !!o.afleverdatum && !!o.aflevertijd && !o.vink?.afgeleverd; }
/* De klant krijgt pas bericht als de werkplaats de auto klaar heeft gemeld (feedback Mark
   2026-12-15). Zonder werkplaats is er niets om op te wachten; een heropende fase 4 telt niet als klaar. */
function klaarmailKan(o) { return klaarmailGepland(o) && ["groen", "nvt"].includes(faseStatus(o, 4)); }
function klaarmailGedaan(o) { return !!o.klaarmail && o.klaarmail.datum === o.afleverdatum; }
function klaarmailVanaf(o) { return wpDeadline(o); }
function klaarmailTaak(o) {
  return klaarmailKan(o) && !klaarmailGedaan(o) && dagenTot(klaarmailVanaf(o)) <= 0 && dagenTot(o.afleverdatum) >= 0;
}
/* De tekst is van Jasper (2026-12-10). Hij staat ook in wip/m365/edge-mail/klaarmail.ts: altijd samen wijzigen. */
const KLAARMAIL_ADRES = { Groningen: "BYD Groningen (Koldingweg 29)" };
const WEEKDAGEN_LANG = ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"];
const MAANDEN_LANG = ["januari", "februari", "maart", "april", "mei", "juni", "juli", "augustus", "september", "oktober", "november", "december"];
function klaarmailAanhef(o) {
  const k = o.klant || {};
  const naam = String(k.naam || "").trim();
  const aanhef = { "Dhr.": "heer", "Mevr.": "mevrouw", "Fam.": "familie" }[String(k.aanhef || "").trim()];
  if (naam && aanhef) return `Beste ${aanhef} ${naam},`;
  if (naam) return `Beste ${[String(k.voornaam || "").trim(), naam].filter(Boolean).join(" ")},`;
  return "Beste relatie,";
}
function klaarmailInhoud(o, vestiging = "Groningen") {
  const d = naarDatum(o.afleverdatum);
  const dag = WEEKDAGEN_LANG[d.getDay()];
  const datum = `${dag} ${d.getDate()} ${MAANDEN_LANG[d.getMonth()]}`;
  const van = (o.aflevertijd || "").replace(":", "."), tot = (AFLEVERBLOKKEN[o.aflevertijd] || "").replace(":", ".");
  const auto = autoNaam(o) || "nieuwe auto";
  return {
    onderwerp: `Uw ${auto} staat klaar`,
    aanhef: klaarmailAanhef(o),
    alineas: [
      `Goed nieuws: uw ${auto} staat klaar! Op ${datum} om ${van} uur bent u van harte welkom bij ${KLAARMAIL_ADRES[vestiging] || "BYD " + vestiging} voor de aflevering. Wij kijken er enorm naar uit om de auto aan u over te dragen.`,
      `We hebben tot ${tot} uur uitgebreid de tijd voor u gereserveerd. Om u alle aandacht te geven die u verdient, zodat we alles rustig kunnen uitleggen en al uw vragen kunnen beantwoorden, is het fijn als we om ${van} uur direct kunnen starten.`,
      "Zijn er na afloop toch nog vragen of wilt u op een later moment nog iets doornemen? Dan plannen we daar natuurlijk graag een nieuw moment voor in."
    ],
    slot: `Tot ${dag}!`,
    handtekening: ["Met vriendelijke groet,", "", o.verkoper || "", "BYD Zwolle-Groningen", "T: 050 549 5060", "www.adggroep.nl", "https://www.byd.com/nl"]
  };
}

/* Auto's die nog niet binnen zijn. Oranje in de laatste helft van de levertijd of vanaf
   3 weken voor de verwachte datum, rood bij 4 dagen of meer over die datum. */
function levertijdVoorbij(o) { return !o.vink?.afgeleverd && !!o.levertijd && !o.vink?.binnen && dagenTot(o.levertijd) <= -4; }

function onderwegKleur(o) {
  if (!o.levertijd) return "grijs";
  if (levertijdVoorbij(o)) return "rood";
  const start = (o.aangemaakt || "").slice(0, 10);
  const totaal = dagenTot(o.levertijd) - dagenTot(start);
  if (dagenTot(o.levertijd) <= 21 || -dagenTot(start) >= totaal / 2) return "oranje";
  return "grijs";
}

/* ---------- werkplaats ---------- */

/* De serviceadviseur ziet niet de afleverdatum, maar het moment waarop de auto klaar moet zijn:
   48 uur vóór de aflevering, op dezelfde tijd. Valt dat in het weekend, dan de vrijdag
   ervoor (aanname, nog navragen: is de werkplaats op zaterdag open?). */
function wpDeadline(o) {
  if (!o.afleverdatum) return null;
  const d = naarDatum(plusDagen(o.afleverdatum, -2));
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
  return naarIso(d);
}
function wpMoment(o) { return wpDeadline(o) && `${wpDeadline(o)}T${o.aflevertijd || "00:00"}`; }
function wpKlaarTekst(o) { return wpDeadline(o) ? `${datumKortP(wpDeadline(o))}${o.aflevertijd ? ", " + o.aflevertijd.replace(":", ".") : ""}` : ""; }

/* Binnen melden is vervallen (feedback vestiging 2026-11-04): besteld plus verwachte datum is
   genoeg. Een onderdeel telt als binnen zodra de verwachte datum is aangebroken; een oude
   handmatige binnenmelding telt ook nog. */
function onderdeelBinnen(a) { return !!a.binnen || (!!a.besteld && !!a.verwacht && dagenTot(a.verwacht) <= 0); }

/* Onderdelen-icoon: grijs zolang de werkplaats nog niet heeft gekeken, rood als er iets
   niet besteld is of te laat komt, oranje als er een verwachte datum ontbreekt, groen zodra
   alles besteld is met een verwachte datum: binnen melden hoeft niet (feedback Mark 2026-11-09).
   Een nalevering (aflevering gaat bewust door zonder dit onderdeel) telt niet als te laat. */
function onderdelenStatus(o) {
  const acc = o.accessoires || [];
  if (!o.vink?.w_gecontroleerd) return "grijs";
  const grens = wpDeadline(o);
  if (acc.some(a => !a.besteld || (grens && a.verwacht && a.verwacht > grens && !a.nalevering))) return "rood";
  if (acc.some(a => !a.verwacht)) return "oranje";
  return "groen";
}

/* Werkplaats-icoon: rood niet ingepland, oranje ingepland, groen helemaal WP-klaar (fase 4 rond). */
function werkplaatsStatus(o) {
  if (o.vink?.wp_klaar && faseStatus(o, 4) === "groen") return "groen";
  if (o.vink?.wp_ingepland) return "oranje";
  return "rood";
}

/* ---------- de balk van verkoop en afleverspecialist ----------
   Vijf delen. Elk deel wordt een taak voor de verkoper zodra het "open" staat, en groen als
   het "klaar" is. Volladen is alleen een taak als de werkplaats niet kon laden.
   Een deel gaat pas open als je het ook echt kunt doen (feedback Mark 2026-12-15): kenteken en
   factuur als fase 3 loopt (factuur pas als de auto binnen is gemeld), en volladen, poetsapp en showroom pas als de auto werkplaatsklaar is. */
function verkoopDelen(o) {
  const v = o.vink || {};
  const fase3 = faseStatus(o, 3) !== "grijs", fase5 = faseStatus(o, 5) !== "grijs";
  const wpRond = o.zonderWerkplaats ? !o.concept && !!v.binnen : faseStatus(o, 4) === "groen";
  const d = [
    { nr: 1, label: "Kenteken toevoegen", klaar: !!o.auto?.kenteken, open: fase3 && kentekenTaakOpen(o) },
    { nr: 2, label: "Afleverdatum bevestigen, factuur aanvragen", klaar: !!v.factuur, open: fase3 && !!v.binnen && !!o.auto?.kenteken },
    { nr: 3, label: "Auto volladen", klaar: volGeladen(o), open: wpRond && (!!o.zonderWerkplaats || o.geladen === "nee") },
    { nr: 4, label: "In de poetsapp zetten", klaar: !!v.poetsapp || !!o.poets?.datum, open: volGeladen(o) && fase5 },
    { nr: 5, label: "Gepoetst in de showroom", klaar: !!v.showroom, open: fase5 && (!!v.poetsapp || !!o.poets?.datum) }
  ];
  /* de import regelt deel 1 zelf via de importlijst */
  if (o.type === "import") d[0].label = "Kenteken via de importlijst";
  return d;
}

/* Waarop een deel dat nog niet open is wacht, voor op het bord. */
function deelWachtOp(o, deel) {
  const rond = nr => ["groen", "nvt"].includes(faseStatus(o, nr));
  if (!rond(1)) return "Wacht op fase 1 van de verkoop";
  if (deel.nr <= 2) return "Wacht op het kenteken";
  return rond(4) ? "Wacht op de OTT-code" : "Wacht op de werkplaats";
}

/* ---------- import ----------
   Zeven stappen, 0 tot en met 6. De stand staat bij de auto in de importlijst; een order met
   hetzelfde chassisnummer leest daar mee, zodat beide plekken altijd hetzelfde tonen. */
const IMPORT_STAPPEN = ["Auto binnen gemeld", "Wachten op papieren", "Papieren binnen", "Goedkeuring RDW",
  "BPM-aangifte op de post", "BPM-aangifte betaald", "Kenteken bekend"];

function importStand(imp) { return IMPORT_STAPPEN.filter((_, i) => imp?.stappen?.[i]).length; }

/* Houdt importlijst en orders gelijk op chassisnummer. Geeft true als er iets veranderde. */
function koppelImports(orders, imports) {
  let anders = false;
  for (const o of orders) {
    if (o.type !== "import" || !o.auto?.chassis || o.vink?.afgeleverd) continue;
    const imp = imports.find(i => i.chassis === o.auto.chassis);
    if (!imp) continue;
    imp.stappen ??= {};
    if (imp.stappen[0] && !o.vink.binnen) { o.vink.binnen = { ...imp.stappen[0] }; anders = true; }
    if (o.vink.binnen && !imp.stappen[0]) { imp.stappen[0] = { ...o.vink.binnen }; anders = true; }
    if (imp.kenteken && o.auto.kenteken !== imp.kenteken) { o.auto.kenteken = imp.kenteken; anders = true; }
    if (!imp.kenteken && o.auto.kenteken) { o.auto.kenteken = ""; anders = true; }
  }
  return anders;
}

/* "BYD ATTO 3" voor een BYD-model, anders de naam zoals hij is ingevuld ("Tesla Model 3"). */
function autoNaam(o) {
  const m = o.auto?.model || "";
  return MODELLEN.some(x => m.startsWith(x.split(" ")[0])) ? `BYD ${m}` : m;
}

function meldcode(o) { return (o.auto?.chassis || o.chassis || "").slice(-4).toUpperCase(); }

/* Vroegst mogelijke afleverdatum: auto binnen + werkdagen klaarmaken (standaard 6, de
   werkplaats kan dat tijdelijk aanpassen) + 2 werkdagen verkoop (feedback Mark 2026-11-09).
   Nog niet binnen gemeld, dan rekenen vanaf vandaag: je plant de datum bij binnenkomst.
   Eerder kan alleen na akkoord van de werkplaats (vervroeging). Zonder werkplaats is er geen
   wachttijd: elke datum vanaf vandaag kan. */
const VERKOOP_DAGEN = 2;
function vroegsteAflevering(o) {
  const vandaagIso = naarIso(vandaag());
  /* zonder werkplaats hoef je geen werkdagen ertussen te rekenen (feedback Mark 2026-12-10) */
  if (o.zonderWerkplaats) return vandaagIso;
  const binnen = o.vink?.binnen?.op?.slice(0, 10) || vandaagIso;
  const naWerkplaats = plusWerkdagen(binnen, (typeof wpDagen === "function" ? wpDagen() : 6) + VERKOOP_DAGEN);
  /* is de auto al lang binnen, dan heeft de verkoop nog altijd 2 werkdagen vanaf vandaag */
  const naVerkoop = plusWerkdagen(vandaagIso, VERKOOP_DAGEN);
  return naWerkplaats > naVerkoop ? naWerkplaats : naVerkoop;
}
/* Is deze datum te vroeg? Een door de werkplaats goedgekeurde vervroeging mag wel. */
function datumTeVroeg(o, datum) {
  if (!datum) return false;
  if (o.vervroeging?.status === "akkoord" && o.vervroeging.datum === datum) return false;
  return datum < vroegsteAflevering(o);
}
function vervroegingOpen(o) { return o.vervroeging?.status === "open"; }
function vervroegingAfgewezen(o) { return o.vervroeging?.status === "afgewezen" && !o.afleverdatum; }
/* Loopt er een aanvraag voor eerder afleveren, dan houdt de lege afleverdatum fase 1 niet tegen:
   de verkoper slaat de order op en de datum komt erin zodra de werkplaats akkoord geeft. Zonder
   deze regel bleef de order een concept en zag de werkplaats de aanvraag nooit (feedback Mark
   2026-12-15). Wijst de werkplaats af bij een order die al is opgeslagen, dan blijft fase 1 dicht
   en krijgt de verkoper de taak om een datum te kiezen; anders zou de afwijzing fase 2 op slot
   zetten. Een concept dat wordt afgewezen heeft eerst een datum nodig. */
function datumVolgt(o) { return vervroegingOpen(o) || (vervroegingAfgewezen(o) && !o.concept); }

/* Het afleverformulier zoals VA hem krijgt, in de opzet van Mark (2026-12-08): rij 2 en de
   lege tussenrijen zijn weg, en er staat alleen in wat voor deze order geldt. Nieuw: met
   kenteken en BYD-premie; gebruikt, import en handel zonder premie. Inruil alleen bij een
   inruil. Dezelfde regels staan in de edge function aflever-mail (wip/m365/edge-mail/index.ts);
   wijzig ze altijd samen. Een rij met waarde null is een kopregel. */
function premieVoorFormulier(o, euro) {
  const delen = [];
  const p = o.premie;
  if (p && p.id !== "geen" && typeof p.bedrag === "number") delen.push({ bedrag: p.bedrag, soort: p.soort || "premie", code: p.code });
  if (o.heeftDeal && o.deal && typeof o.deal.bedrag === "number") delen.push({ bedrag: o.deal.bedrag, soort: "speciale deal", code: o.deal.code });
  if (!delen.length) return { code: "", bedrag: "" };
  const totaal = Math.round(delen.reduce((t, d) => t + d.bedrag, 0) * 100) / 100;
  return {
    code: delen.map(d => d.code).filter(Boolean).map(String).join(" + "),
    bedrag: `${euro(totaal)} (${delen.map(d => delen.length > 1 ? `${euro(d.bedrag)} ${eersteKleinP(d.soort)}` : eersteKleinP(d.soort)).join(" + ")})`
  };
}
function eersteKleinP(t) { t = String(t || ""); return !t ? "" : /^[A-Z]{2}/.test(t) ? t : t[0].toLowerCase() + t.slice(1); }

/* verkoperMail: in het voorbeeld in de browser alleen een omschrijving; de edge function vult het echte adres in */
function factuurMail(o, verkoperMail) {
  const naar = factuurNaar(o);
  if (naar === "verkoper") return verkoperMail || "";
  if (naar === "ander") return o.klant?.factuur_email || "";
  return o.klant?.email || "";
}
function afleverRijen(o, verkoperMail = `e-mailadres van ${o.verkoper}`) {
  const euro = n => typeof n === "number" && isFinite(n) ? "€ " + n.toLocaleString("nl-NL", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }) : "";
  const nl = iso => iso ? iso.split("-").reverse().join("-") : "";
  const nieuw = o.type === "nieuw";
  const r = [], rij = (a, b) => r.push([a, b ?? ""]), kop = a => r.push([a, null]);
  kop("Afleverformulier");
  rij("Bedrijfsnaam-klantnaam", klantNaam(o));
  rij("Ordernummer CarIt", o.ordernummer || "");
  rij("Afleverdatum", handel(o) ? "ZSM" : nl(o.afleverdatum));
  rij("Actuele km-stand", typeof o.auto?.km === "number" ? `${o.auto.km.toLocaleString("nl-NL")} km` : "");
  if (nieuw || o.auto?.kenteken) rij("Kenteken", o.auto?.kenteken || "");
  if (nieuw) {
    const pr = premieVoorFormulier(o, euro);
    if (o.heeftDeal) rij("Speciale deal toegezegd door", o.deal?.toegezegd || "");
    if (pr.code) rij("BYD premiecode", pr.code);
    if (pr.bedrag) rij("BYD te ontvangen premiebedrag incl. btw, excl. dealerbijdrage", pr.bedrag);
  }
  if (o.heeftInruil) {
    kop("Bij inruil");
    if (o.inruil?.kenteken) rij("Kenteken inruilauto", o.inruil.kenteken);
    rij("Boekwaarde inruilauto incl. btw", euro(o.inruil?.boekwaarde));
  }
  kop("Algemeen");
  if (typeof o.km_per_jaar === "number") rij("Aantal km per jaar", `${o.km_per_jaar.toLocaleString("nl-NL")} km`);
  rij("Toe te betalen bedrag incl. btw", euro(o.te_betalen));
  rij("E-mailadres tbv factuur", factuurMail(o, verkoperMail));
  rij("Verkoper", o.verkoper || "");
  return r;
}

/* Klantgegevens gaan 30 dagen na aflevering weg. */
function wisDatum(o) { const op = o.vink?.afgeleverd?.op; return op ? plusDagen(op.slice(0, 10), 30) : null; }
function npsDatum(o) { const op = o.vink?.afgeleverd?.op; return op ? plusDagen(op.slice(0, 10), 28) : null; }

/* Poetsplanning: afleveringen van vandaag tot en met overmorgen die nog niet gepoetst zijn. */
function gepoetst(o) { return !!o.vink?.showroom || !!o.poets?.gedaan; }
function teZienInPoetsplanning(o) { return !o.concept && !o.vink?.afgeleverd && !!o.afleverdatum && dagenTot(o.afleverdatum) >= 0 && dagenTot(o.afleverdatum) <= 2; }

function klantNaam(o) {
  if (o.gewist) return "Klantgegevens gewist";
  const k = o.klant || {};
  /* particulier: aanhef, voorletters of voornaam, achternaam. Zakelijk: de bedrijfsnaam zonder
     aanhef, en de contactpersoon tussen haakjes als die er is (feedback Mark 2026-11-25 en
     2026-12-08). Dezelfde regel staat in de edge function aflever-mail. */
  const naam = [k.voornaam, k.naam].map(x => String(x || "").trim()).filter(Boolean).join(" ");
  const persoon = naam ? [String(k.aanhef || "").trim(), naam].filter(Boolean).join(" ") : "";
  const bedrijf = String(k.bedrijf || "").trim();
  if (klantSoort(o) === "zakelijk" && bedrijf) return persoon ? `${bedrijf} (${persoon})` : bedrijf;
  return persoon || bedrijf || "Nieuwe klant";
}

/* De klantvelden van fase 1: eerst particulier of zakelijk, dan de velden die daarbij horen. */
function klantPunten(o, add) {
  add("Klant", { key: "k_soort", label: "Particulier of zakelijk", soort: "klantsoort", verplicht: false });
  const aanhef = { "Dhr.": "Dhr.", "Mevr.": "Mevr.", "Fam.": "Fam." };
  if (klantSoort(o) === "zakelijk") {
    add("Klant", { key: "k_bedrijf", label: "Bedrijfsnaam", soort: "tekst", pad: "klant.bedrijf" });
    add("Klant", { key: "k_aanhef", label: "Aanhef contactpersoon of berijder", soort: "keuze", pad: "klant.aanhef", opties: aanhef, verplicht: false });
    add("Klant", { key: "k_voornaam", label: "Voorletters of voornaam contactpersoon", soort: "tekst", pad: "klant.voornaam", verplicht: false });
    add("Klant", { key: "k_naam", label: "Achternaam contactpersoon of berijder", soort: "tekst", pad: "klant.naam", verplicht: false, hint: "Niet verplicht: soms verkoop je aan een bedrijf zonder berijder" });
  } else {
    add("Klant", { key: "k_aanhef", label: "Aanhef", soort: "keuze", pad: "klant.aanhef", opties: aanhef });
    add("Klant", { key: "k_voornaam", label: "Voorletters of voornaam", soort: "tekst", pad: "klant.voornaam", verplicht: false });
    add("Klant", { key: "k_naam", label: "Achternaam", soort: "tekst", pad: "klant.naam" });
  }
}

/* Handel: alleen wat VA nodig heeft voor de factuur, en dan het afleverformulier met afleverdatum
   ZSM. Geen contract, geen afleverdatum, geen werkplaats (feedback Mark 2026-12-08). */
function puntenHandel(o) {
  const p = [];
  const add = (groep, punt) => p.push({ groep, verplicht: true, ...punt });
  add("Order", { key: "verkoper", label: "Verkoper", soort: "keuze", pad: "verkoper", opties: Object.fromEntries(verkoopNamen(o).map(n => [n, n])) });
  add("Order", { key: "type", label: "Soort", soort: "keuze", pad: "type", opties: TYPES });
  add("Order", { key: "ordernummer", label: "Ordernummer CarIt", soort: "tekst", pad: "ordernummer", hint: "Neem over uit CarIt" });
  klantPunten(o, add);
  add("Klant", { key: "k_email", label: "E-mail", soort: "tekst", pad: "klant.email", verplicht: false, hint: "Voor de factuur, tenzij je hieronder een ander adres kiest" });
  add("Auto", { key: "model", label: "Merk en model", soort: "tekst", pad: "auto.model" });
  add("Auto", { key: "kenteken", label: "Kenteken", soort: "tekst", pad: "auto.kenteken", kenteken: true, verplicht: false });
  add("Auto", { key: "chassis", label: "Chassisnummer", soort: "tekst", pad: "auto.chassis", verplicht: false });
  add("Auto", { key: "km", label: "Actuele kilometerstand", soort: "getal", pad: "auto.km", eenheid: "km" });
  add("Inruil", { key: "inruil", label: "Inruil", soort: "janee", pad: "heeftInruil" });
  if (o.heeftInruil) {
    add("Inruil", { key: "i_kenteken", label: "Kenteken inruil", soort: "tekst", pad: "inruil.kenteken", kenteken: true });
    add("Inruil", { key: "i_boekwaarde", label: "Boekwaarde", soort: "getal", pad: "inruil.boekwaarde", eenheid: "€" });
  }
  add("Factuur", { key: "te_betalen", label: "Totaal toe te betalen bedrag incl. btw", soort: "getal", pad: "te_betalen", eenheid: "€" });
  add("Factuur", { key: "factuur_naar", label: "E-mailadres voor de factuur", soort: "keuze", pad: "factuur_naar", opties: { klant: FACTUUR_NAAR.klant, ander: FACTUUR_NAAR.ander }, verplicht: false, hint: "Leeg laten is het e-mailadres van de klant" });
  if (o.factuur_naar === "ander") add("Factuur", { key: "factuur_email", label: "Ander e-mailadres voor de factuur", soort: "tekst", pad: "klant.factuur_email" });
  add("Factuur", { key: "factuur", label: "Afleverformulier naar VA", soort: "actie", knop: "Afleverformulier versturen",
    hint: "Afleverdatum ZSM: VA factureert zo snel mogelijk. Daarna is de order klaar" });
  return p;
}

/* ---------- wie verkoopt er (feedback Mark 2026-11-25) ----------
   Een order kan op naam staan van een verkoper, de afleverspecialist of de manager: Mark en
   Nils verkopen ook. In de filters staan de verkopers en de afleverspecialist altijd, en
   verder iedereen die een order op zijn naam heeft. */
const VERKOOP_ROLLEN = ["verkoper", "afleverspecialist", "manager"];
function personenLijst() { return typeof PERSONEN !== "undefined" ? PERSONEN : []; }
function opNaam(a, b) { return a.localeCompare(b, "nl"); }
function verkoopNamen(o) {
  const namen = new Set(personenLijst().filter(p => VERKOOP_ROLLEN.includes(p.rol)).map(p => p.naam));
  if (o && o.verkoper) namen.add(o.verkoper);
  return [...namen].sort(opNaam);
}
function verkopersMetOrders(orders) {
  const namen = new Set(personenLijst().filter(p => p.rol === "verkoper" || p.rol === "afleverspecialist").map(p => p.naam));
  for (const o of orders) if (o.verkoper) namen.add(o.verkoper);
  return [...namen].sort(opNaam);
}

/* ---------- zakelijke order: bedrag inclusief btw (feedback Mark 2026-11-25) ----------
   Een zakelijke offerte rekent exclusief btw. Tot 2026-11-25 kwam dat bedrag ook zo, en
   afgerond op hele euro's, in de order terecht. De administratie heeft het bedrag inclusief
   btw nodig. Orders van daarvoor vragen daarom een controle voordat de factuur wordt
   aangevraagd; nieuwe orders krijgen het bedrag inclusief btw uit de offertemodule. */
function zakelijk(o) { return !!o.zakelijk || klantSoort(o) === "zakelijk"; }
function btwControleNodig(o) {
  return (o.bron === "offertemodule" || !!o.btw_onzeker) && !o.te_betalen_incl && zakelijk(o) && typeof o.te_betalen === "number";
}

/* ---------- vragen van de werkplaats aan de verkoper (feedback Mark, punt 1) ----------
   Een opmerking van de serviceadviseur is een vraag aan de verkoper. Hij staat open tot de
   serviceadviseur hem op opgelost zet; wie "aan zet" is, wisselt met elke reactie. De
   werkplaats kan pas verder zolang de vraag op de verkoper wacht. */
function vraagAanZet(m) {
  if (!m.open || m.auteurRol !== "serviceadviseur") return null;
  const laatste = (m.reacties || [])[(m.reacties || []).length - 1];
  return laatste && laatste.rol !== "serviceadviseur" ? "serviceadviseur" : "verkoper";
}
function wachtOpVerkoper(o) { return (o.opmerkingen || []).filter(m => vraagAanZet(m) === "verkoper"); }
function wachtOpServiceadviseur(o) { return (o.opmerkingen || []).filter(m => vraagAanZet(m) === "serviceadviseur"); }

/* ---------- witte kentekenplaat bij een trekhaak (punt 3) ----------
   Kan pas besteld worden als het kenteken bekend is; vanaf dat moment is het een taak
   voor de serviceadviseur, tot hij hem op uitgevoerd zet. */
function heeftTrekhaak(o) { return (o.accessoires || []).some(a => /trekhaak/i.test(a.naam || "")); }
function wittePlaatNodig(o) { return heeftTrekhaak(o) && !!o.auto?.kenteken && !o.vink?.witteplaat && !o.vink?.afgeleverd; }

/* ---------- toevoegingen aan een bestaande order (punt 4) ----------
   De verkoper geeft door dat er iets bij komt; de serviceadviseur beoordeelt of het vóór de
   afleverdatum past. Past het niet, dan vult hij de gereeddatum in en is de vroegst
   mogelijke aflevering 48 uur later. */
function vroegsteNaGereed(gereed) { return plusDagen(gereed, 2); }
function openToevoegingen(o) { return (o.toevoegingen || []).filter(t => t.status === "nieuw"); }
/* Past een toevoeging niet, dan kiest de verkoper: doorgaan zonder het onderdeel (nalevering)
   of de aflevering verplaatsen. Pas na die keuze, of na een nieuwe datum, is het probleem weg. */
function toevoegingProbleem(o) {
  return (o.toevoegingen || []).find(t => t.status === "past-niet" && t.keuze !== "zonder" && !o.vink?.afgeleverd &&
    o.afleverdatum && o.afleverdatum < vroegsteNaGereed(t.gereed));
}

/* ---------- fase 1 op slot na het bestellen (feedback vestiging 2026-11-04) ----------
   Zodra er een onderdeel besteld is, kan de verkoper fase 1 niet meer wijzigen; de
   manager kan dat wel. */
function fase1Vergrendeld(o) { return (o.accessoires || []).some(a => a.besteld); }

/* ---------- kentekenmail van Kirpestein (feedback Mark 2026-12-08) ----------
   Een paar dagen na de aanvraag mailt kentekens@kirpestein.nl kenteken, chassisnummer,
   tenaamstellingscodes, type en dealer. Uit de tekst van die mail halen we per chassisnummer
   het kenteken dat er het dichtst bij staat. Werkt ook als er meer auto's in één mail staan. */
function kentekenMailLezen(tekst) {
  const t = String(tekst || "").toUpperCase();
  const vins = [...t.matchAll(/\b[A-HJ-NPR-Z0-9]{17}\b/g)].filter(m => /[A-Z]/.test(m[0]) && /\d/.test(m[0]));
  const kentekens = [...t.matchAll(/\b[A-Z0-9]{1,3}-[A-Z0-9]{1,3}-[A-Z0-9]{1,3}\b/g)]
    .filter(m => m[0].replace(/-/g, "").length === 6 && /[A-Z]/.test(m[0]) && /\d/.test(m[0]))
    .map(m => ({ k: m[0], i: m.index }));
  /* zonder streepjes alleen direct achter het woord kenteken */
  for (const m of t.matchAll(/KENTEKEN\s*:?\s*([A-Z0-9]{6})\b/g)) kentekens.push({ k: kentekenOpmaak(m[1]), i: m.index });
  const gezien = new Set();
  return vins.filter(v => !gezien.has(v[0]) && gezien.add(v[0])).map(v => {
    const dichtst = kentekens.slice().sort((a, b) => Math.abs(a.i - v.index) - Math.abs(b.i - v.index))[0];
    return { chassis: v[0], kenteken: dichtst ? kentekenOpmaak(dichtst.k) : "" };
  });
}
