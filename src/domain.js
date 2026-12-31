// Business rules of the tracker. Pure functions only: no DOM, no database.
// Loaded in the page as window.SuiviDomain and in Node tests via require().
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SuiviDomain = factory();
})(typeof self !== "undefined" ? self : this, function () {
  const SERVICES = [
    // Windshields only go to the providers ticked "Pare-brise" in Réglages (ALLO pare-brise 78 by default).
    // Since 2026-12-11 the same service also covers custodes and side windows (see GLASS_KINDS); the id stays "pare-brise".
    { id: "pare-brise", label: "Vitrage", title: "remplacement vitrage", onRequest: "pareBrise" },
    // Washes only go to the providers ticked "Lavage" in Réglages (every washer by default, never a tailgate-only provider).
    { id: "lavage", label: "Lavage", title: "lavage véhicule", onRequest: "lavage" },
    // Any other job on a vehicle (check, bulb, oil, AdBlue…), only for the providers who do them.
    { id: "intervention", label: "Intervention", title: "intervention véhicule", onRequest: "interventions" },
    // Tailgate inspection (every 180 days), only for the providers who do them (Dhollianda).
    { id: "hayon", label: "Contrôle hayon", title: "contrôle hayon", onRequest: "hayon" },
  ];
  // Small jobs the team asks washers for (Fabian, 2026-11-10); the text can be completed by hand.
  const TASK_SUGGESTIONS = ["Monter la roue de secours", "Vérifier les pneus", "AdBlue + éteindre le voyant", "Déplacer le véhicule",
    "Vérifier les ampoules", "Niveau d'huile", "Vérification du véhicule"];
  const isIntervention = (d) => d.service === "intervention";
  // Services offered by a provider: each one ticked in Réglages.
  // Before the "Pare-brise" box existed only ALLO did windshields: a provider never ticked/unticked keeps that rule.
  // Before the "Lavage" box existed every provider washed: one never ticked/unticked still does, unless it does
  // tailgate controls (DHOLLIANDA), because a tailgate provider is never asked to wash (Fabian, 2026-11-19).
  const offers = (providerDoc, flag, name) => {
    const value = providerDoc?.[flag];
    if (value === undefined && flag === "pareBrise") return providerId(name || providerDoc?.nom) === providerId(DEFAULT_PROVIDERS[0]);
    if (value === undefined && flag === "lavage") return !providerDoc?.hayon;
    return !!value;
  };
  // « Sans confirmation » (Réglages, Fabian 2026-11-26): the provider never confirms anything in the app (DHOLLIANDA).
  // A sent request is « OK confirmé » at once, counts as done once its slot is over, and a City-Drop cancellation mail
  // cancels it even after that. Never set: on for the tailgate provider, off for the others.
  const confirmsAlone = (providerDoc) => (providerDoc?.sansConfirmation === undefined ? !!providerDoc?.hayon : !!providerDoc.sansConfirmation);
  const servicesFor = (providerDoc, name) => SERVICES.filter((s) => !s.onRequest || offers(providerDoc, s.onRequest, name)).map((s) => s.id);
  const STATUSES = [
    { id: "a_envoyer", label: "À envoyer" },
    { id: "envoyee", label: "Envoyée" },
    { id: "confirmee", label: "Confirmée" },
    { id: "realisee", label: "Réalisée" },
    { id: "annulee", label: "Annulée" },
  ];
  const CLOSED_STATUSES = ["realisee", "annulee"];
  const NO_SITE = "Site non précisé";
  const DEFAULT_PROVIDERS = ["ALLO pare-brise 78"];
  const DEFAULT_SITES = ["Saint-Cloud", "La Défense", "Aulnay", "Coignières", "Paris-Centre"].map((nom) => ({ nom, adresse: "" }));
  // CityDrop fleet as listed by the team on 2026-11-01; editable in Réglages.
  const DEFAULT_FLEET = [
    ["Renault Master 2023", 20], ["Renault Master 2025", 20],
    ["Opel Movano 2023", 12], ["Opel Movano 2023", 17], ["Opel Movano 2024", 20], ["Opel Movano 2025", 12], ["Opel Movano 2026", 20],
    ["Opel Vivaro 2023", 5], ["Opel Vivaro 2025", 5], ["Opel Combo", 3],
    ["Citroën Jumper", 17], ["Toyota ProAce", 17], ["Maxus", 12], ["Maxus", 20], ["Iveco Daily", 20], ["MAN TGE", 20],
  ].map(([modele, cubage]) => ({ modele, cubage }));
  const SITE_RENAMES = { "Paris-Saint-Cloud": "Saint-Cloud", "Paris-Aulnay": "Aulnay", "Paris-Coignières": "Coignières" };

  // ---------- dates (ISO "YYYY-MM-DD" strings, local time) ----------
  const pad2 = (n) => String(n).padStart(2, "0");
  const toIsoDate = (date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  const parseIsoDate = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d || 1); };
  const addDays = (iso, days) => { const d = parseIsoDate(iso); d.setDate(d.getDate() + days); return toIsoDate(d); };
  const mondayOf = (iso) => addDays(iso, -((parseIsoDate(iso).getDay() + 6) % 7));
  const formatDate = (iso, options) => (iso ? parseIsoDate(iso).toLocaleDateString("fr-FR", options) : "");
  const longDate = (iso) => formatDate(iso, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const dayLabel = (iso) => formatDate(iso, { weekday: "long", day: "numeric", month: "long" });
  const shortDate = (iso) => formatDate(iso, { weekday: "short", day: "numeric", month: "short" });
  const numericDate = (iso) => formatDate(iso);
  const monthLabel = (yearMonth) => formatDate(yearMonth + "-01", { month: "long", year: "numeric" });

  const hourLabel = (time) => (time ? time.replace(":", "h") : "");
  function timeSlotLabel({ debut, fin }) {
    if (debut && fin) return `de ${hourLabel(debut)} à ${hourLabel(fin)}`;
    if (debut) return `à partir de ${hourLabel(debut)}`;
    if (fin) return `avant ${hourLabel(fin)}`;
    return "toute la journée";
  }
  function defaultEndTime(start) {
    const [h, m] = start.split(":").map(Number);
    return `${pad2(Math.min(h + 3, 23))}:${pad2(m)}`;
  }

  // ---------- availability window (date .. dateFin) ----------
  const lastDay = (d) => d.dateFin || d.date;
  // Opening hours of the sites: a new request is available all day unless the team narrows it.
  const DEFAULT_SLOT = { debut: "08:30", fin: "19:30" };
  const isMultiDay = (d) => !!d.date && lastDay(d) !== d.date;
  const isAvailableOn = (d, iso) => !!d.date && d.date <= iso && iso <= lastDay(d);
  function availabilityLabel(d) {
    if (!d.date) return "…";
    return isMultiDay(d) ? `du ${dayLabel(d.date)} au ${dayLabel(lastDay(d))}` : `le ${longDate(d.date)}`;
  }

  // ---------- plates ----------
  const plateKey = (plate) => String(plate || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  function normalizePlate(plate) {
    const key = plateKey(plate);
    const siv = key.match(/^([A-Z]{2})(\d{3})([A-Z]{2})$/);
    return siv ? `${siv[1]}-${siv[2]}-${siv[3]}` : String(plate || "").toUpperCase().trim();
  }
  // SIV plates (AB-123-CD) and old FNI plates (123 ABC 45) found in free text.
  const PLATE_IN_TEXT_I = /\b[A-Z]{2}[\s-]?\d{3}[\s-]?[A-Z]{2}\b|\b\d{1,4}[\s-]?[A-Z]{2,3}[\s-]?\d{2}\b/gi;
  const PLATE_IN_TEXT = /\b[A-Z]{2}[\s-]?\d{3}[\s-]?[A-Z]{2}\b|\b\d{1,4}[\s-]?[A-Z]{2,3}[\s-]?\d{2}\b/g;
  const platesInText = (text) => (String(text || "").toUpperCase().match(PLATE_IN_TEXT) || []).map(plateKey);
  // A provider reply read bit by bit (line, comma, semicolon, full stop): a plate next to « pas », « reste », « demain »…
  // is not done, every other plate cited is. « pas de souci » / « pas de problème » stay positive.
  const REPLY_NOT_DONE = /(?:^|[^\p{L}])(pas|non|rien|reste|restent|à faire|a faire|absente?s?|impossible|annul\p{L}*|report\p{L}*|demain|plus tard)(?=$|[^\p{L}])/iu;
  const REPLY_FINE = /pas\s+(de|d')\s*(souci|soucis|problème|probleme|problèmes|problemes)/giu;
  function replyPlates(text) {
    const done = [], notDone = [];
    String(text || "").split(/[\n,;.!]+|\s+et\s+/i).forEach((part) => {
      const plates = platesInText(part);
      if (!plates.length) return;
      const target = REPLY_NOT_DONE.test(part.replace(PLATE_IN_TEXT_I, " ").replace(REPLY_FINE, " ")) ? notDone : done;
      plates.forEach((k) => { if (!done.includes(k) && !notDone.includes(k)) target.push(k); });
    });
    return { done, notDone };
  }

  // ---------- fleet & sites ----------
  const fleetLabel = ({ modele, cubage }) => [modele, cubage ? `${cubage} m³` : ""].filter(Boolean).join(" – ");
  // A fleet entry is "Opel Movano 2023": the brand + model is picked first, then the cubage.
  // The year is shown only where the cubage alone is ambiguous (e.g. Vivaro 5 m³ 2023 / 2025).
  const YEAR_SUFFIX = /\s+((?:19|20)\d{2})$/;
  const baseModel = (modele) => String(modele || "").replace(YEAR_SUFFIX, "").trim();
  const modelYear = (modele) => (String(modele || "").match(YEAR_SUFFIX) || [])[1] || "";
  const fleetBases = (fleet) => [...new Set(fleet.map((f) => baseModel(f.modele)).filter(Boolean))];
  function fleetVariants(fleet, base) {
    const entries = fleet.map((f, index) => ({ ...f, index })).filter((f) => baseModel(f.modele) === base);
    const sameCubage = (f) => entries.filter((g) => +g.cubage === +f.cubage).length > 1;
    return entries
      .sort((a, b) => (+a.cubage || 0) - (+b.cubage || 0) || modelYear(a.modele).localeCompare(modelYear(b.modele)))
      .map((f) => ({
        index: f.index,
        label: [f.cubage ? `${f.cubage} m³` : "cubage non précisé", sameCubage(f) && modelYear(f.modele)].filter(Boolean).join(" · "),
      }));
  }
  // Windshield photos belong to a fleet model (same windshield for every van of that model).
  const modelKey = (v) => (v && v.modele ? plateKey(`${v.modele} ${v.cubage ?? ""}`) : "");
  function uniqueModels(list) {
    const seen = new Set();
    return list.filter((v) => { const k = modelKey(v); if (!k || seen.has(k)) return false; seen.add(k); return true; });
  }
  const fleetIndex = (fleet, v) => fleet.findIndex((f) => f.modele === v.modele && +f.cubage === +v.cubage);
  function normalizeSites(raw) {
    const list = (Array.isArray(raw) ? raw : []).map((s) => (typeof s === "string" ? { nom: s, adresse: "" } : { nom: s.nom || "", adresse: s.adresse || "" }));
    return list.filter((s) => s.nom).map((s) => ({ ...s, nom: SITE_RENAMES[s.nom] || s.nom }));
  }
  const siteAddress = (sites, name) => sites.find((s) => s.nom === name)?.adresse || "";

  // ---------- labels ----------
  const serviceOf = (id) => SERVICES.find((s) => s.id === id) || SERVICES[0];
  // A wash is complete (outside and inside) unless the request says inside only; each has its own price.
  // « Lavage extérieur » is never asked in the form: it only prices a complete wash done halfway (outside only).
  const WASH_KINDS = [{ id: "complet", label: "Lavage complet" }, { id: "interieur", label: "Lavage intérieur" }, { id: "exterieur", label: "Lavage extérieur", notAsked: true }];
  const ASKED_WASH_KINDS = WASH_KINDS.filter((k) => !k.notAsked);
  // A mail request has no `formule`, only its task lines (« Lavage intérieur », 2026-12-31): inside only when every wash line
  // says inside and none says outside or complete; anything else stays a complete wash. A formule saved by the team always wins.
  function washInText(text) {
    const lines = String(text || "").split("+").map(plainText).filter((l) => /lavage|nettoyage/.test(l));
    if (!lines.length || lines.some((l) => /exter|complet/.test(l))) return "";
    return lines.every((l) => /interi/.test(l)) ? "interieur" : "";
  }
  const washKindOf = (d) => WASH_KINDS.find((k) => k.id === (d.formule || (d.source === "mail" ? washInText(d.tache) : ""))) || WASH_KINDS[0];
  const isWash = (d) => d.service === "lavage";
  // Glass work (Fabian, 2026-12-11: Allo also changes custodes and side windows). Stored as `vitre` (+ `cote` for a custode
  // or a window). No `vitre` = windshield, as before. A request read from a mail has only its task text: the glass and
  // side are read from it (« Remplacement custode avant droite », « vitre AVG »…). Each glass has its own price line.
  const GLASS_KINDS = [{ id: "pare-brise", label: "Pare-brise" }, { id: "custode", label: "Custode", sided: true }, { id: "vitre", label: "Vitre latérale", sided: true }];
  const GLASS_SIDES = [{ id: "avant-gauche", label: "Avant gauche" }, { id: "avant-droite", label: "Avant droite" },
    { id: "arriere-gauche", label: "Arrière gauche" }, { id: "arriere-droite", label: "Arrière droite" }];
  const isGlass = (d) => (d.service || "pare-brise") === "pare-brise";
  const plainText = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  // Typed by hand (comment of « Nouvelle demande », 2026-12-22) or read in a mail: typos and shorthands are expected
  // (« costode », « AVD », « av.d », « avt droit », « arr g », « côté passager » = droite, « conducteur » = gauche). Words are compared with up to one
  // slip (two for a long word), so « custde » or « droiet » still count; short words must be exact.
  function typoDistance(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    return d[a.length][b.length];
  }
  const looksLike = (word, targets) => targets.some((t) => word === t || (word.length >= 4 && t.length >= 5 && typoDistance(word, t) <= (t.length >= 7 ? 2 : 1)));
  const wordsOf = (t) => t.split(/[^a-z0-9]+/).filter(Boolean);
  function glassInText(text) {
    const t = plainText(text).replace(/l[e]ve.?vitres?/g, "");
    const words = wordsOf(t);
    if (words.some((w) => w.startsWith("custod") || looksLike(w, ["custode", "custodes"]))) return "custode";
    const joined = t.replace(/[^a-z]+/g, "");
    if (/pa(r|rr)e?br[iy][sz]/.test(joined) || words.some((w) => looksLike(w, ["parebrise", "parbrise"]))) return "pare-brise";
    if (/vitrage/.test(t) || words.some((w) => /^vit+res?$/.test(w) || /^desc/.test(w) || looksLike(w, ["vitre", "vitres", "glace", "glaces", "fenetre", "laterale", "lateral", "descendante"]))) return "vitre";
    return "";
  }
  const FRONT_WORDS = ["avant", "avt", "av"];
  const REAR_WORDS = ["arriere", "arrier", "ar", "arr", "arri"];
  const RIGHT_WORDS = ["droite", "droit", "dte", "drt", "dr"];
  const LEFT_WORDS = ["gauche", "gche", "gch", "gau"];
  // Returns { front: true|false|null, right: true|false|null }: what the text says of the position, even half of it.
  function sidePartsInText(text) {
    const t = plainText(text);
    const short = t.match(/(?:^|[^a-z])(avt?|arr?)\s*[.\/-]?\s*(d|g|dr|dt|dte|gch|ga)(?![a-z])/);
    if (short) return { front: short[1].startsWith("av"), right: short[2].startsWith("d") };
    let front = null, right = null;
    for (const w of wordsOf(t)) {
      if (front == null && (FRONT_WORDS.includes(w) || (w !== "avait" && looksLike(w, ["avant"])))) front = true;
      else if (front == null && (REAR_WORDS.includes(w) || looksLike(w, ["arriere"]))) front = false;
      if (right == null && (RIGHT_WORDS.includes(w) || looksLike(w, ["droite"]) || /^pas+ag+e?r/.test(w))) right = true;
      else if (right == null && (LEFT_WORDS.includes(w) || looksLike(w, ["gauche"]) || /^cond?uc?t+eu?r/.test(w))) right = false;
    }
    return { front, right };
  }
  // allowed = the positions this glass can have (a van's custode is at the front): « custode droite » is then enough.
  function sideInText(text, allowed) {
    let { front, right } = sidePartsInText(text);
    if (right == null) return "";
    const sideWord = right ? "droite" : "gauche";
    if (front == null) {
      const fits = (allowed || []).map((x) => x.id || x).filter((id) => id.endsWith(sideWord));
      return fits.length === 1 ? fits[0] : "";
    }
    return `${front ? "avant" : "arriere"}-${sideWord}`;
  }
  // Custodes are at the front on the vans; only the minibuses and the 208 also have rear ones (Fabian, 2026-12-11).
  // vehicle = what the app knows of the plate (its Metabase code « MINIBUS-9P », « 208 »…).
  const hasRearCustodes = (d, vehicle) => /minibus|\b208\b/i.test([d?.modele, d?.modeleMail, vehicle?.modele, vehicle?.code].filter(Boolean).join(" "));
  const glassSidesFor = (d, vehicle) => (glassKindOf(d).id === "custode" && !hasRearCustodes(d, vehicle) ? GLASS_SIDES.filter((x) => x.id.startsWith("avant")) : GLASS_SIDES);
  const glassKindOf = (d) => GLASS_KINDS.find((k) => k.id === (d.vitre || glassInText(d.tache))) || GLASS_KINDS[0];
  const glassSideOf = (d) => (glassKindOf(d).sided ? GLASS_SIDES.find((s) => s.id === (d.cote || sideInText(d.tache, glassSidesFor(d)) || (d.source === "mail" ? sideInText(d.notes, glassSidesFor(d)) : ""))) || null : null);
  const glassLabel = (d) => [glassKindOf(d).label, glassSideOf(d)?.label.toLowerCase()].filter(Boolean).join(" ");
  const jobLabel = (d) => (isWash(d) ? washKindOf(d).label : isGlass(d) ? glassLabel(d) : serviceOf(d.service).label);
  const jobTitle = (d) => (isWash(d) ? washKindOf(d).label.toLowerCase() : isGlass(d) ? `remplacement ${glassLabel(d).toLowerCase()}` : serviceOf(d.service).title);
  const statusOf = (id) => STATUSES.find((s) => s.id === id) || STATUSES[0];
  // Windshield only: the model's windshield photos go with it (not with a custode or a side window).
  const isWindshield = (d) => isGlass(d) && glassKindOf(d).id === "pare-brise";
  const isActive = (d) => d.statut !== "annulee";
  const isOpen = (d) => !CLOSED_STATUSES.includes(d.statut);
  const siteOf = (d) => d.site || NO_SITE;
  const vehicleLabel = (v) => fleetLabel(v);
  const serviceSuffix = (d) => (isWindshield(d) ? "" : ` (${jobLabel(d).toLowerCase()})`);
  const byStartTime = (a, b) => (a.debut || "99").localeCompare(b.debut || "99");
  const byDateThenTime = (a, b) => (a.date || "").localeCompare(b.date || "") || byStartTime(a, b);

  // ---------- grouping ----------
  function groupBy(items, keyOf) {
    const groups = new Map();
    items.forEach((item) => {
      const key = keyOf(item);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    });
    return groups;
  }
  function groupBySite(demandes, siteNames) {
    const order = [...siteNames, NO_SITE];
    const rank = (site) => { const i = order.indexOf(site); return i < 0 ? order.length : i; };
    return [...groupBy(demandes, siteOf).entries()]
      .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
      .map(([site, items]) => [site, items.slice().sort(byStartTime)]);
  }
  const vehiclesOnDay = (demandes, iso, provider) =>
    demandes.filter((d) => isAvailableOn(d, iso) && isActive(d) && (!provider || d.prestataire === provider));

  // ---------- validation & status history ----------
  function missingFields(d) {
    const missing = [];
    if (!d.plaque) missing.push("l'immatriculation");
    if (!d.date) missing.push("la date de disponibilité");
    if (d.date && d.dateFin && d.dateFin < d.date) missing.push("une date de fin après la date de début");
    if (!d.site && !d.adresse) missing.push("le site");
    if (!d.prestataire) missing.push("le prestataire");
    if (isIntervention(d) && !d.tache) missing.push("ce qu'il faut faire");
    if (isGlass(d) && glassKindOf(d).sided && !glassSideOf(d)) missing.push("la position de la vitre");
    return missing;
  }
  const SENT_OR_LATER = ["envoyee", "confirmee", "realisee"];
  const CONFIRMED_OR_LATER = ["confirmee", "realisee"];
  function statusTimestamps(previous, status, nowIso) {
    return {
      sentAt: previous?.sentAt || (SENT_OR_LATER.includes(status) ? nowIso : null),
      confirmedAt: previous?.confirmedAt || (CONFIRMED_OR_LATER.includes(status) ? nowIso : null),
      doneAt: status === "realisee" ? previous?.doneAt || nowIso : null,
    };
  }

  // ---------- messages (WhatsApp and Slack both render *bold*) ----------
  // One message for one vehicle, or for a group of vehicles sharing the same site and window (washes go 2 to 5 at a time).
  function requestMessage(d, photoCount, others = []) {
    const group = others.length > 0;
    const count = others.length + 1;
    const all = [d, ...others];
    const sameSlot = all.every((v) => timeSlotLabel(v) === timeSlotLabel(d));
    const lines = group
      ? [
          `*Demande ${jobTitle(d)} – ${count} véhicules*`,
          `Disponibles ${availabilityLabel(d)}${sameSlot ? `, ${timeSlotLabel(d)}` : ""}`,
          `Site : ${d.site || "…"}${d.adresse ? ` – ${d.adresse}` : ""}`,
          ...(d.tache ? [`À faire : *${d.tache}*`] : []),
          "",
          ...all.map((v) => `• *${v.plaque || "…"}* – ${vehicleLabel(v) || "modèle à préciser"}${sameSlot ? "" : ` – ${timeSlotLabel(v)}`}`),
        ]
      : [
          `*Demande ${jobTitle(d)}*`,
          `Immatriculation : *${d.plaque || "…"}*`,
          `Véhicule : ${vehicleLabel(d) || "…"}`,
          `Disponible ${availabilityLabel(d)}, ${timeSlotLabel(d)}`,
          `Site : ${d.site || "…"}${d.adresse ? ` – ${d.adresse}` : ""}`,
          ...(d.tache ? [`À faire : *${d.tache}*`] : []),
        ];
    if (d.notes) lines.push(group ? "" : null, `Remarque : ${d.notes}`);
    if (isWindshield(d)) lines.push(photoCount ? `Photo${photoCount > 1 ? "s" : ""} du pare-brise ci-jointe${photoCount > 1 ? "s" : ""}.` : "Photo du pare-brise à suivre.");
    lines.push("", group ? "Merci de confirmer le passage pour chaque véhicule." : "Merci de confirmer le passage.");
    return lines.filter((l) => l !== null).join("\n");
  }

  // Plates typed twice in a group, so the same car is not sent twice.
  function duplicatePlates(plates) {
    const seen = new Set();
    return plates.filter((p) => { const k = plateKey(p); if (!k) return false; if (seen.has(k)) return true; seen.add(k); return false; });
  }

  // An open request that already asks the same thing for the same vehicle on an overlapping day
  // (same plate, same service, same task for an intervention). Sending it twice is useless.
  function existingDuplicate(candidate, demandes, ignoreIds = []) {
    const key = plateKey(candidate.plaque);
    if (!key || !candidate.date) return null;
    return demandes.find((d) => !ignoreIds.includes(d.id)
      && !["annulee", "realisee"].includes(d.statut)
      && plateKey(d.plaque) === key
      && (d.service || "pare-brise") === (candidate.service || "pare-brise")
      && (!isGlass(candidate) || glassLabel(d) === glassLabel(candidate))
      && (!isIntervention(candidate) || (d.tache || "").trim().toLowerCase() === (candidate.tache || "").trim().toLowerCase())
      && d.date <= lastDay(candidate) && candidate.date <= lastDay(d)) || null;
  }

  function dayVehicleLine(d, date, siteAddressText) {
    const parts = [`*${d.plaque}*`, vehicleLabel(d) || "véhicule", timeSlotLabel(d)];
    if (d.adresse && d.adresse !== siteAddressText) parts.push(d.adresse);
    if (isMultiDay(d)) parts.push(`dispo jusqu'au ${shortDate(lastDay(d))}`);
    return `• ${parts.join(" – ")}${serviceSuffix(d)}${d.notes ? `\n   ${d.notes}` : ""}`;
  }

  function dayListMessage(demandes, { date, provider, sites }) {
    const items = vehiclesOnDay(demandes, date, provider);
    const count = items.length;
    if (!count) return `Aucun véhicule prévu le ${dayLabel(date)}.`;
    const lines = [`*Véhicules à faire – ${dayLabel(date)}*`, `${count} véhicule${count > 1 ? "s" : ""}${provider ? ` pour ${provider}` : ""} :`];
    groupBySite(items, sites.map((s) => s.nom)).forEach(([site, siteItems]) => {
      const address = siteAddress(sites, site);
      lines.push("", `*${site}*${address ? ` – ${address}` : ""}`, ...siteItems.map((d) => dayVehicleLine(d, date, address)));
    });
    if (items.some(isWindshield)) lines.push("", "Photos des pare-brises envoyées à la suite.");
    return lines.join("\n");
  }

  function verificationMessage(demandes, { provider, kind, siteNames }) {
    if (!demandes.length) return "Aucun véhicule sur la période choisie.";
    const greeting = `Bonjour${provider ? " " + provider : ""}, `;
    const lines = [kind === "rdv"
      ? greeting + "pouvez-vous nous confirmer les rendez-vous suivants ?"
      : greeting + "pouvez-vous nous confirmer les pare-brises remplacés parmi ces véhicules ?"];
    groupBy(demandes.slice().sort(byDateThenTime), (d) => d.date).forEach((items, date) => {
      lines.push("", `*${dayLabel(date)}*`);
      groupBySite(items, siteNames).forEach(([site, siteItems]) =>
        siteItems.forEach((d) => lines.push(`• ${d.plaque} – ${site}${serviceSuffix(d)}`)));
    });
    lines.push("", kind === "rdv" ? "Merci de nous indiquer ceux qui sont OK." : "Merci de nous indiquer ceux qui sont faits et ceux qui restent à faire.");
    return lines.join("\n");
  }

  // WhatsApp click-to-chat: a number opens that chat, no number lets the user pick one.
  // "app" opens the installed WhatsApp directly, "web" opens WhatsApp Web, "page" goes through the wa.me choice page.
  const WHATSAPP_TARGETS = ["app", "web", "page"];
  function whatsappLink(text, phone, target = "page") {
    const digits = String(phone || "").replace(/\D/g, "").replace(/^0(\d{9})$/, "33$1");
    const query = `${digits ? `phone=${digits}&` : ""}text=${encodeURIComponent(text)}`;
    if (target === "app") return `whatsapp://send?${query}`;
    if (target === "web") return `https://web.whatsapp.com/send?${query}`;
    return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  }

  // Photo sheet: lays out every photo in one image, each tile captioned with its plate.
  // WhatsApp shrinks a pasted image so that its longest side is about 1600 px. Pick how many photos go
  // on each row so that each photo keeps the most pixels after that shrink (2 photos: one above the other).
  function squareSheetOptions(groups, base, longSide = 1600) {
    const ratios = groups.flatMap((g) => g.ratios).map((r) => (r > 0 ? r : 4 / 3));
    const count = ratios.length || 1;
    const average = ratios.reduce((sum, r) => sum + r, 0) / count;
    const inner = base.width - 2 * base.pad;
    let best = { perRow: 1, size: 0 };
    for (let perRow = 1; perRow <= count; perRow++) {
      const tileWidth = (inner - base.gap * (perRow - 1)) / perRow;
      const rows = Math.ceil(count / perRow);
      const height = 2 * base.pad + groups.length * (base.header + base.gap) + rows * (tileWidth / average + base.gap);
      const size = tileWidth * Math.min(1, longSide / Math.max(base.width, height));
      if (size > best.size) best = { perRow, size };
    }
    const rowHeight = Math.floor((inner - base.gap * (best.perRow - 1)) / (best.perRow * average));
    return { ...base, targetHeight: rowHeight + 1, maxHeight: rowHeight };
  }

  // Photo sheet: one header per model, then its photos in justified rows that keep each photo's
  // proportions (nothing is cropped) and fill the width without empty cells.
  function photoSheetLayout(groups, { width = 1600, pad = 24, gap = 12, header = 72, targetHeight = 440, maxHeight = 640 } = {}) {
    const inner = width - 2 * pad;
    const headers = [];
    const tiles = [];
    let y = pad;
    groups.forEach((group, g) => {
      headers.push({ label: group.label, x: pad, y, width: inner, height: header });
      y += header + gap;
      let row = [];
      const flush = (isLast) => {
        const ratioSum = row.reduce((sum, item) => sum + item.ratio, 0);
        const fullHeight = (inner - gap * (row.length - 1)) / ratioSum;
        const height = Math.round(isLast ? Math.min(fullHeight, maxHeight) : fullHeight);
        const rowWidth = row.reduce((sum, item) => sum + item.ratio * height, 0) + gap * (row.length - 1);
        let x = pad + Math.round((inner - rowWidth) / 2);
        row.forEach((item) => {
          const w = Math.round(item.ratio * height);
          tiles.push({ group: g, index: item.index, x, y, width: w, height });
          x += w + gap;
        });
        y += height + gap;
        row = [];
      };
      group.ratios.forEach((ratio, index) => {
        row.push({ ratio: ratio > 0 ? ratio : 4 / 3, index });
        const ratioSum = row.reduce((sum, item) => sum + item.ratio, 0);
        if ((inner - gap * (row.length - 1)) / ratioSum <= targetHeight) flush(false);
      });
      if (row.length) flush(true);
      y += gap;
    });
    return { width, height: Math.round(y - gap + pad - gap), headers, tiles };
  }

  // ---------- monthly report ----------
  function tally(demandes, todayIso) {
    const done = demandes.filter((d) => d.statut === "realisee");
    const pending = demandes.filter(isOpen);
    return {
      requested: demandes.length,
      done: done.length,
      cancelled: demandes.filter((d) => d.statut === "annulee").length,
      overdue: pending.filter((d) => lastDay(d) < todayIso).length,
      upcoming: pending.filter((d) => lastDay(d) >= todayIso).length,
      ...amountsOf(done),
    };
  }
  // HT amounts of the done jobs, to check a provider's invoice (payment stays by bank transfer).
  // A tailgate job without a price is the monthly flat fee (DHOLLIANDA, Fabian 2026-11-18): counted apart, never as "missing".
  // What is billed: the frozen price, or for a complete wash done halfway the price of the half done (« prixFait »,
  // written by the team app from Réglages › Tarifs; none yet = counted « sans prix » until the price is entered).
  const billedPrice = (d) => (donePartOf(d) ? d.prixFait : d.prixHT);
  const hasPrice = (d) => billedPrice(d) != null && billedPrice(d) !== "" && Number.isFinite(+billedPrice(d));
  const isFlatFee = (d) => d.service === "hayon" && !hasPrice(d);
  function amountsOf(done) {
    const priced = done.filter(hasPrice);
    return {
      amountHT: Math.round(priced.reduce((sum, d) => sum + +billedPrice(d), 0) * 100) / 100,
      flat: done.filter(isFlatFee).length,
      unpriced: done.filter((d) => !hasPrice(d) && !isFlatFee(d)).length,
    };
  }
  // Invoice lines of done jobs: one line per job kind and unit price (« Lavage complet · 12 × 37 € »), biggest first.
  function invoiceLines(done) {
    const lines = new Map();
    done.forEach((d) => {
      const unit = hasPrice(d) ? +billedPrice(d) : null;
      const label = billedLabel(d) || "Prestation";
      const key = `${label}|${unit ?? (isFlatFee(d) ? "flat" : "none")}`;
      const line = lines.get(key) || { label, unit, flat: isFlatFee(d), count: 0, total: 0 };
      line.count++; if (unit != null) line.total = Math.round((line.total + unit) * 100) / 100;
      lines.set(key, line);
    });
    return [...lines.values()].sort((a, b) => b.total - a.total || b.count - a.count);
  }
  function monthlyReport(demandes, { month, provider, todayIso }) {
    const rows = demandes.filter((d) => d.date && d.date.slice(0, 7) === month && (!provider || d.prestataire === provider));
    const tallyBy = (keyOf) => [...groupBy(rows, keyOf).entries()]
      .map(([key, items]) => [key, tally(items, todayIso)])
      .sort((a, b) => b[1].requested - a[1].requested);
    return { rows, total: tally(rows, todayIso), byProvider: tallyBy((d) => d.prestataire || "—"), bySite: tallyBy(siteOf), byModel: tallyBy((d) => vehicleLabel(d) || "Modèle non précisé"), byService: tallyBy(jobLabel) };
  }
  function monthlySummaryMessage(report, { month, provider }) {
    const t = report.total;
    return [
      `*Bilan prestations – ${monthLabel(month)}${provider ? " – " + provider : ""}*`,
      `Demandés : ${t.requested}`, `Réalisés : ${t.done}`, `Annulés : ${t.cancelled}`,
      `Non réalisés / à confirmer : ${t.overdue + t.upcoming}`,
      "", "Par prestataire :",
      ...report.byProvider.map(([k, a]) => `• ${k} : ${a.done} réalisés sur ${a.requested} demandés`),
      "", "Par site :",
      ...report.bySite.map(([k, a]) => `• ${k} : ${a.done} / ${a.requested}`),
    ].join("\n");
  }
  const EXPORT_HEADER = ["Dispo du", "Dispo au", "Immatriculation", "Modèle", "Cubage (m³)", "Prestation", "Site", "Adresse", "Prestataire", "Statut", "Envoyée le", "Réalisée le", "Prix HT"];
  function exportRow(d) {
    return [numericDate(d.date), numericDate(lastDay(d)), d.plaque, d.modele, d.cubage ?? "", billedLabel(d),
      d.site, d.adresse, d.prestataire, statusOf(d.statut).label,
      d.sentAt ? numericDate(d.sentAt.slice(0, 10)) : "", d.doneAt ? numericDate(d.doneAt.slice(0, 10)) : "",
      hasPrice(d) ? String(+billedPrice(d)).replace(".", ",") : ""];
  }
  function toTsv(rows) {
    const clean = (v) => String(v ?? "").replace(/[\t\r\n]/g, " ");
    return rows.map((r) => r.map(clean).join("\t")).join("\n");
  }
  function toCsv(rows) {
    const quote = (v) => { const s = String(v ?? ""); return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return "﻿" + rows.map((r) => r.map(quote).join(";")).join("\r\n");
  }


  // ---------- requests imported from City-Drop's "Prise de rendez-vous" mails ----------
  // The mail names the garage as City-Drop writes it ("Du sol au toit 78&92"): match it to a provider of the app.
  // Names differ ("DSAT (du sol au toit)" in the app, "Du sol au toit 78&92" in the mail): match on the distinctive words.
  const GENERIC_WORDS = new Set(["lavage", "garage", "auto", "autos", "services", "service", "du", "au", "de", "des", "la", "le", "les", "et", "sarl", "sas"]);
  const nameWords = (name) => providerId(name).split("-").filter((w) => w.length >= 3 && !/^\d+$/.test(w) && !GENERIC_WORDS.has(w));
  function providerFromGarage(garage, providerNames) {
    const words = new Set(nameWords(garage));
    if (!words.size) return "";
    const scored = providerNames.map((name) => ({ name, score: nameWords(name).filter((w) => words.has(w)).length })).filter((p) => p.score > 0)
      .sort((a, b) => b.score - a.score);
    if (!scored.length || (scored[1] && scored[1].score === scored[0].score)) return "";
    return scored[0].name;
  }
  // City-Drop has one « garage » per provider AND site (« Du sol au toit » = La Défense, « Du sol au toit <ville> » = the
  // other site), because its mails carry no address. Réglages › Garages des mails says, per garage name, which provider
  // of the app and which site it is: config/reglages.garages [{garage, prestataire, site}]. Never a new provider.
  const garageKey = (name) => providerId(name);
  function normalizeGarages(list) {
    const seen = new Set();
    return (Array.isArray(list) ? list : []).map((g) => ({ garage: String(g?.garage || "").trim(), prestataire: String(g?.prestataire || ""), site: String(g?.site || "") }))
      .filter((g) => g.garage && !seen.has(garageKey(g.garage)) && seen.add(garageKey(g.garage)));
  }
  const garageRuleOf = (garage, garages) => { const k = garageKey(garage); return (k && (garages || []).find((g) => garageKey(g.garage) === k)) || null; };
  // Without a rule: the words of the garage name that are not the provider's (« lille » in « Du sol au toit Lille »)
  // name the site when they fit exactly one site of the app.
  function siteFromGarage(garage, provider, sites) {
    const own = new Set(nameWords(provider));
    const words = nameWords(garage).filter((w) => !own.has(w));
    if (!words.length) return null;
    const hits = (sites || []).filter((s) => { const sw = new Set(nameWords(s.nom)); return words.some((w) => sw.has(w)); });
    return hits.length === 1 ? hits[0] : null;
  }
  // The sites a provider goes to = the sites of its garages in Réglages › Garages des mails, in the order of the
  // app's site list. Empty when none is given: the new-request form then offers every site.
  function providerSites(garages, provider, siteNames) {
    const mine = new Set(normalizeGarages(garages).filter((g) => provider && g.prestataire === provider && g.site).map((g) => g.site));
    return (siteNames || []).filter((n) => mine.has(n));
  }
  // The garages seen in mails (and those already set up), with what the app makes of each one.
  function garageList(demandes, garages, { providerNames, sites }) {
    const rows = normalizeGarages(garages).map((g) => ({ ...g, saved: true, count: 0 }));
    demandes.forEach((d) => {
      if (d.source !== "mail" || !garageKey(d.garageMail)) return;
      let row = rows.find((r) => garageKey(r.garage) === garageKey(d.garageMail));
      if (!row) rows.push(row = { garage: String(d.garageMail).trim(), prestataire: "", site: "", saved: false, count: 0 });
      row.count++;
      row.hayon = (row.hayon ?? true) && d.service === "hayon";
    });
    return rows.map((r) => {
      const prov = providerNames.includes(r.prestataire) ? r.prestataire : providerFromGarage(r.garage, providerNames);
      const site = r.site && sites.some((s) => s.nom === r.site) ? r.site : siteFromGarage(r.garage, prov, sites)?.nom || "";
      // The site is not needed for tailgate controls (DHOLLIANDA has no app access), nor once the team saved « no site ».
      return { ...r, guessProvider: prov, guessSite: site, missing: !prov || (!site && !r.saved && !r.hayon) };
    }).sort((a, b) => b.missing - a.missing || a.garage.localeCompare(b.garage, "fr"));
  }
  const MAIL_MARKERS = ["source", "mailId", "garageMail", "modeleMail", "km"];
  const mailMarkers = (d) => Object.fromEntries(MAIL_MARKERS.filter((k) => d[k] !== undefined).map((k) => [k, d[k]]));
  // What the team app adds to a mail request: the provider (so the provider sees it), the fleet model known for the
  // plate, the site (from the garage, else the plate's last request) and the price. Returns null when there is nothing (more) to add.
  // siteAuto says the site was filled in by the app: a later garage rule may still correct it while the request is open.
  // A team edit saves the request without it (not a mail marker), so a site chosen by hand is never overwritten.
  function mailCompletion(d, { demandes, vehicleOf, providerNames, pricesOf, garages = [], sites = [] }) {
    if (d.source !== "mail") return null;
    const patch = {};
    const rule = garageRuleOf(d.garageMail, garages);
    if (!d.prestataire) {
      const p = rule && providerNames.includes(rule.prestataire) ? rule.prestataire : providerFromGarage(d.garageMail, providerNames);
      if (p) patch.prestataire = p;
    }
    const vehicle = vehicleOf(d.plaque);
    if (!d.modele && vehicle?.modele && !vehicle.anneeEstimee) { patch.modele = vehicle.modele; patch.cubage = vehicle.cubage ?? null; }
    else if (!d.modele && (d.cubage == null || d.cubage === "") && vehicle?.cubage != null) patch.cubage = vehicle.cubage; // Metabase without the year: the cubage gives the price
    const provider = d.prestataire || patch.prestataire || "";
    const bySite = rule?.site ? sites.find((s) => s.nom === rule.site) || null : siteFromGarage(d.garageMail, provider, sites);
    const empty = !d.site && !d.adresse;
    if (bySite && (empty || (d.siteAuto && !CLOSED_STATUSES.includes(d.statut)))) {
      if (empty || d.site !== bySite.nom || (d.adresse || "") !== (bySite.adresse || "")) Object.assign(patch, { site: bySite.nom, adresse: bySite.adresse || "", siteAuto: "garage" });
    } else if (empty && vehicle?.siteMetabase) {
      const s = sites.find((x) => x.nom === vehicle.siteMetabase);
      Object.assign(patch, { site: vehicle.siteMetabase, adresse: s?.adresse || "", siteAuto: "metabase" });
    } else if (empty) {
      const last = demandes.filter((o) => o.id !== d.id && plateKey(o.plaque) === plateKey(d.plaque) && (o.site || o.adresse))
        .sort((a, b) => (b.date || "").localeCompare(a.date || ""))[0];
      if (last) { patch.site = last.site || ""; patch.adresse = last.adresse || ""; patch.siteAuto = "plaque"; }
    }
    const merged = { ...d, ...patch };
    if (merged.prestataire && (!d.prestataireId || d.prixHT == null)) {
      const { prestataireId, prixHT } = providerFields(merged, null, pricesOf);
      if (prestataireId !== d.prestataireId) patch.prestataireId = prestataireId;
      if (prixHT != null && prixHT !== d.prixHT) patch.prixHT = prixHT;
    }
    return Object.keys(patch).length ? patch : null;
  }

  // ---------- vehicles known from the Metabase export (robot → metabase/flotte, once a day) ----------
  // The robot copies, per plate, the Metabase model code (« MOV - 12 »), the category (« 12M3 », « 20HM3 » = 20 m³ with
  // tailgate, « MINIBUS-9P ») and the site where the van is. The app turns that into a fleet model + cubage + site.
  // Metabase has no year: when the fleet has two years for the same model and cubage, only the cubage is filled in.
  const METABASE_BRANDS = [[/^MOV/, "movano"], [/^VIVA/, "vivaro"], [/^MAX/, "maxus"], [/^DAILY/, "daily"], [/^MAST/, "master"],
    [/^JUMP/, "jumper"], [/^(PROACE|PRCE)/, "proace"], [/^COMB/, "combo"], [/^MAN\b/, "man"], [/^MINIBUS/, "minibus"]];
  const looseKey = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  function metabaseCubage(categorie) {
    const m = String(categorie || "").toUpperCase().match(/^(\d+)\s*(H?)\s*M3/);
    return m ? { cubage: +m[1], hayon: !!m[2] } : { cubage: null, hayon: false };
  }
  function metabaseModel(code, categorie, fleet) {
    const clean = String(code || "").replace(/^\*+/, "").trim().toUpperCase();
    const { cubage, hayon } = metabaseCubage(categorie);
    const brand = (METABASE_BRANDS.find(([re]) => re.test(clean)) || [])[1] || "";
    const matches = brand ? (fleet || []).filter((f) => looseKey(baseModel(f.modele)).includes(brand) && (cubage == null || +f.cubage === cubage)) : [];
    const one = matches.length === 1 ? matches[0] : null;
    const bases = [...new Set(matches.map((f) => baseModel(f.modele)))];
    return { modele: one ? one.modele : "", cubage: one ? one.cubage ?? cubage : cubage, base: one ? baseModel(one.modele) : bases.length === 1 ? bases[0] : "",
      code: clean, hayon };
  }
  const SITE_ALIASES = { ladef: "ladefense" };
  function metabaseSite(ville, sites) {
    const k = SITE_ALIASES[looseKey(ville)] || looseKey(ville);
    if (k.length < 3) return null;
    return (sites || []).find((s) => looseKey(s.nom) === k)
      || (sites || []).find((s) => { const n = looseKey(s.nom); return n.length >= 4 && (n.includes(k) || k.includes(n)); }) || null;
  }
  // doc = metabase/flotte {majLe, nb, donnees: JSON {PLATEKEY: [code, categorie, site, last seen YYYY-MM-DD]}} → Map PLATEKEY → raw entry.
  function parseMetabase(doc) {
    try {
      const raw = JSON.parse(doc?.donnees || "{}");
      return new Map(Object.entries(raw).filter(([, v]) => Array.isArray(v)).map(([k, [code, categorie, site, vuLe, matrice, etat]]) => [k, { code, categorie, site, vuLe, matrice: String(matrice || ""), etat: String(etat || "") }]));
    } catch { return new Map(); }
  }
  // What the app knows about a plate: its own vehicle sheet first (chosen by the team), Metabase for the rest.
  // French plates (AB-123-CD) are issued in order: digits first, then the right letters, then the left ones.
  // So two plates close in this order were registered close in time.
  function plateOrder(plate) {
    const m = /^([A-Z]{2})(\d{3})([A-Z]{2})$/.exec(plateKey(plate));
    if (!m) return null;
    const pair = (l) => (l.charCodeAt(0) - 65) * 26 + (l.charCodeAt(1) - 65);
    return (pair(m[1]) * 676 + pair(m[3])) * 1000 + +m[2];
  }
  const yearOf = (modele) => +modelYear(modele) || null;
  // The short Metabase code gives model and cubage but no year; the « Matrice » column, when exported, has it.
  // Metabase « Matrice ID » = the back-office maintenance matrix (« Movano 2023 »): same ID, same model version,
  // whatever the registration year. Known IDs (Cd Vehicules export of 2026-11-24) → version year in the fleet list.
  const MATRICE_ANNEES = { 3: 2023, 26: 2025, 19: 2023, 27: 2025, 20: 2023, 22: 2024, 32: 2026 };
  // 1) the model the team already chose for another vehicle of the same matrix, 2) the table above.
  function modelFromMatrice(plate, base, cubage, matriceId, fleet, vehicles, metabase) {
    if (!matriceId) return null;
    const same = (f) => f && baseModel(f.modele) === base && +f.cubage === +cubage && fleetIndex(fleet, f) >= 0;
    const votes = new Map();
    for (const [k, mb] of metabase || []) {
      if (k === plateKey(plate) || mb.matrice !== matriceId) continue;
      const v = vehicles?.get(k);
      if (same(v)) votes.set(v.modele, (votes.get(v.modele) || 0) + 1);
    }
    const best = [...votes].sort((a, b) => b[1] - a[1])[0];
    if (best) return (fleet || []).find((f) => f.modele === best[0] && +f.cubage === +cubage) || null;
    const y = MATRICE_ANNEES[+matriceId];
    return y ? (fleet || []).find((f) => same(f) && yearOf(f.modele) === y) || null : null;
  }
  // Without it, when the fleet has the same model and cubage in several years
  // (Movano 12 m³ 2023 / 2025), take the year of the known vehicle registered closest to this plate; otherwise the newest.
  function guessYear(plate, base, cubage, fleet, vehicles) {
    const years = (fleet || []).filter((f) => baseModel(f.modele) === base && +f.cubage === +cubage && yearOf(f.modele));
    if (years.length < 2 || years.length !== (fleet || []).filter((f) => baseModel(f.modele) === base && +f.cubage === +cubage).length) return null;
    const order = plateOrder(plate);
    let nearest = null, gap = Infinity;
    if (order != null) for (const v of vehicles?.values?.() || []) {
      const y = yearOf(v.modele), o = plateOrder(v.plaque);
      if (y && o != null && o !== order && Math.abs(o - order) < gap) { gap = Math.abs(o - order); nearest = y; }
    }
    const byYear = [...years].sort((a, b) => yearOf(b.modele) - yearOf(a.modele));
    if (nearest == null) return byYear[0];
    return byYear.reduce((best, f) => (Math.abs(yearOf(f.modele) - nearest) < Math.abs(yearOf(best.modele) - nearest) ? f : best));
  }
  function knownVehicle(plate, vehicles, metabase, fleet, sites) {
    const own = vehicles?.get(plateKey(plate));
    const mb = metabase?.get(plateKey(plate));
    if (!mb) return own || null;
    const m = metabaseModel(mb.code, mb.categorie, fleet);
    const exact = !m.modele && m.base && m.cubage != null ? modelFromMatrice(plate, m.base, m.cubage, mb.matrice, fleet, vehicles, metabase) : null;
    if (exact) Object.assign(m, { modele: exact.modele, cubage: exact.cubage });
    const guess = !m.modele && m.base && m.cubage != null ? guessYear(plate, m.base, m.cubage, fleet, vehicles) : null;
    if (guess) Object.assign(m, { modele: guess.modele, cubage: guess.cubage, anneeEstimee: true });
    const site = metabaseSite(mb.site, sites);
    const fromMb = { modele: m.modele, cubage: m.cubage, base: m.base, code: m.code, hayon: m.hayon, anneeEstimee: !!m.anneeEstimee, siteMetabase: site ? site.nom : "", villeMetabase: mb.site || "", metabase: true };
    if (own?.modele) return { ...own, siteMetabase: fromMb.siteMetabase, villeMetabase: fromMb.villeMetabase, code: m.code };
    return { ...(own || { plaque: plate, photos: [] }), ...fromMb };
  }
  // One line for the form: « Metabase : MOV - 12 · 12 m³ · Saint-Cloud ».
  function metabaseHint(v) {
    if (!v?.code && !v?.villeMetabase) return "";
    const what = v.modele ? fleetLabel(v) + (v.anneeEstimee ? " (année estimée)" : "") : [v.base || v.code, v.cubage ? v.cubage + " m³" : "", v.hayon ? "hayon" : ""].filter(Boolean).join(" · ");
    return "Metabase : " + [what, v.siteMetabase || v.villeMetabase].filter(Boolean).join(" · ");
  }

  // ---------- providers, accounts and prices (multi-provider access) ----------
  // A provider's id is derived from its name, so existing requests (which store the name) can be linked without a lookup.
  const providerId = (name) => String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const ROLES = [
    { id: "admin", label: "Équipe City-Drop (tout voir, tout faire)" },
    { id: "prestataire", label: "Prestataire (ses demandes seulement)" },
    { id: "lecture", label: "Lecture (rapport, sans modifier)" },
    { id: "robot", label: "Robot des mails (ajoute les demandes reçues par mail)" },
  ];
  const roleOf = (id) => ROLES.find((r) => r.id === id) || null;
  const emailKey = (email) => String(email || "").trim().toLowerCase();
  const isEmail = (email) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailKey(email));
  const VAT_RATE = 0.2;
  const roundCents = (n) => Math.round(n * 100) / 100;
  const withVat = (ht) => (ht == null ? null : roundCents(ht * (1 + VAT_RATE)));
  const euros = (n) => (n == null ? "" : n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" }));

  // A price line applies to one service, optionally to a cubage range (bounds included).
  const priceMatches = (line, d) => {
    if ((line.service || "pare-brise") !== (d.service || "pare-brise")) return false;
    if (isWash(line) && washKindOf(line).id !== washKindOf(d).id) return false;
    if (isGlass(line) && glassKindOf(line).id !== glassKindOf(d).id) return false;
    const cubage = d.cubage == null || d.cubage === "" ? null : +d.cubage;
    if (line.cubageMin == null && line.cubageMax == null) return true;
    if (cubage == null) return false;
    return (line.cubageMin == null || cubage >= +line.cubageMin) && (line.cubageMax == null || cubage <= +line.cubageMax);
  };
  const boundCount = (line) => (line.cubageMin != null) + (line.cubageMax != null);
  const rangeWidth = (line) => (line.cubageMax ?? Infinity) - (line.cubageMin ?? -Infinity);
  const bySpecificity = (a, b) => boundCount(b) - boundCount(a) || rangeWidth(a) - rangeWidth(b);
  // The most specific matching line wins (a 12–20 m³ price beats an "all sizes" price).
  function priceFor(prices, d) {
    const matches = (prices || []).filter((line) => priceMatches(line, d) && Number.isFinite(+line.prixHT));
    if (!matches.length) return null;
    return +matches.sort(bySpecificity)[0].prixHT;
  }
  function priceLineLabel(line) {
    const { cubageMin: min, cubageMax: max } = line;
    const range = min != null && max != null ? `${min} à ${max} m³` : min != null ? `${min} m³ et plus` : max != null ? `jusqu'à ${max} m³` : "toutes tailles";
    return `${jobLabel(line)} · ${range}`;
  }

  // Prices HT agreed with the providers (Fabian and Jérôme, 2026-11), filled in one click from Réglages › Tarifs.
  // Matched on a distinctive word of the provider's name; a line already there (same job and sizes) is never added twice.
  // DHOLLIANDA (hayon) is paid by the month and Wash and Check depends on minibus plates: neither is here.
  const WASH = (formule, prixHT) => ({ service: "lavage", formule, cubageMin: null, cubageMax: null, prixHT });
  const KNOWN_PRICES = [
    { words: ["allo"], lines: [
      { service: "pare-brise", cubageMin: null, cubageMax: 11, prixHT: 320 },
      { service: "pare-brise", cubageMin: 12, cubageMax: null, prixHT: 360 },
      { service: "pare-brise", vitre: "custode", cubageMin: null, cubageMax: null, prixHT: 125 }, // 150 € TTC (Fabian, 2026-12-11)
      WASH("complet", 37), WASH("interieur", 25)] },
    { words: ["khalid"], lines: [WASH("complet", 42), WASH("interieur", 25)] },
    { words: ["dsat", "toit"], lines: [WASH("complet", 42), WASH("interieur", 25)] },
    { words: ["asg"], lines: [WASH("complet", 42), WASH("interieur", 25)] },
  ];
  const sameKind = (a, b) => (a.service || "pare-brise") === (b.service || "pare-brise") && washKindOf(a).id === washKindOf(b).id
    && glassKindOf(a).id === glassKindOf(b).id
    && (a.cubageMin ?? null) === (b.cubageMin ?? null) && (a.cubageMax ?? null) === (b.cubageMax ?? null);
  // [{name, add: [lines]}] for each provider of the app that is missing some of the agreed prices.
  function missingKnownPrices(providerNames, pricesOf) {
    return providerNames.map((name) => {
      const words = providerId(name).split("-");
      const known = KNOWN_PRICES.find((k) => k.words.some((w) => words.includes(w)));
      if (!known) return null;
      const current = pricesOf(providerId(name)) || [];
      const add = known.lines.filter((line) => !current.some((c) => sameKind(c, line)));
      return add.length ? { name, add } : null;
    }).filter(Boolean);
  }

  // Fields stored on each request so access rules and invoices never depend on a later price change:
  // the provider id, and the price frozen when the request is first saved (kept while provider, service, wash kind and cubage stay the same).
  function providerFields(fields, previous, pricesOf) {
    const prestataireId = providerId(fields.prestataire);
    const same = previous && previous.prestataireId === prestataireId && (previous.service || "pare-brise") === (fields.service || "pare-brise")
      && String(previous.cubage ?? "") === String(fields.cubage ?? "") && washKindOf(previous).id === washKindOf(fields).id
      && glassKindOf(previous).id === glassKindOf(fields).id;
    const prixHT = same && previous.prixHT != null ? previous.prixHT : priceFor(pricesOf(prestataireId), fields);
    return { prestataireId, prixHT };
  }

  // What has to change so that requests created before multi-provider access can be read by the new rules.
  // Also fills the price of requests saved before their provider had prices (prices can be entered later, e.g. by Jérôme).
  function accessMigration(demandes, pricesOf) {
    return demandes
      .filter((d) => d.prestataire)
      .map((d) => {
        const prestataireId = providerId(d.prestataire);
        const prixHT = d.prixHT != null ? d.prixHT : priceFor(pricesOf(prestataireId), d);
        return { id: d.id, prestataireId, prixHT, changed: d.prestataireId !== prestataireId || d.prixHT !== prixHT };
      })
      .filter((u) => u.changed)
      .map(({ changed, ...u }) => u);
  }


  // ---------- provider answers (field "retour" on a request, written by the provider) ----------
  // retour = {etat, at, par, note?, date?, debut?, preuve?}; the team marks it {vu: true} once read,
  // and {applique: true} once the request status follows it (done -> réalisée, taken -> confirmée).
  const ANSWERS = [
    { id: "confirme", label: "Pris en charge", team: "a confirmé le passage" },
    { id: "fait", label: "Fait", team: "a fait" },
    { id: "absent", label: "Véhicule absent", team: "n'a pas trouvé le véhicule" },
    { id: "autre-date", label: "Autre date proposée", team: "propose une autre date pour" },
    { id: "refuse", label: "Pas possible", team: "ne peut pas faire" },
    { id: "erreur", label: "« Fait » annulé : erreur de véhicule", team: "a annulé son « fait » sur" },
  ];
  const answerOf = (id) => ANSWERS.find((a) => a.id === id) || null;
  // A complete wash done halfway (Fabian, 2026-12-09): the provider says which half, the team sees it and the price follows.
  const DONE_PARTS = [{ id: "exterieur", label: "Extérieur seulement" }, { id: "interieur", label: "Intérieur seulement" }];
  const donePartOf = (d) => (d?.service === "lavage" && d.retour?.etat === "fait" && DONE_PARTS.find((p) => p.id === d.retour.partie)) || null;
  const canBeHalfDone = (d) => d?.service === "lavage" && washKindOf(d).id === "complet";
  // Price of what was really done: the half's own price when the wash was done halfway, else the frozen price.
  function donePrice(d, prices) {
    const part = donePartOf(d);
    if (!part) return d.prixHT ?? null;
    return d.prixFait != null ? d.prixFait : priceFor(prices, { ...d, formule: part.id });
  }
  // « Lavage extérieur seul (complet demandé) » on the invoice and the export.
  const billedLabel = (d) => (donePartOf(d) ? `Lavage ${donePartOf(d).id === "exterieur" ? "extérieur" : "intérieur"} seul (complet demandé)` : jobLabel(d));
  // What the team app writes on a wash done halfway once the half's price is known (now or when entered later in Tarifs).
  function halfPricePatch(d, prices) {
    if (!donePartOf(d) || d.statut === "annulee" || d.prixFait != null) return null;
    const prixFait = priceFor(prices, { ...d, formule: donePartOf(d).id });
    return prixFait == null ? null : { prixFait };
  }
  // A request shows on the provider's screen as soon as it is saved: the app is the channel,
  // the WhatsApp message is optional. Only cancelled requests are hidden.
  const isForProvider = (d) => d.statut !== "annulee";
  const isDoneByProvider = (d) => d.retour?.etat === "fait" || d.statut === "realisee";
  const doneDay = (d) => (d.retour?.etat === "fait" ? d.retour.at : d.doneAt || "")?.slice(0, 10) || d.date || "";

  // Provider screen. A new request is first accepted (or answered with another date / not possible);
  // once accepted it shows on every day the vehicle is on site, so it can be done early.
  const isAccepted = (d) => d.statut === "confirmee" || d.retour?.etat === "confirme";
  // The provider proposed another date (or said not possible / vehicle absent) and the team has not answered yet:
  // « Accepter » would overwrite that answer, so the card waits for City Drop (Fabian, 2026-12-22).
  const awaitsTeam = (d) => !!d?.retour && ["autre-date", "refuse", "absent"].includes(d.retour.etat) && !d.retour.vu && !isAccepted(d) && !refusalOver(d);
  // « Pas possible » (Fabian, 2026-12-31): the request leaves the provider's « À valider » at once (no « Accepter » to
  // tap again), and the team app cancels it. It comes back only if City Drop sends it again: the team's « Replanifier »
  // clears the refusal, a new City-Drop mail for the same slot revives the cancelled request (refusalOver).
  // Same for « Véhicule absent » (Fabian, 2026-12-31: « le véhicule est déjà parti… il faut que ça sorte »). Only another
  // proposed date waits for City Drop.
  const DROPPING_ANSWERS = ["refuse", "absent"];
  const drops = (d) => DROPPING_ANSWERS.includes(d?.retour?.etat);
  const refusalOver = (d) => drops(d) && !!d.retour.applique && d.statut !== "annulee" && (d.updatedAt || "") > (d.retour.at || "");
  const refusedByProvider = (d) => drops(d) && !refusalOver(d);
  // The team sends a refused request again (Replanifier: status back from « Annulée », or another day, time or provider):
  // the old « Pas possible » is dropped, so the provider sees a fresh request to accept.
  const refusalReplanned = (prev, next) => drops(prev) && next.statut !== "annulee"
    && (prev.statut === "annulee" || movedFrom(prev, next));
  const movedFrom = (prev, next) => ["date", "debut", "prestataire"].some((k) => (next[k] || "") !== (prev[k] || ""));
  function providerLists(demandes, todayIso) {
    const mine = demandes.filter(isForProvider);
    const open = mine.filter((d) => !isDoneByProvider(d) && !refusedByProvider(d));
    const accepted = open.filter(isAccepted);
    return {
      validate: open.filter((d) => !isAccepted(d)).sort(byDateThenTime),
      today: accepted.filter((d) => d.date && d.date <= todayIso).sort(byDateThenTime),
      upcoming: accepted.filter((d) => !d.date || d.date > todayIso).sort(byDateThenTime),
      done: mine.filter(isDoneByProvider).sort((a, b) => doneDay(b).localeCompare(doneDay(a))),
    };
  }
  const isLate = (d, todayIso) => !!d.date && lastDay(d) < todayIso;
  // Vehicles done this month and this year, for the provider's own count.
  function providerCounts(demandes, todayIso) {
    const done = demandes.filter((d) => isForProvider(d) && isDoneByProvider(d)).map(doneDay);
    return { month: done.filter((day) => day.slice(0, 7) === todayIso.slice(0, 7)).length, year: done.filter((day) => day.slice(0, 4) === todayIso.slice(0, 4)).length };
  }
  function answerSummary(r) {
    if (!r) return "";
    const when = r.date ? ` : ${shortDate(r.date)}${r.debut ? " à " + hourLabel(r.debut) : ""}` : "";
    const part = r.etat === "fait" && DONE_PARTS.find((p) => p.id === r.partie);
    const label = part ? `Fait à moitié : ${part.label.toLowerCase()}` : answerOf(r.etat)?.label || r.etat;
    return `${label}${when}${r.note ? ` – ${r.note}` : ""}`;
  }
  // What the team's app writes when it sees a provider answer it has not applied yet (closes the request automatically).
  function statusFromAnswer(d) {
    const r = d.retour;
    if (!r || r.applique) return null;
    if (r.etat === "fait" && d.statut !== "realisee") return "realisee";
    if (r.etat === "confirme" && ["a_envoyer", "envoyee"].includes(d.statut)) return "confirmee";
    if (DROPPING_ANSWERS.includes(r.etat) && !CLOSED_STATUSES.includes(d.statut)) return "annulee";
    return null;
  }
  // ---------- problems seen on a vehicle (collection "signalements", written by the provider) ----------
  // {demandeId, plaque, prestataireId, type, texte, photos?: [key…], statut "nouveau"|"traite", at, par, traiteAt?, traitePar?}
  // (older reports carry a single photo key in « photo »; reportPhotos reads both).
  // A provider often sees a shock, a worn tyre or a warning light before City-Drop does: one tap tells the team.
  const PROBLEMS = [
    { id: "choc", label: "Choc / carrosserie" },
    { id: "pneu", label: "Pneu" },
    { id: "voyant", label: "Voyant allumé" },
    { id: "autre", label: "Autre" },
  ];
  const PROBLEM_TEXT_MAX = 500;
  const problemOf = (id) => PROBLEMS.find((p) => p.id === id) || null;
  // Older reports carry a type (choc, pneu, voyant); new ones are only words.
  const problemSummary = (s) => (!s.type || s.type === "autre") && s.texte ? s.texte : [problemOf(s.type)?.label || "Problème", s.texte].filter(Boolean).join(" – ");
  // The document a provider writes: a few words (required) and an optional photo. Returns {error} when the words are missing.
  // The provider no longer picks a type (Fabian, 2026-11-19: « juste écrire »): new reports are type "autre".
  function problemReport(demande, { type = "autre", texte, photos = [] } = {}, email, nowIso) {
    const text = String(texte || "").trim().slice(0, PROBLEM_TEXT_MAX);
    if (!problemOf(type)) return { error: "Type de problème inconnu" };
    if (!text) return { error: "Dis en quelques mots ce que tu as vu" };
    return {
      demandeId: demande.id, plaque: demande.plaque, prestataireId: demande.prestataireId,
      type, texte: text, ...photosField(photos), statut: "nouveau", at: nowIso, par: email,
    };
  }
  // Photos of a report (2026-11-25, Fabian): up to 3, lighter than the windshield photos, and erased
  // PHOTO_KEEP_DAYS after the team marked the report « Traité » (the free plan holds 1 GB in all). The words stay.
  const MAX_REPORT_PHOTOS = 3;
  const PHOTO_KEEP_DAYS = 40;
  const reportPhotos = (s) => (Array.isArray(s?.photos) ? s.photos.filter(Boolean) : s?.photo ? [s.photo] : []);
  const photosField = (photos) => { const list = (photos || []).filter(Boolean).slice(0, MAX_REPORT_PHOTOS); return list.length ? { photos: list } : {}; };
  // Photos of one request (the damaged custode, the car's state…), added by the team even after it was sent:
  // [{key, thumb, addedAt}] on the request, full images in photos/<key>. Same size as a report photo.
  const MAX_REQUEST_PHOTOS = 3;
  const requestPhotos = (d) => (Array.isArray(d?.photos) ? d.photos.filter((p) => p && typeof p.key === "string" && p.key) : []);
  const photosLabel = (s) => { const n = reportPhotos(s).length; return n ? ` · ${n > 1 ? n + " photos" : "avec photo"}` : s?.photosEffacees ? " · photo effacée" : ""; };
  // Reports handled more than PHOTO_KEEP_DAYS ago that still have photos: their photos can go.
  function photosToErase(list, nowIso) {
    const limit = addDays(nowIso.slice(0, 10), -PHOTO_KEEP_DAYS);
    return list.filter((s) => s.statut === "traite" && s.traiteAt && s.traiteAt.slice(0, 10) < limit && reportPhotos(s).length);
  }
  // Problems can still be reported on a vehicle done in the last days (the provider may notice it afterwards).
  const PROBLEM_AFTER_DONE_DAYS = 7;
  const canReportAfterDone = (doneIso, todayIso) => !!doneIso && daysBetween(doneIso.slice(0, 10), todayIso) <= PROBLEM_AFTER_DONE_DAYS;
  const byNewest = (a, b) => (b.at || "").localeCompare(a.at || "");
  const openProblems = (list) => list.filter((s) => s.statut !== "traite").sort(byNewest);
  const handledProblems = (list, limit = 40) => list.filter((s) => s.statut === "traite").sort(byNewest).slice(0, limit);
  const problemsOfRequest = (list, demandeId) => list.filter((s) => s.demandeId === demandeId).sort(byNewest);
  const problemsOfPlate = (list, plate) => list.filter((s) => plateKey(s.plaque) === plateKey(plate)).sort(byNewest);

  // ---------- field reports (« Signaler » tab): a provider walking by tells the team what it saw on ANY vehicle ----------
  // Same collection as above, with no request: {demandeId: "", source: "terrain", plaque, quoi: [...], texte, photos?, …}.
  // Several vehicles are sent at once, one report each. Ticks are quicker than typing on a parking lot.
  // 8 choices so they sit in an even 2-column grid; « Autre » needs a few words.
  const FIELD_ISSUES = ["Pare-brise", "Véhicule sale", "Pneu avant", "Pneu arrière", "Rétro cassé", "Carrosserie", "Voyant allumé", "Autre"];
  const isFieldReport = (s) => s.source === "terrain";
  const fieldPlateOk = (plate) => { const k = plateKey(plate); return k.length >= 5 && k.length <= 10; };
  const fieldTicksText = (ticks) => ticks.filter((q) => q !== "Autre").join(", ");
  function fieldReport({ plaque, quoi = [], texte = "", photos = [] } = {}, prestataireId, email, nowIso) {
    const plate = normalizePlate(plaque);
    const ticks = FIELD_ISSUES.filter((q) => quoi.includes(q));
    const text = String(texte || "").trim().slice(0, PROBLEM_TEXT_MAX);
    if (!plateKey(plate)) return { error: "Immatriculation à renseigner" };
    if (!fieldPlateOk(plate)) return { error: `Immatriculation ${plate} incomplète` };
    if (!ticks.length && !text) return { error: `Cochez au moins une anomalie pour ${plate}, ou ajoutez une précision` };
    if (ticks.includes("Autre") && !text) return { error: "« Autre » : précisez l'anomalie" };
    return { demandeId: "", source: "terrain", plaque: plate, prestataireId, type: "autre", quoi: ticks,
      texte: [fieldTicksText(ticks), text].filter(Boolean).join(" – ").slice(0, PROBLEM_TEXT_MAX), ...photosField(photos),
      statut: "nouveau", at: nowIso, par: email };
  }
  // The words the provider typed, without the ticks in front (to edit a report).
  function fieldNoteOf(s) {
    const head = fieldTicksText(s.quoi || []);
    const t = String(s.texte || "");
    if (!head) return t;
    return t.startsWith(head + " – ") ? t.slice(head.length + 3) : t === head ? "" : t;
  }
  // What an edit may change (the access rules allow only these, while the team has not handled it).
  function fieldEditPatch(report, fields, nowIso) {
    const r = fieldReport(fields, report.prestataireId, report.par, report.at);
    if (r.error) return r;
    // « photo » (one key, older reports) is emptied: the list is the only place left.
    return { plaque: r.plaque, quoi: r.quoi, texte: r.texte, photos: r.photos || [], ...(report.photo ? { photo: "" } : {}), modifieAt: nowIso };
  }

  // « Véhicule sale » seen in passing by a washer: the team validates the wash in one tap. The request goes straight to
  // that provider, already accepted (« confirmée »), for today or tomorrow; the provider then taps « fait » as usual.
  // It keeps the report's id (signalementId): the provider's alert says « Lavage validé » and its report shows it.
  const isWashReport = (s) => isFieldReport(s) && (s.quoi || []).includes("Véhicule sale");
  // Site: Metabase's, else the one of the vehicle's last request (lastSite), else none (the team completes it).
  function washFromReport(report, { providerName, vehicle, sites = [], date, formule = "complet", lastSite = "" }) {
    const site = vehicle?.siteMetabase || lastSite || "";
    return {
      service: "lavage", formule: WASH_KINDS.some((k) => k.id === formule) ? formule : "complet",
      plaque: normalizePlate(report.plaque), modele: vehicle?.modele || "", cubage: vehicle?.cubage ?? "",
      site, adresse: site ? siteAddress(sites, site) : "",
      date, dateFin: date, debut: DEFAULT_SLOT.debut, fin: DEFAULT_SLOT.fin,
      prestataire: providerName, tache: "", groupe: "",
      notes: `Lavage repéré par ${providerName} le ${numericDate(String(report.at || "").slice(0, 10))}, validé par City-Drop`,
      signalementId: report.id,
    };
  }
  // The wash the team validated from this report, if any (the provider sees « Lavage validé » on it).
  const washOfReport = (report, demandes) => demandes.find((d) => d.signalementId && d.signalementId === report.id && d.statut !== "annulee") || null;

  // What a provider's answer writes. A "fait" or an acceptance also moves the request's status right away, so the
  // request is closed even when nobody of the team has the app open (the access rules allow exactly this).
  function answerPatch(d, retour, nowIso) {
    const r = { ...retour, at: nowIso };
    const patch = { retour: r, updatedAt: nowIso };
    // A refusal is cancelled by the team's app (the provider never writes « Annulée »: the access rules refuse it).
    const status = d.statut === "annulee" || DROPPING_ANSWERS.includes(r.etat) ? null : statusFromAnswer({ ...d, retour: r });
    if (!status) return patch;
    patch.statut = status;
    if (!d.sentAt) patch.sentAt = nowIso;
    if (!d.confirmedAt) patch.confirmedAt = nowIso;
    if (status === "realisee") patch.doneAt = nowIso;
    return patch;
  }
  // ---------- a « fait » tapped by mistake ----------
  // For a few minutes the provider who tapped « Prestation réalisée » can take it back: the vehicle goes back to its
  // list, the team is told. The access rules check the same window with the server's own time (retour.le).
  const UNDO_DONE_MINUTES = 10;
  const UNDO_DONE_LABEL = "Corriger";
  function undoDoneLeftMs(d, email, nowMs) {
    const r = d.retour;
    if (!r || r.etat !== "fait" || !r.le || d.statut !== "realisee" || emailKey(r.par) !== emailKey(email)) return 0;
    const at = Date.parse(r.at);
    return Number.isFinite(at) ? Math.max(0, at + UNDO_DONE_MINUTES * 60000 - nowMs) : 0;
  }
  const canUndoDone = (d, email, nowMs) => undoDoneLeftMs(d, email, nowMs) > 0;
  // The request goes back to "confirmed" (the provider had it in hand) and no longer counts as done.
  function undoDonePatch(d, email, nowIso, note = "") {
    return { retour: { etat: "erreur", at: nowIso, par: email, ...(note ? { note } : {}) }, statut: "confirmee", updatedAt: nowIso };
  }
  const undoDoneChanges = (note = "") => [
    { champ: "reponse", avant: "fait", apres: "erreur" },
    { champ: "statut", avant: "realisee", apres: "confirmee" },
    ...(note ? [{ champ: "note", avant: "", apres: plainValue(note) }] : []),
  ];
  // Answers the team has not looked at yet, newest first.
  // Every answer already seen, newest first: the "Déjà vus" list of the Retours page.
  const seenAnswers = (demandes, limit = 40) => demandes.filter((d) => d.retour?.vu).sort((a, b) => (b.retour.at || "").localeCompare(a.retour.at || "")).slice(0, limit);
  const unseenAnswers = (demandes) => demandes.filter((d) => d.retour && !d.retour.vu).sort((a, b) => (b.retour.at || "").localeCompare(a.retour.at || ""));

  // ---------- search ----------
  // ----- site list pasted from a spreadsheet: « Nom<TAB>"adresse sur plusieurs lignes" » -----
  const siteKey = (name) => String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const oneLineAddress = (text) => text.split("\n").map((l) => l.trim()).filter(Boolean).join(", ");
  function parseSiteList(text) {
    const src = String(text || "").replace(/\r/g, "");
    const quoted = [...src.matchAll(/"([^"]*)"/g)];
    if (!quoted.length) {
      return src.split("\n").map((line) => line.split("\t")).filter((cells) => cells[0].trim())
        .map(([nom, ...rest]) => ({ nom: nom.trim(), adresse: oneLineAddress(rest.join("\n")) }));
    }
    let from = 0;
    return quoted.map((m) => {
      const before = src.slice(from, m.index).split("\n").map((l) => l.split("\t")[0].trim()).filter(Boolean);
      from = m.index + m[0].length;
      return { nom: before[before.length - 1] || "", adresse: oneLineAddress(m[1]) };
    }).filter((site) => site.nom && site.adresse);
  }
  // Same site under a longer name (« Paris - La Défense » for « La Défense »): keep the existing name,
  // because saved requests refer to it.
  function sameSite(a, b) {
    const [x, y] = [siteKey(a), siteKey(b)];
    return x === y || (y.length >= 4 && x.endsWith(y)) || (x.length >= 4 && y.endsWith(x));
  }
  function mergeSites(existing, incoming) {
    const sites = existing.map((s) => ({ ...s }));
    let added = 0, updated = 0;
    for (const site of incoming) {
      const match = sites.find((s) => sameSite(site.nom, s.nom));
      if (!match) { sites.push({ nom: site.nom, adresse: site.adresse }); added++; }
      else if (match.adresse !== site.adresse) { match.adresse = site.adresse; updated++; }
    }
    return { sites, added, updated };
  }

  // ---------- tailgate (hayon) controls: one every 180 days per vehicle ----------
  // The provider sends no report we can rely on, so a booked control counts as done once its day has passed,
  // unless the team cancelled it or marked it "pas fait". The starting point of each vehicle is the date of its
  // last control taken from the provider's sheet: hayons/<PLATEKEY> {plaque, dernierControle}.
  const HAYON_CYCLE_DAYS = 180;
  const HAYON_TOO_SOON_DAYS = 7;
  // Levels (2026-11-18). On screen only three colours: red = past due or 5 days or less, orange = 30 days or less, green = fine.
  const HAYON_LEVELS = [
    { id: "depasse", label: "Dépassé", upTo: -1 },
    { id: "urgent", label: "5 jours ou moins", upTo: 5 },
    { id: "bientot", label: "30 jours ou moins", upTo: 30 },
    { id: "ok", label: "À jour", upTo: Infinity },
  ];
  const isHayon = (d) => d.service === "hayon";
  const daysBetween = (fromIso, toIso) => Math.round((parseIsoDate(toIso) - parseIsoDate(fromIso)) / 86400000);
  const hayonLevel = (daysLeft) => (daysLeft == null ? "inconnu" : HAYON_LEVELS.find((l) => daysLeft <= l.upTo).id);
  const isBookedHayon = (d) => isHayon(d) && !!d.date && d.statut !== "annulee";
  // « now » is "YYYY-MM-DDTHH:MM" (local time), or a bare day meaning its first minute. A slot is over at its end time
  // (19h30 by default), on its last day: a control booked today until 19h30 counts as done from 19h30 (Fabian 2026-11-26).
  const stampOf = (now) => (String(now).length > 10 ? String(now).slice(0, 16) : now + "T00:00");
  const slotOver = (d, now) => !!d.date && `${lastDay(d)}T${d.fin || "23:59"}` <= stampOf(now);
  const hayonDone = (d, now) => isBookedHayon(d) && (d.statut === "realisee" || slotOver(d, now));
  // What the team app writes on its own: a sent or confirmed control whose slot is over is done.
  const hayonAutoClose = (d, now) => isBookedHayon(d) && ["envoyee", "confirmee"].includes(d.statut) && slotOver(d, now);
  // Same for every request of a « sans confirmation » provider, and a sent one is confirmed at once.
  const autoConfirms = (d, providerDoc) => d.statut === "envoyee" && confirmsAlone(providerDoc);
  const autoCloses = (d, now, providerDoc) => hayonAutoClose(d, now)
    || (confirmsAlone(providerDoc) && ["envoyee", "confirmee"].includes(d.statut) && slotOver(d, now));
  const latest = (dates) => dates.filter(Boolean).sort().pop() || "";

  // Metabase shows a tailgate in the category (« 20HM3 ») or in the model code (« DAILY - H », « *MOV - H », « MOV - H ABN »).
  const metabaseHasHayon = (mb) => !!mb && (metabaseCubage(mb.categorie).hayon || /-\s*H\b/.test(String(mb.code || "").toUpperCase()));
  // État dans la flotte (robot, CSV Metabase) : A actif au planning, P en panne, I inactif (sorti de la flotte), X autre.
  // Only active and broken-down vans are followed (Fabian 2026-11-25): a new van is always in one of these two.
  // Unknown state (older export) = followed, as before.
  const metabaseInFleet = (mb) => !mb?.etat || mb.etat === "A" || mb.etat === "P";
  // metabase (optional, Map PLATEKEY → export entry): a vehicle with a tailgate that is in no list yet shows up on its own,
  // with an unknown last control, so a new van is never forgotten (Fabian 2026-11-23). Nothing is written for it.
  function hayonFollowUp(hayons, demandes, now, metabase) {
    const todayIso = String(now).slice(0, 10);
    const vehicles = new Map();
    const entry = (plate) => {
      const key = plateKey(plate);
      if (!vehicles.has(key)) vehicles.set(key, { plaque: normalizePlate(plate), base: null, requests: [], mb: null });
      return vehicles.get(key);
    };
    // Removed by the team (« Retirer », sold or returned van): hidden, and never brought back by Metabase.
    // Only a tailgate control booked after the removal shows it again.
    const retired = new Map(hayons.filter((h) => h.retire && plateKey(h.plaque)).map((h) => [plateKey(h.plaque), h.retireLe || ""]));
    hayons.filter((h) => plateKey(h.plaque) && !h.retire).forEach((h) => (entry(h.plaque).base = h));
    demandes.filter((d) => isHayon(d) && plateKey(d.plaque) && (!retired.has(plateKey(d.plaque)) || (d.date || "") > retired.get(plateKey(d.plaque))))
      .forEach((d) => entry(d.plaque).requests.push(d));
    // A removed van that comes back with a new booking keeps its last known control date.
    hayons.filter((h) => h.retire && vehicles.has(plateKey(h.plaque))).forEach((h) => (vehicles.get(plateKey(h.plaque)).base = h));
    if (metabase) metabase.forEach((mb, key) => { if (metabaseHasHayon(mb) && metabaseInFleet(mb) && plateKey(key) && !retired.has(plateKey(key)) && !vehicles.has(plateKey(key))) entry(key).mb = mb; });
    return [...vehicles.values()].map(({ plaque, base, requests, mb }) => {
      const known = metabase?.get(plateKey(plaque));
      const doneRequests = requests.filter((d) => hayonDone(d, now));
      const lastControl = latest([base?.dernierControle, ...doneRequests.map((d) => d.date)]);
      const lastRequest = doneRequests.sort((a, b) => b.date.localeCompare(a.date))[0] || null;
      const nextDue = lastControl ? addDays(lastControl, HAYON_CYCLE_DAYS) : "";
      const daysLeft = nextDue ? daysBetween(todayIso, nextDue) : null;
      const booked = requests.filter((d) => isBookedHayon(d) && !hayonDone(d, now)).sort(byDateThenTime)[0] || null;
      const notDone = requests.filter((d) => d.nonFait && d.date > lastControl).sort((a, b) => b.date.localeCompare(a.date))[0] || null;
      return { plaque, lastControl, lastRequest: lastRequest?.date === lastControl ? lastRequest : null, nextDue, daysLeft,
        level: hayonLevel(daysLeft), booked, notDone, tooSoon: hayonTooSoonPair(requests), site: booked?.site || lastRequest?.site || "",
        ...(mb ? { fromMetabase: true, metabaseCode: String(mb.code || "").replace(/^\*+/, "").trim(), metabaseSite: mb.site || "" } : {}),
        ...(known && !metabaseInFleet(known) ? { horsFlotte: true } : {}), ...(known?.etat === "P" ? { enPanne: true } : {}),
        ...(base?.auto && lastControl === base.dernierControle ? { dateAuto: true } : {}) };
    }).sort((a, b) => (a.daysLeft ?? -Infinity) - (b.daysLeft ?? -Infinity) || a.plaque.localeCompare(b.plaque));
  }
  // A new van with a tailgate (from Metabase, no date anywhere) starts its 180 days on the day it arrives (Fabian 2026-11-25):
  // the team app writes that date once, marked auto, and the team can change it.
  function hayonsToStart(rows, todayIso) {
    return rows.filter((r) => r.fromMetabase && !r.lastControl && !r.booked).map((r) => ({ plaque: r.plaque, dernierControle: todayIso, auto: true }));
  }
  // Two controls of the same vehicle less than a week apart: one is probably a mistake (it happened once, 2026-11).
  // Sometimes it is on purpose (a problem on the tailgate), so the app warns and never blocks.
  function hayonTooSoon(candidate, demandes, ignoreIds = []) {
    const key = plateKey(candidate.plaque);
    if (!key || !candidate.date) return null;
    return demandes.filter((d) => !ignoreIds.includes(d.id) && isBookedHayon(d) && plateKey(d.plaque) === key)
      .map((d) => ({ other: d, gap: Math.abs(daysBetween(d.date, candidate.date)) }))
      .filter((x) => x.gap < HAYON_TOO_SOON_DAYS).sort((a, b) => a.gap - b.gap)[0] || null;
  }
  function hayonTooSoonPair(requests) {
    const booked = requests.filter(isBookedHayon).sort((a, b) => a.date.localeCompare(b.date));
    for (let i = 1; i < booked.length; i++) {
      const gap = daysBetween(booked[i - 1].date, booked[i].date);
      if (gap < HAYON_TOO_SOON_DAYS) return { first: booked[i - 1], second: booked[i], gap };
    }
    return null;
  }
  // Warnings shown before saving a new tailgate control (never blocking).
  function hayonWarnings(candidate, demandes, hayons, todayIso, ignoreIds = []) {
    if (!isHayon(candidate) || !plateKey(candidate.plaque)) return [];
    const warnings = [];
    const close = hayonTooSoon(candidate, demandes, ignoreIds);
    if (close) warnings.push(`Un contrôle hayon est déjà posé pour ${normalizePlate(candidate.plaque)} le ${shortDate(close.other.date)}${close.gap ? `, à ${close.gap} jour${close.gap > 1 ? "s" : ""} de celui-ci` : ", le même jour"}.`);
    const others = demandes.filter((d) => !ignoreIds.includes(d.id));
    const row = hayonFollowUp(hayons, others, todayIso).find((r) => plateKey(r.plaque) === plateKey(candidate.plaque));
    if (!close && row?.nextDue && candidate.date && daysBetween(candidate.date, row.nextDue) > 30) {
      warnings.push(`Dernier contrôle le ${shortDate(row.lastControl)} : le prochain n'est dû que le ${shortDate(row.nextDue)} (dans ${row.daysLeft} jours).`);
    }
    return warnings;
  }
  // Provider sheet pasted from Google Sheets: each line holds a plate and, optionally, the date of the last control.
  const DATE_IN_TEXT = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b|\b(\d{4})-(\d{2})-(\d{2})\b/;
  function dateInText(text) {
    const m = String(text || "").match(DATE_IN_TEXT);
    if (!m) return "";
    const [y, mo, d] = m[4] ? [+m[4], +m[5], +m[6]] : [+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2], +m[1]];
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return "";
    return `${y}-${pad2(mo)}-${pad2(d)}`;
  }
  // A whole row of Maëva's sheet holds three dates: first registration, last control, next control (6 months later).
  // When two dates of a line are about 6 months apart, the first of the two is the last control; otherwise the first date.
  function lastControlInLine(rest) {
    const dates = [];
    const re = new RegExp(DATE_IN_TEXT.source, "g");
    let m;
    while ((m = re.exec(rest))) { const d = dateInText(m[0]); if (d) dates.push(d); }
    for (let i = 0; i < dates.length - 1; i++) {
      const gap = daysBetween(dates[i], dates[i + 1]);
      if (gap >= 175 && gap <= 190) return dates[i];
    }
    return dates[0] || "";
  }
  function parseHayonList(text) {
    const seen = new Map();
    String(text || "").replace(/\r/g, "").split("\n").forEach((line) => {
      const plate = platesInText(line)[0];
      if (!plate) return;
      const date = lastControlInLine(line.toUpperCase().replace(PLATE_IN_TEXT, " "));
      const previous = seen.get(plate);
      if (!previous || date > previous.dernierControle) seen.set(plate, { plaque: normalizePlate(plate), dernierControle: date });
    });
    return [...seen.values()];
  }

  // ---------- what the team app keeps loaded (free Firestore plan: every request read counts) ----------
  // Team app, always loaded: requests of the last 15 days, every open request, and the tailgate controls of the last
  // 240 days (they set the 180-day due dates; a vehicle without a control for 240 days is already 2 months late).
  // Provider screen and problem reports: the last 40 days. Older ones are loaded only when a page asks for them.
  // Nothing is ever deleted. (2026-11-19: ~350 jobs a month, 5 people opening the app often: 40 days was too many reads.)
  const RECENT_DAYS = 40;
  const TEAM_RECENT_DAYS = 15;
  const HAYON_WINDOW_DAYS = 240;
  const OLDEST_DAY = "0000-01-01";
  const monthStart = (iso) => iso.slice(0, 7) + "-01";
  const nextMonthStart = (iso) => { const d = parseIsoDate(monthStart(iso)); d.setMonth(d.getMonth() + 1); return toIsoDate(d); };
  const recentWindowStart = (todayIso, days = RECENT_DAYS) => addDays(todayIso, -days);
  const hayonWindowStart = (todayIso) => addDays(todayIso, -HAYON_WINDOW_DAYS);
  // The part of [from, to) that lies before the loaded window, or null when the window already holds it all.
  function olderPart(from, to, recentFrom) {
    if (!from || from >= recentFrom) return null;
    return { from, to: !to || to > recentFrom ? recentFrom : to };
  }
  // Same request seen in several loaded slices: keep the most recently changed copy.
  function mergeSlices(slices) {
    const all = new Map();
    slices.forEach((rows) => rows.forEach((row) => {
      const kept = all.get(row.id);
      if (!kept || (row.updatedAt || "") >= (kept.updatedAt || "")) all.set(row.id, row);
    }));
    return [...all.values()];
  }

  // ---------- change history (historique/<auto id>): who changed what on a request, for a disagreement over an invoice ----------
  // One entry per save: {demandeId, plaque, action, changes:[{champ, avant, apres}], par: e-mail, at: server time, auto?}.
  // Nobody can change or delete an entry once written (see firestore.rules).
  const HISTORY_FIELDS = [
    ["statut", "Statut"], ["prixHT", "Prix HT"], ["prixFait", "Prix HT de la moitié faite"], ["date", "Date"], ["dateFin", "Date de fin"], ["debut", "Heure"], ["fin", "Heure de fin"],
    ["prestataire", "Prestataire"], ["service", "Prestation"], ["formule", "Formule"], ["plaque", "Plaque"], ["modele", "Modèle"],
    ["cubage", "Cubage"], ["site", "Site"], ["adresse", "Adresse"], ["tache", "Travail demandé"], ["notes", "Remarque"],
  ];
  const HISTORY_LABELS = { ...Object.fromEntries(HISTORY_FIELDS), reponse: "Réponse du prestataire", note: "Note du prestataire", dateProposee: "Date proposée", photos: "Photos" };
  const plainValue = (v) => (v == null ? "" : typeof v === "number" ? v : String(v).slice(0, 300));
  // Fields that really changed between the request before and the fields being written ("" for empty).
  function changesBetween(before, after) {
    return HISTORY_FIELDS.map(([champ]) => champ)
      .filter((champ) => after && champ in after && String(plainValue(after[champ])) !== String(plainValue(before?.[champ])))
      .map((champ) => ({ champ, avant: plainValue(before?.[champ]), apres: plainValue(after[champ]) }));
  }
  // What a provider answered, as history lines.
  const answerChanges = (retour) => [
    { champ: "reponse", avant: "", apres: retour.etat },
    ...(retour.date ? [{ champ: "dateProposee", avant: "", apres: retour.date + (retour.debut ? " " + retour.debut : "") }] : []),
    ...(retour.note ? [{ champ: "note", avant: "", apres: plainValue(retour.note) }] : []),
  ];
  function historyValue(champ, v) {
    if (v === "" || v == null) return "vide";
    if (champ === "statut") return statusOf(v).label;
    if (champ === "prixHT" || champ === "prixFait") return Number.isFinite(+v) ? `${String(+v).replace(".", ",")} € HT` : String(v);
    if (champ === "date" || champ === "dateFin") return /^\d{4}-\d{2}-\d{2}$/.test(v) ? numericDate(v) : String(v);
    if (champ === "dateProposee") { const [day, time] = String(v).split(" "); return /^\d{4}-\d{2}-\d{2}$/.test(day) ? numericDate(day) + (time ? " à " + time : "") : String(v); }
    if (champ === "cubage") return `${v} m³`;
    if (champ === "service") return SERVICES.find((x) => x.id === v)?.label || String(v);
    if (champ === "reponse") return answerOf(v)?.label || String(v);
    return String(v);
  }
  const ACTION_LABELS = { creation: "Création", modification: "Modification", statut: "Changement de statut", reponse: "Réponse du prestataire", suppression: "Suppression", restauration: "Restauration" };
  // Firestore time (Timestamp) or ISO text -> Date.
  const historyTime = (at) => (at?.toDate ? at.toDate() : at?.seconds != null ? new Date(at.seconds * 1000) : at ? new Date(at) : null);
  function historyWhen(at) {
    const t = historyTime(at);
    return t && !isNaN(t) ? `${pad2(t.getDate())}/${pad2(t.getMonth() + 1)}/${t.getFullYear()} à ${pad2(t.getHours())}h${pad2(t.getMinutes())}` : "";
  }
  // Newest first, ready to show. Requests saved before the history existed get one line from their creation date.
  function historyLines(entries, demande) {
    const lines = (entries || []).map((e) => ({
      time: historyTime(e.at)?.getTime() || 0,
      when: historyWhen(e.at),
      who: e.auto ? `Appli (automatique, ouverte par ${e.par})` : e.par || "",
      action: ACTION_LABELS[e.action] || e.action,
      changes: (e.changes || []).map((c) => ({
        label: HISTORY_LABELS[c.champ] || c.champ,
        avant: e.action === "creation" || c.champ === "reponse" || c.champ === "note" || c.champ === "dateProposee" ? null : historyValue(c.champ, c.avant),
        apres: e.action === "suppression" ? historyValue(c.champ, c.avant) : historyValue(c.champ, c.apres),
      })),
    }));
    if (demande?.createdAt && !(entries || []).some((e) => e.action === "creation")) {
      lines.push({ time: historyTime(demande.createdAt)?.getTime() || 0, when: historyWhen(demande.createdAt), who: demande.source === "mail" ? "mail City-Drop" : "",
        action: "Création", changes: [] });
    }
    return lines.sort((a, b) => b.time - a.time);
  }

  // ---------- health of the mail robot (apps-script/import-mails.js writes robot/etat) ----------
  // robot/etat: {passage, dernierMail, erreur, erreurDepuis, nonCompris, nonComprisLe} (ISO dates).
  // The robot leaves a trace at least every 30 minutes. When it stops (password changed, Google block, error),
  // the team app is the one that notices, since a stopped robot cannot warn anyone itself.
  const ROBOT_LATE_MINUTES = 120;  // Google sometimes runs a 5-minute trigger late: two hours without a trace is a real stop.
  const ROBOT_QUIET_DAYS = 4;      // no City-Drop mail at all for that long: the box may no longer receive them.
  function robotHealth(etat, now = new Date()) {
    if (!etat || !etat.passage) return { level: "off", text: "Le robot des mails n'est pas encore installé (ou n'a encore jamais tourné)." };
    const at = (iso) => { const d = new Date(iso); return `${numericDate(toIsoDate(d))} à ${String(d.getHours()).padStart(2, "0")}h${String(d.getMinutes()).padStart(2, "0")}`; };
    const minutes = (now - new Date(etat.passage)) / 60000;
    if (minutes > ROBOT_LATE_MINUTES)
      return { level: "alert", text: `Le robot des mails ne tourne plus depuis le ${at(etat.passage)} : les demandes reçues par mail depuis n'arrivent plus dans l'appli.` };
    if (etat.erreur)
      return { level: "alert", text: `Le robot des mails a un problème depuis le ${at(etat.erreurDepuis || etat.passage)} : ${etat.erreur}` };
    if (etat.nonCompris && etat.nonComprisLe && (now - new Date(etat.nonComprisLe)) / 86400000 <= 3)
      return { level: "warn", text: `Le robot n'a pas su lire le mail « ${etat.nonCompris} » (le ${at(etat.nonComprisLe)}) : cette demande n'est pas dans l'appli, saisis-la à la main.` };
    if (etat.dernierMail && (now - new Date(etat.dernierMail)) / 86400000 > ROBOT_QUIET_DAYS)
      return { level: "warn", text: `Aucun mail de City-Drop reçu depuis le ${at(etat.dernierMail)}. Normal s'il n'y a eu aucun rendez-vous, sinon la boîte du robot ne reçoit peut-être plus les mails du groupe.` };
    return { level: "ok", text: `Le robot des mails tourne bien : dernier passage le ${at(etat.passage)}${etat.dernierMail ? `, dernier mail reçu le ${at(etat.dernierMail)}` : ""}.` };
  }

  const searchKey = (s) => String(s || "").toLowerCase().replace(/[-\s]/g, "");
  const matchesSearch = (fields, query) => !query || searchKey(fields.join(" ")).includes(searchKey(query));

  // ---------- plate search (Planning) ----------
  // For each plate containing the typed letters: what is on today, the next one to come, the last one before today.
  // Cancelled requests are left out. At least 3 letters or digits, so one keystroke does not list the whole fleet.
  const PLATE_SEARCH_MIN = 3;
  function plateLookup(demandes, query, todayIso, limit = 5) {
    const q = plateKey(query);
    if (q.length < PLATE_SEARCH_MIN) return { query: q, plates: [], more: 0 };
    const byPlate = new Map();
    for (const d of demandes) {
      const key = plateKey(d.plaque);
      if (!key || !key.includes(q) || d.statut === "annulee") continue;
      if (!byPlate.has(key)) byPlate.set(key, []);
      byPlate.get(key).push(d);
    }
    const plates = [...byPlate].map(([key, list]) => {
      const upcoming = list.filter((d) => d.date > todayIso).sort(byDateThenTime);
      const past = list.filter((d) => d.date && lastDay(d) < todayIso)
        .sort((a, b) => lastDay(b).localeCompare(lastDay(a)) || byStartTime(b, a));
      return {
        key, plaque: normalizePlate(list[0].plaque), vehicle: list.find((d) => d.modele) || list[0],
        today: list.filter((d) => isAvailableOn(d, todayIso)).sort(byStartTime),
        next: upcoming[0] || null, moreUpcoming: Math.max(0, upcoming.length - 1),
        last: past[0] || null, exact: key === q,
      };
    }).sort((a, b) => (b.exact - a.exact) || a.key.localeCompare(b.key));
    return { query: q, plates: plates.slice(0, limit), more: Math.max(0, plates.length - limit) };
  }
  // A full plate (SIV AB-123-CD or old 123 ABC 45): worth one targeted read of its older requests.
  const isFullPlate = (text) => /^[A-Z]{2}\d{3}[A-Z]{2}$|^\d{1,4}[A-Z]{2,3}\d{2}$/.test(plateKey(text));


  // ---------- trash (« Corbeille »): a deleted request stays 20 days, then it is erased for good ----------
  const TRASH_DAYS = 20;
  const DAY_MS = 24 * 3600 * 1000;
  const trashPurgeDate = (supprimeLeIso) => new Date(new Date(supprimeLeIso).getTime() + TRASH_DAYS * DAY_MS).toISOString();
  const trashDaysLeft = (supprimeLeIso, nowIso) => Math.max(0, Math.ceil((new Date(trashPurgeDate(supprimeLeIso)).getTime() - new Date(nowIso).getTime()) / DAY_MS));
  // Rows deleted together as one grouped request (same non-empty « groupe ») make one group; the most recently deleted comes first.
  function groupTrash(rows) {
    const groups = [];
    const byGroup = new Map();
    for (const row of rows || []) {
      const key = row.demande?.groupe || "";
      let group = key ? byGroup.get(key) : null;
      if (!group) {
        group = { ids: [], rows: [], supprimeLe: row.supprimeLe, supprimePar: row.supprimePar };
        groups.push(group);
        if (key) byGroup.set(key, group);
      }
      group.ids.push(row.id); group.rows.push(row);
      if (row.supprimeLe > group.supprimeLe) { group.supprimeLe = row.supprimeLe; group.supprimePar = row.supprimePar; }
    }
    return groups.sort((a, b) => (a.supprimeLe < b.supprimeLe ? 1 : a.supprimeLe > b.supprimeLe ? -1 : 0));
  }

  // ----- who receives the alerts on a closed app (abonnements, see src/notifs.js) -----
  // Each phone or computer re-saves its registration when the app is opened in a new month: an older date means the
  // device has not opened the app for a long time (alerts may still arrive, but worth checking).
  const ALERT_STALE_DAYS = 62;
  function alertDevicesOf(devices, email) {
    const key = emailKey(email);
    return (devices || []).filter((d) => emailKey(d.email) === key)
      .sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
  }
  // {level: "on" | "stale" | "none", text, title} for one person; null while the list is unknown (no right to read it).
  function alertStatus(devices, email, now = new Date()) {
    if (!devices) return null;
    const mine = alertDevicesOf(devices, email);
    if (!mine.length) return { level: "none", text: "Alertes pas activées", short: "Pas d'alertes", title: "Aucun téléphone ni ordinateur n'a touché « Activer les alertes » avec ce compte." };
    const last = mine[0].updatedAt ? new Date(mine[0].updatedAt) : null;
    const when = last && !isNaN(last) ? last.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: last.getFullYear() === now.getFullYear() ? undefined : "numeric" }) : "";
    const names = [...new Set(mine.map((d) => d.appareil || "Appareil"))].join(", ");
    const stale = last && !isNaN(last) && (now - last) / 86400000 > ALERT_STALE_DAYS;
    return stale
      ? { level: "stale", text: `Alertes à vérifier · ${names}`, short: "Alertes à vérifier", title: `Appli pas ouverte sur cet appareil depuis le ${when} : les alertes arrivent peut-être encore, à vérifier avec la personne.` }
      : { level: "on", text: `Alertes actives · ${names}`, short: "Alertes actives", title: when ? `Dernière activation ou ouverture : ${when}` : "" };
  }
  // A provider is reached as soon as one of its accounts has alerts on: "on" > "stale" > "none"; "nobody" without account.
  function providerAlertStatus(devices, accounts, prestataireId, now = new Date()) {
    if (!devices) return null;
    const people = (accounts || []).filter((a) => a.role === "prestataire" && a.prestataireId === prestataireId);
    if (!people.length) return { level: "nobody", text: "Aucun compte", short: "Aucun compte", title: "Personne de ce prestataire n'a d'accès à l'appli." };
    const rank = { on: 0, stale: 1, none: 2 };
    return people.map((a) => alertStatus(devices, a.id || a.email, now)).sort((x, y) => rank[x.level] - rank[y.level])[0];
  }

  return {
    ALERT_STALE_DAYS, alertDevicesOf, alertStatus, providerAlertStatus,
    DEFAULT_SLOT, TASK_SUGGESTIONS, existingDuplicate, isIntervention, servicesFor, offers,
    SERVICES, STATUSES, NO_SITE, DEFAULT_PROVIDERS, DEFAULT_SITES, DEFAULT_FLEET,
    toIsoDate, parseIsoDate, addDays, mondayOf, longDate, dayLabel, shortDate, numericDate, monthLabel, timeSlotLabel, defaultEndTime,
    lastDay, isMultiDay, isAvailableOn, availabilityLabel,
    plateKey, normalizePlate, platesInText, replyPlates, PLATE_SEARCH_MIN, plateLookup, isFullPlate,
    fleetLabel, fleetIndex, modelKey, uniqueModels, baseModel, fleetBases, fleetVariants, normalizeSites, siteAddress, parseSiteList, mergeSites,
    serviceOf, GLASS_KINDS, GLASS_SIDES, isGlass, glassKindOf, glassSideOf, glassLabel, glassInText, hasRearCustodes, glassSidesFor, sideInText, WASH_KINDS, ASKED_WASH_KINDS, washKindOf, washInText, DONE_PARTS, donePartOf, canBeHalfDone, donePrice, billedPrice, billedLabel, halfPricePatch, jobLabel, jobTitle, statusOf, isWindshield, isActive, isOpen, siteOf, vehicleLabel, byStartTime, byDateThenTime,
    groupBy, groupBySite, vehiclesOnDay, missingFields, statusTimestamps,
    requestMessage, duplicatePlates, dayListMessage, verificationMessage, whatsappLink, WHATSAPP_TARGETS, photoSheetLayout, squareSheetOptions,
    monthlyReport, invoiceLines, monthlySummaryMessage, EXPORT_HEADER, exportRow, toTsv, toCsv,
    matchesSearch, RECENT_DAYS, TEAM_RECENT_DAYS, HAYON_WINDOW_DAYS, OLDEST_DAY, monthStart, nextMonthStart, recentWindowStart, hayonWindowStart, olderPart, mergeSlices,
    providerId, ROLES, roleOf, emailKey, isEmail, VAT_RATE, withVat, euros, priceFor, priceLineLabel, KNOWN_PRICES, missingKnownPrices, providerFields, accessMigration,
    metabaseCubage, metabaseModel, metabaseSite, parseMetabase, knownVehicle, metabaseHint, plateOrder, guessYear,
    providerFromGarage, mailCompletion, normalizeGarages, garageRuleOf, siteFromGarage, providerSites, garageList, mailMarkers, robotHealth, ROBOT_LATE_MINUTES, ROBOT_QUIET_DAYS,
    HAYON_CYCLE_DAYS, HAYON_LEVELS, isHayon, daysBetween, hayonLevel, hayonDone, hayonAutoClose, confirmsAlone, slotOver, autoConfirms, autoCloses, hayonFollowUp, hayonTooSoon, hayonWarnings, parseHayonList, metabaseHasHayon, metabaseInFleet, hayonsToStart, dateInText,
    HISTORY_FIELDS, changesBetween, answerChanges, historyValue, historyLines, historyWhen,
    ANSWERS, answerOf, isForProvider, isAccepted, awaitsTeam, refusedByProvider, refusalOver, refusalReplanned, isLate, providerLists, providerCounts, answerSummary, statusFromAnswer, answerPatch, unseenAnswers, seenAnswers,
    UNDO_DONE_MINUTES, UNDO_DONE_LABEL, undoDoneLeftMs, canUndoDone, undoDonePatch, undoDoneChanges,
    PROBLEMS, PROBLEM_TEXT_MAX, problemOf, problemSummary, problemReport, MAX_REPORT_PHOTOS, PHOTO_KEEP_DAYS, reportPhotos, photosLabel, MAX_REQUEST_PHOTOS, requestPhotos, photosToErase, PROBLEM_AFTER_DONE_DAYS, canReportAfterDone, openProblems, handledProblems, problemsOfRequest, problemsOfPlate, FIELD_ISSUES, isFieldReport, fieldReport, fieldNoteOf, fieldEditPatch, isWashReport, washFromReport, washOfReport,
    TRASH_DAYS, trashPurgeDate, trashDaysLeft, groupTrash,
  };
});
