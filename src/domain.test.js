process.env.TZ = "Europe/Paris";
const test = require("node:test");
const assert = require("node:assert/strict");
const D = require("./domain.js");

const SITES = [{ nom: "Saint-Cloud", adresse: "1 quai X, Saint-Cloud" }, { nom: "La Défense", adresse: "" }];
const demande = (over) => ({ plaque: "AB-123-CD", modele: "Opel Movano 2023", cubage: 12, site: "La Défense", date: "2026-11-02",
  debut: "09:00", fin: "12:00", prestataire: "ALLO pare-brise 78", statut: "envoyee", service: "pare-brise", ...over });

test("normalizePlate formats SIV plates and leaves others uppercased", () => {
  assert.equal(D.normalizePlate("ab123cd"), "AB-123-CD");
  assert.equal(D.normalizePlate(" ab 123-cd "), "AB-123-CD");
  assert.equal(D.normalizePlate("1234 ab 75"), "1234 AB 75");
});

test("replyPlates sorts the plates of a reply into done and not done", () => {
  assert.deepEqual(D.replyPlates("Bonjour, GA-731-PM ok, HB220KL fait. EZ-655-LM pas encore\nGT 910 AB reste à faire, pas de souci pour FK-402-ZD"),
    { done: ["GA731PM", "HB220KL", "FK402ZD"], notDone: ["EZ655LM", "GT910AB"] });
  assert.deepEqual(D.replyPlates("AB-123-CD et EF-456-GH faits"), { done: ["AB123CD", "EF456GH"], notDone: [] });
  assert.deepEqual(D.replyPlates("AB-123-CD absent, EF-456-GH reporté à demain"), { done: [], notDone: ["AB123CD", "EF456GH"] });
  assert.deepEqual(D.replyPlates(""), { done: [], notDone: [] });
});

test("platesInText finds SIV and FNI plates in a provider reply", () => {
  assert.deepEqual(D.platesInText("ok pour AB-123-CD et ef 456 gh, pas 1234 AB 75"), ["AB123CD", "EF456GH", "1234AB75"]);
  assert.deepEqual(D.platesInText("rien ici"), []);
});

test("timeSlotLabel reads as a sentence", () => {
  assert.equal(D.timeSlotLabel({ debut: "09:00", fin: "12:00" }), "de 09h00 à 12h00");
  assert.equal(D.timeSlotLabel({ debut: "09:00" }), "à partir de 09h00");
  assert.equal(D.timeSlotLabel({ fin: "12:00" }), "avant 12h00");
  assert.equal(D.timeSlotLabel({}), "toute la journée");
  assert.equal(D.defaultEndTime("22:30"), "23:30");
});

test("dates are computed in local time", () => {
  assert.equal(D.addDays("2026-10-31", 1), "2026-11-01");
  assert.equal(D.mondayOf("2026-11-01"), "2026-10-26");
});

test("a vehicle blocked several days is available on each of them", () => {
  const d = demande({ date: "2026-11-02", dateFin: "2026-11-04" });
  assert.ok(D.isAvailableOn(d, "2026-11-03"));
  assert.ok(!D.isAvailableOn(d, "2026-11-05"));
  assert.ok(D.isAvailableOn(demande({ dateFin: "" }), "2026-11-02"));
  assert.equal(D.availabilityLabel(d), "du lundi 2 novembre au mercredi 4 novembre");
  assert.equal(D.availabilityLabel(demande({})), "le lundi 2 novembre 2026");
});

test("fleet labels and sites", () => {
  assert.equal(D.fleetLabel({ modele: "Maxus", cubage: 20 }), "Maxus – 20 m³");
  assert.equal(D.fleetIndex(D.DEFAULT_FLEET, { modele: "Maxus", cubage: "20" }), D.DEFAULT_FLEET.findIndex((f) => f.modele === "Maxus" && f.cubage === 20));
  assert.deepEqual(D.normalizeSites(["Paris-Saint-Cloud", "Paris-Centre", { nom: "Aulnay", adresse: "x" }]),
    [{ nom: "Saint-Cloud", adresse: "" }, { nom: "Paris-Centre", adresse: "" }, { nom: "Aulnay", adresse: "x" }]);
});

test("the fleet is picked by model, then by cubage, with the year only when needed", () => {
  const bases = D.fleetBases(D.DEFAULT_FLEET);
  assert.ok(bases.includes("Opel Movano") && bases.includes("Toyota ProAce") && !bases.some((b) => /\d{4}$/.test(b)));
  assert.deepEqual(D.fleetVariants(D.DEFAULT_FLEET, "Toyota ProAce").map((v) => v.label), ["17 m³"]);
  assert.deepEqual(D.fleetVariants(D.DEFAULT_FLEET, "Maxus").map((v) => v.label), ["12 m³", "20 m³"]);
  assert.deepEqual(D.fleetVariants(D.DEFAULT_FLEET, "Opel Vivaro").map((v) => v.label), ["5 m³ · 2023", "5 m³ · 2025"]);
  const vivaro2025 = D.fleetVariants(D.DEFAULT_FLEET, "Opel Vivaro")[1];
  assert.equal(D.DEFAULT_FLEET[vivaro2025.index].modele, "Opel Vivaro 2025");
});

test("photos are shared by every van of the same model", () => {
  assert.equal(D.modelKey({ modele: "Opel Movano 2023", cubage: 12 }), "OPELMOVANO202312");
  assert.equal(D.modelKey({ modele: "" }), "");
  const list = [{ modele: "Maxus", cubage: 20 }, { modele: "Maxus", cubage: "20" }, { modele: "Maxus", cubage: 12 }, { modele: "" }];
  assert.deepEqual(D.uniqueModels(list).map(D.fleetLabel), ["Maxus – 20 m³", "Maxus – 12 m³"]);
});

test("missingFields checks the availability window", () => {
  assert.deepEqual(D.missingFields(demande({})), []);
  assert.deepEqual(D.missingFields(demande({ site: "", adresse: "" })), ["le site"]);
  assert.deepEqual(D.missingFields(demande({ dateFin: "2026-11-01" })), ["une date de fin après la date de début"]);
  assert.deepEqual(D.missingFields({}), ["l'immatriculation", "la date de disponibilité", "le site", "le prestataire"]);
});

test("statusTimestamps keeps the first sent and confirmed dates", () => {
  const first = D.statusTimestamps(null, "envoyee", "T1");
  assert.deepEqual(first, { sentAt: "T1", confirmedAt: null, doneAt: null });
  const done = D.statusTimestamps(first, "realisee", "T2");
  assert.deepEqual(done, { sentAt: "T1", confirmedAt: "T2", doneAt: "T2" });
  assert.equal(D.statusTimestamps(done, "envoyee", "T3").doneAt, null);
});

test("dayListMessage lists the day's vehicles by site with the site address", () => {
  const list = [
    demande({ plaque: "AA-111-AA", debut: "14:00", fin: "" }),
    demande({ plaque: "BB-222-BB", site: "Saint-Cloud" }),
    demande({ plaque: "CC-333-CC", debut: "08:00", fin: "10:00", date: "2026-11-01", dateFin: "2026-11-03" }),
    demande({ plaque: "DD-444-DD", statut: "annulee" }),
    demande({ plaque: "EE-555-EE", date: "2026-11-03" }),
  ];
  const text = D.dayListMessage(list, { date: "2026-11-02", provider: "ALLO pare-brise 78", sites: SITES });
  assert.match(text, /^\*Véhicules à faire – lundi 2 novembre\*\n3 véhicules pour ALLO pare-brise 78 :/);
  assert.match(text, /\*Saint-Cloud\* – 1 quai X, Saint-Cloud\n• \*BB-222-BB\* – Opel Movano 2023 – 12 m³ – de 09h00 à 12h00/);
  assert.ok(text.indexOf("*Saint-Cloud*") < text.indexOf("*La Défense*"));
  assert.ok(text.indexOf("CC-333-CC") < text.indexOf("AA-111-AA"), "sorted by start time inside a site");
  assert.match(text, /CC-333-CC.*dispo jusqu'au mar\. 3 nov\./);
  assert.doesNotMatch(text, /DD-444-DD|EE-555-EE/);
  assert.equal(D.dayListMessage([], { date: "2026-11-02", sites: SITES }), "Aucun véhicule prévu le lundi 2 novembre.");
});

test("requestMessage describes the vehicle, window and photos", () => {
  const text = D.requestMessage(demande({ dateFin: "2026-11-03", adresse: "Niveau -2" }), 2);
  assert.match(text, /Véhicule : Opel Movano 2023 – 12 m³/);
  assert.match(text, /Disponible du lundi 2 novembre au mardi 3 novembre, de 09h00 à 12h00/);
  assert.match(text, /Site : La Défense – Niveau -2/);
  assert.match(text, /Photos du pare-brise ci-jointes\./);
  assert.doesNotMatch(D.requestMessage(demande({ service: "lavage" }), 0), /pare-brise/);
});

test("requestMessage groups several washes in one message", () => {
  const text = D.requestMessage(demande({ service: "lavage", notes: "Clés à l'accueil" }), 0,
    [demande({ plaque: "EF-456-GH", modele: "Maxus", cubage: 20 }), demande({ plaque: "IJ-789-KL", modele: "", cubage: null })]);
  assert.match(text, /^\*Demande lavage complet – 3 véhicules\*\nDisponibles le lundi 2 novembre 2026, de 09h00 à 12h00\nSite : La Défense\n\n/);
  assert.match(text, /• \*AB-123-CD\* – Opel Movano 2023 – 12 m³\n• \*EF-456-GH\* – Maxus – 20 m³\n• \*IJ-789-KL\* – modèle à préciser/);
  assert.match(text, /Remarque : Clés à l'accueil\n\nMerci de confirmer le passage pour chaque véhicule\.$/);
  const mixed = D.requestMessage(demande({ service: "lavage" }), 0, [demande({ plaque: "EF-456-GH", debut: "14:00", fin: "16:00" })]);
  assert.match(mixed, /Disponibles le lundi 2 novembre 2026\n/);
  assert.match(mixed, /EF-456-GH\* – Opel Movano 2023 – 12 m³ – de 14h00 à 16h00/);
  assert.deepEqual(D.duplicatePlates(["AB-123-CD", "ab123cd", "EF-456-GH", ""]), ["ab123cd"]);
});

test("whatsappLink converts French numbers and encodes text", () => {
  assert.equal(D.whatsappLink("a b", "06 12 34 56 78"), "https://wa.me/33612345678?text=a%20b");
  assert.equal(D.whatsappLink("x", "+33 6 12 34 56 78"), "https://wa.me/33612345678?text=x");
  assert.equal(D.whatsappLink("x", ""), "https://wa.me/?text=x");
  assert.equal(D.whatsappLink("a b", "06 12 34 56 78", "app"), "whatsapp://send?phone=33612345678&text=a%20b");
  assert.equal(D.whatsappLink("x", "", "app"), "whatsapp://send?text=x");
  assert.equal(D.whatsappLink("x", "", "web"), "https://web.whatsapp.com/send?text=x");
});

test("the photo sheet stays close to a square so WhatsApp keeps each photo large", () => {
  const groups = [{ label: "Master", ratios: [4 / 3, 4 / 3, 4 / 3] }];
  const layout = D.photoSheetLayout(groups, D.squareSheetOptions(groups, { width: 2048, pad: 20, gap: 12, header: 72 }));
  const rows = new Set(layout.tiles.map((t) => t.y)).size;
  assert.equal(rows, 2, "3 photos on 2 rows, not one strip");
  assert.ok(layout.height / layout.width > 0.7 && layout.height / layout.width < 1.3);
  assert.ok(Math.min(...layout.tiles.map((t) => t.width)) > 900, "each photo keeps about half the width");
});

test("two photos go one above the other, where WhatsApp keeps them largest", () => {
  const groups = [{ label: "Master", ratios: [4 / 3, 4 / 3] }];
  const layout = D.photoSheetLayout(groups, D.squareSheetOptions(groups, { width: 2048, pad: 20, gap: 12, header: 72 }));
  assert.equal(new Set(layout.tiles.map((t) => t.y)).size, 2);
});

test("photoSheetLayout keeps proportions, fills rows and never overlaps", () => {
  const layout = D.photoSheetLayout([{ label: "Master", ratios: [4 / 3, 3 / 4, 4 / 3] }, { label: "Maxus", ratios: [16 / 9] }]);
  assert.equal(layout.headers.length, 2);
  assert.equal(layout.tiles.length, 4);
  layout.tiles.forEach((t) => {
    assert.ok(t.x >= 0 && t.x + t.width <= layout.width && t.y + t.height <= layout.height);
    const ratio = [[4 / 3, 3 / 4, 4 / 3], [16 / 9]][t.group][t.index];
    assert.ok(Math.abs(t.width / t.height - ratio) < 0.02, "no crop");
  });
  const sorted = [...layout.tiles].sort((a, b) => a.y - b.y || a.x - b.x);
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1], b = sorted[i];
    assert.ok(b.y >= a.y + a.height || b.x >= a.x + a.width, "no overlap");
  }
  assert.ok(layout.headers[1].y > Math.max(...layout.tiles.filter((t) => t.group === 0).map((t) => t.y + t.height)));
});

test("monthlyReport counts requested, done, cancelled, overdue and upcoming", () => {
  const list = [
    demande({ date: "2026-10-05", statut: "realisee" }),
    demande({ date: "2026-10-06", statut: "annulee" }),
    demande({ date: "2026-10-07", statut: "envoyee" }),
    demande({ date: "2026-10-18", dateFin: "2026-10-22", statut: "confirmee", site: "" }),
    demande({ date: "2026-11-02" }),
  ];
  const r = D.monthlyReport(list, { month: "2026-10", provider: "", todayIso: "2026-10-20" });
  assert.deepEqual(r.total, { requested: 4, done: 1, cancelled: 1, overdue: 1, upcoming: 1, amountHT: 0, flat: 0, unpriced: 1 });
  assert.deepEqual(r.bySite.map(([k]) => k).sort(), ["La Défense", D.NO_SITE].sort());
});

test("monthlyReport adds up the HT price of done jobs; a tailgate without price is the monthly flat fee", () => {
  const list = [
    demande({ date: "2026-10-05", statut: "realisee", service: "lavage", prixHT: 37 }),
    demande({ date: "2026-10-06", statut: "realisee", service: "lavage", prixHT: 37 }),
    demande({ date: "2026-10-07", statut: "realisee", service: "pare-brise", prixHT: 360 }),
    demande({ date: "2026-10-08", statut: "realisee", service: "lavage", prixHT: null }),
    demande({ date: "2026-10-09", statut: "realisee", service: "hayon", prixHT: null }),
    demande({ date: "2026-10-10", statut: "envoyee", service: "lavage", prixHT: 37 }),
  ];
  const r = D.monthlyReport(list, { month: "2026-10", provider: "", todayIso: "2026-10-20" });
  assert.equal(r.total.amountHT, 434);
  assert.equal(r.total.flat, 1);
  assert.equal(r.total.unpriced, 1);
  const lines = D.invoiceLines(r.rows.filter((d) => d.statut === "realisee"));
  assert.deepEqual(lines[0], { label: D.jobLabel({ service: "pare-brise" }), unit: 360, flat: false, count: 1, total: 360 });
  assert.deepEqual(lines[1], { label: "Lavage complet", unit: 37, flat: false, count: 2, total: 74 });
  assert.ok(lines.some((l) => l.flat && l.count === 1));
  assert.ok(lines.some((l) => l.unit === null && !l.flat && l.count === 1));
});

test("CSV and TSV exports escape separators", () => {
  assert.equal(D.toCsv([["a;b", 'c"d', "e"]]), '﻿"a;b";"c""d";e');
  assert.equal(D.toTsv([["a\tb", "c\nd"]]), "a b\tc d");
  assert.equal(D.exportRow(demande({})).length, D.EXPORT_HEADER.length);
});

test("matchesSearch ignores dashes, spaces and case", () => {
  assert.ok(D.matchesSearch(["AB-123-CD", "Peugeot"], "ab123"));
  assert.ok(D.matchesSearch(["AB-123-CD"], ""));
  assert.ok(!D.matchesSearch(["AB-123-CD"], "zz"));
});

test("providerId turns a provider name into a stable id", () => {
  assert.equal(D.providerId("ALLO pare-brise 78"), "allo-pare-brise-78");
  assert.equal(D.providerId("  Du sol au toit "), "du-sol-au-toit");
  assert.equal(D.providerId("Lavage Éclair"), "lavage-eclair");
  assert.equal(D.providerId(""), "");
});

test("priceFor picks the most specific price line, in HT", () => {
  const prices = [
    { service: "pare-brise", cubageMin: 3, cubageMax: 6, prixHT: 266.67 },
    { service: "pare-brise", cubageMin: 12, cubageMax: 20, prixHT: 300 },
    { service: "lavage", prixHT: 37 },
  ];
  assert.equal(D.priceFor(prices, demande({ cubage: 12 })), 300);
  assert.equal(D.priceFor(prices, demande({ cubage: 3 })), 266.67);
  assert.equal(D.priceFor(prices, demande({ cubage: 9 })), null);
  assert.equal(D.priceFor(prices, demande({ service: "lavage", cubage: 20 })), 37);
  assert.equal(D.priceFor([...prices, { service: "lavage", cubageMin: 12, prixHT: 45 }], demande({ service: "lavage", cubage: 20 })), 45);
  assert.equal(D.priceFor([], demande()), null);
  assert.equal(D.withVat(266.67), 320);
  assert.equal(D.priceLineLabel(prices[1]), "Pare-brise · 12 à 20 m³");
});

test("providerFields freezes the price until provider, service or cubage changes", () => {
  const prices = { "allo-pare-brise-78": [{ service: "pare-brise", prixHT: 300 }] };
  const pricesOf = (id) => prices[id] || [];
  const first = D.providerFields(demande(), null, pricesOf);
  assert.deepEqual(first, { prestataireId: "allo-pare-brise-78", prixHT: 300 });
  prices["allo-pare-brise-78"] = [{ service: "pare-brise", prixHT: 999 }];
  assert.equal(D.providerFields(demande(), { ...demande(), ...first }, pricesOf).prixHT, 300);
  assert.equal(D.providerFields(demande({ cubage: 20 }), { ...demande(), ...first }, pricesOf).prixHT, 999);
  assert.deepEqual(D.providerFields(demande({ prestataire: "Khalid" }), { ...demande(), ...first }, pricesOf), { prestataireId: "khalid", prixHT: null });
});

test("accessMigration links old requests to their provider once", () => {
  const pricesOf = () => [{ service: "pare-brise", prixHT: 300 }];
  const rows = [
    { id: "a", ...demande() },
    { id: "b", ...demande(), prestataireId: "allo-pare-brise-78", prixHT: 280 },
    { id: "c", ...demande(), prestataire: "" },
  ];
  assert.deepEqual(D.accessMigration(rows, pricesOf), [{ id: "a", prestataireId: "allo-pare-brise-78", prixHT: 300 }]);
  const unpriced = [{ id: "d", ...demande(), prestataireId: "allo-pare-brise-78", prixHT: null }];
  assert.deepEqual(D.accessMigration(unpriced, () => []), [], "no price yet: nothing to do");
  assert.deepEqual(D.accessMigration(unpriced, pricesOf), [{ id: "d", prestataireId: "allo-pare-brise-78", prixHT: 300 }], "price entered later fills it");
});

test("accounts are keyed by lower-case e-mail", () => {
  assert.equal(D.emailKey("  Khalid@Exemple.FR "), "khalid@exemple.fr");
  assert.ok(D.isEmail("a@b.fr"));
  assert.ok(!D.isEmail("pas un mail"));
  assert.equal(D.roleOf("prestataire").id, "prestataire");
  assert.equal(D.roleOf("chef"), null);
});

test("the provider validates new requests, then sees accepted ones each day the vehicle is on site", () => {
  const rows = [
    { id: "a", ...demande({ date: "2026-11-04", statut: "a_envoyer" }) },
    { id: "b", ...demande({ date: "2026-11-05" }) },
    { id: "c", ...demande({ date: "2026-11-02", dateFin: "2026-11-04", statut: "confirmee" }) },
    { id: "g", ...demande({ date: "2026-11-06", retour: { etat: "confirme" } }) },
    { id: "h", ...demande({ date: "2026-10-30", statut: "confirmee" }) },
    { id: "d", ...demande({ date: "2026-11-01", retour: { etat: "fait", at: "2026-11-02T10:00:00Z" } }) },
    { id: "e", ...demande({ statut: "annulee" }) },
    { id: "f", ...demande({ date: "2026-10-20", statut: "realisee", doneAt: "2026-10-21T09:00:00Z" }) },
  ];
  const lists = D.providerLists(rows, "2026-11-03");
  assert.deepEqual(lists.validate.map((d) => d.id), ["a", "b"], "shown as soon as saved, even before the WhatsApp message");
  assert.deepEqual(lists.today.map((d) => d.id), ["h", "c"], "on site today, and late ones");
  assert.deepEqual(lists.upcoming.map((d) => d.id), ["g"]);
  assert.deepEqual(lists.done.map((d) => d.id), ["d", "f"]);
  assert.ok(D.isLate(rows[4], "2026-11-03"));
  assert.ok(!D.isLate(rows[2], "2026-11-03"));
  assert.deepEqual(D.providerCounts(rows, "2026-11-03"), { month: 1, year: 2 });
});

test("a provider answer closes or confirms the request once", () => {
  assert.equal(D.statusFromAnswer(demande({ retour: { etat: "fait" } })), "realisee");
  assert.equal(D.statusFromAnswer(demande({ retour: { etat: "fait", applique: true } })), null);
  assert.equal(D.statusFromAnswer(demande({ statut: "realisee", retour: { etat: "fait" } })), null);
  assert.equal(D.statusFromAnswer(demande({ retour: { etat: "confirme" } })), "confirmee");
  assert.equal(D.statusFromAnswer(demande({ statut: "confirmee", retour: { etat: "confirme" } })), null);
  assert.equal(D.statusFromAnswer(demande({ retour: { etat: "absent" } })), "annulee");
  assert.equal(D.statusFromAnswer(demande()), null);
});

test("unseen answers come newest first and read as a sentence", () => {
  const rows = [
    { id: "a", ...demande({ retour: { etat: "fait", at: "2026-11-03T08:00:00Z" } }) },
    { id: "b", ...demande({ retour: { etat: "autre-date", date: "2026-11-06", debut: "14:00", at: "2026-11-03T09:00:00Z" } }) },
    { id: "c", ...demande({ retour: { etat: "absent", at: "2026-11-03T10:00:00Z", vu: true } }) },
  ];
  assert.deepEqual(D.unseenAnswers(rows).map((d) => d.id), ["b", "a"]);
  assert.equal(D.answerSummary(rows[1].retour), "Autre date proposée : ven. 6 nov. à 14h00");
  assert.equal(D.answerSummary({ etat: "absent", note: "pas sur le parking" }), "Véhicule absent – pas sur le parking");
});

test("windshields go only to the providers ticked Pare-brise, ALLO by default", () => {
  // ALLO never ticked nor unticked: keeps windshields, with or without a provider document.
  assert.deepEqual(D.servicesFor(null, "ALLO pare-brise 78"), ["pare-brise", "lavage"]);
  assert.deepEqual(D.servicesFor({ nom: "ALLO pare-brise 78", interventions: false }), ["pare-brise", "lavage"]);
  assert.equal(D.offers({ nom: "ALLO pare-brise 78" }, "pareBrise"), true);
  // Every other provider gets no windshield unless ticked.
  assert.deepEqual(D.servicesFor({ nom: "DHOLLIANDA", hayon: true }), ["hayon"]);
  assert.deepEqual(D.servicesFor(null, "Khalid"), ["lavage"]);
  assert.deepEqual(D.servicesFor({ nom: "Khalid", pareBrise: true }), ["pare-brise", "lavage"]);
  // Unticking ALLO is respected.
  assert.deepEqual(D.servicesFor({ nom: "ALLO pare-brise 78", pareBrise: false }), ["lavage"]);
});

test("washes go only to the providers ticked Lavage, never to a tailgate-only provider by default", () => {
  // Never ticked nor unticked: every washer keeps washes, a tailgate provider (DHOLLIANDA) does not.
  assert.deepEqual(D.servicesFor(null, "Khalid"), ["lavage"]);
  assert.equal(D.offers({ nom: "Du sol au toit" }, "lavage"), true);
  assert.equal(D.offers({ nom: "DHOLLIANDA", hayon: true }, "lavage"), false);
  // The box always wins once used.
  assert.deepEqual(D.servicesFor({ nom: "Khalid", lavage: false, interventions: true }), ["intervention"]);
  assert.deepEqual(D.servicesFor({ nom: "DHOLLIANDA", hayon: true, lavage: true }), ["lavage", "hayon"]);
  assert.deepEqual(D.servicesFor({ nom: "ALLO pare-brise 78", lavage: false }), ["pare-brise"]);
  // Nothing ticked at all: nothing offered.
  assert.deepEqual(D.servicesFor({ nom: "X", lavage: false }), []);
});

test("interventions are offered only by the providers who do them, and say what to do", () => {
  assert.deepEqual(D.servicesFor(null), ["lavage"]);
  assert.deepEqual(D.servicesFor({ interventions: false }), ["lavage"]);
  assert.deepEqual(D.servicesFor({ interventions: true }), ["lavage", "intervention"]);
  assert.deepEqual(D.servicesFor({ hayon: true, lavage: true }), ["lavage", "hayon"]);
  const job = demande({ service: "intervention", tache: "" });
  assert.ok(D.missingFields(job).includes("ce qu'il faut faire"));
  const ready = { ...job, tache: "AdBlue" };
  assert.deepEqual(D.missingFields(ready), []);
  assert.match(D.requestMessage(ready, 0), /Demande intervention véhicule/);
  assert.match(D.requestMessage(ready, 0), /À faire : \*AdBlue\*/);
  assert.match(D.requestMessage(ready, 0, [{ ...ready, plaque: "ZZ-999-ZZ" }]), /À faire : \*AdBlue\*/);
});

test("the same job for the same vehicle on an overlapping day is caught as a duplicate", () => {
  const rows = [
    { id: "a", ...demande({ plaque: "AB-123-CD", service: "lavage", date: "2026-11-05", dateFin: "2026-11-07" }) },
    { id: "b", ...demande({ plaque: "EF-456-GH", service: "lavage", date: "2026-11-05", statut: "annulee" }) },
    { id: "c", ...demande({ plaque: "IJ-789-KL", service: "intervention", tache: "AdBlue", date: "2026-11-05" }) },
  ];
  const ask = (fields) => D.existingDuplicate({ ...demande(), ...fields }, rows)?.id || null;
  assert.equal(ask({ plaque: "ab123cd", service: "lavage", date: "2026-11-06" }), "a", "same plate, same service, inside the window");
  assert.equal(ask({ plaque: "AB-123-CD", service: "pare-brise", date: "2026-11-06" }), null, "another service is fine");
  assert.equal(ask({ plaque: "AB-123-CD", service: "lavage", date: "2026-11-08" }), null, "another day is fine");
  assert.equal(ask({ plaque: "EF-456-GH", service: "lavage", date: "2026-11-05" }), null, "a cancelled request does not count");
  assert.equal(ask({ plaque: "IJ-789-KL", service: "intervention", tache: "adblue", date: "2026-11-05" }), "c");
  assert.equal(ask({ plaque: "IJ-789-KL", service: "intervention", tache: "Ampoule", date: "2026-11-05" }), null, "another task is fine");
  assert.equal(D.existingDuplicate({ ...demande(), plaque: "AB-123-CD", service: "lavage", date: "2026-11-06" }, rows, ["a"]), null, "the request being edited is ignored");
});

test("parseSiteList reads a pasted spreadsheet with multi-line quoted addresses", () => {
  const text = 'Aulnay \n"Parking City-Drop\nSecteur numéro 2\n93606 Aulnay-sous-Bois"\n\nParis - La Défense\t"Rue des Hautes Pâtures\nRue des Peupliers\n92000 Nanterre"\n\nBordeaux - Ouest\t"Entre le 2 - 9 Avenue Maurice Lévy\n\n33700 Merignac"';
  assert.deepEqual(D.parseSiteList(text), [
    { nom: "Aulnay", adresse: "Parking City-Drop, Secteur numéro 2, 93606 Aulnay-sous-Bois" },
    { nom: "Paris - La Défense", adresse: "Rue des Hautes Pâtures, Rue des Peupliers, 92000 Nanterre" },
    { nom: "Bordeaux - Ouest", adresse: "Entre le 2 - 9 Avenue Maurice Lévy, 33700 Merignac" },
  ]);
  assert.deepEqual(D.parseSiteList("Meaux\tRue Georges Claude, 77100 Meaux"), [{ nom: "Meaux", adresse: "Rue Georges Claude, 77100 Meaux" }]);
});

test("mergeSites keeps existing names, fills addresses and adds new sites once", () => {
  const existing = [{ nom: "La Défense", adresse: "" }, { nom: "Paris-Centre", adresse: "old" }, { nom: "Aulnay", adresse: "" }];
  const { sites, added, updated } = D.mergeSites(existing, [
    { nom: "Paris - La Défense", adresse: "92000 Nanterre" },
    { nom: "Paris - Centre", adresse: "75007 Paris" },
    { nom: "Aulnay", adresse: "93606 Aulnay" },
    { nom: "Paris - Aulnay", adresse: "93606 Aulnay" },
    { nom: "Montpellier - Sud", adresse: "34470 Pérols" },
    { nom: "Montpellier - Nord", adresse: "34170 Castelnau" },
  ]);
  assert.deepEqual(sites.map((s) => s.nom), ["La Défense", "Paris-Centre", "Aulnay", "Montpellier - Sud", "Montpellier - Nord"]);
  assert.equal(sites[0].adresse, "92000 Nanterre");
  assert.equal(added, 2); assert.equal(updated, 3);
});

test("a mail request gets its provider, model, site and price from the app", () => {
  const mail = { id: "mail-1", source: "mail", plaque: "GS-487-PR", service: "lavage", garageMail: "Du sol au toit 78&92", date: "2026-11-12" };
  const ctx = {
    demandes: [mail, demande({ id: "old", plaque: "GS487PR", site: "Coignières", adresse: "", date: "2026-10-01" }), demande({ id: "older", plaque: "GS-487-PR", site: "Aulnay", date: "2026-09-01" })],
    vehicleOf: (p) => (D.plateKey(p) === "GS487PR" ? { modele: "Renault Master 2025", cubage: 20 } : null),
    providerNames: ["ALLO pare-brise 78", "Du sol au toit", "Khalid"],
    pricesOf: (id) => (id === "du-sol-au-toit" ? [{ service: "lavage", prixHT: 37 }] : []),
  };
  assert.deepEqual(D.mailCompletion(mail, ctx), { prestataire: "Du sol au toit", modele: "Renault Master 2025", cubage: 20, site: "Coignières", adresse: "", siteAuto: "plaque", prestataireId: "du-sol-au-toit", prixHT: 37 });
  const done = { ...mail, ...D.mailCompletion(mail, ctx) };
  assert.equal(D.mailCompletion(done, ctx), null, "nothing more to add once completed");
  assert.equal(D.mailCompletion(demande({}), ctx), null, "requests typed in the app are left alone");
});

test("the garage named in a mail is matched to a provider of the app", () => {
  const names = ["ASG BDX LAVAGE", "Khalid Lavage", "DSAT (du sol au toit)", "Lavage Rouag", "Allo Pare brise"];
  assert.equal(D.providerFromGarage("Du sol au toit 78&92", names), "DSAT (du sol au toit)");
  assert.equal(D.providerFromGarage("ALLO pare-brise 78", names), "Allo Pare brise");
  assert.equal(D.providerFromGarage("Khalid", names), "Khalid Lavage");
  assert.equal(D.providerFromGarage("Garage inconnu", names), "");
  assert.equal(D.providerFromGarage("Lavage", names), "", "a generic word alone matches nobody");
});

test("each City-Drop garage gives the provider and the site of a mail request", () => {
  const sites = [{ nom: "La Défense", adresse: "Rue des Hautes Pâtures, 92000 Nanterre" }, { nom: "Lille", adresse: "1 rue X, 59000 Lille" }, { nom: "Aulnay", adresse: "" }];
  const garages = [{ garage: "Du sol au toit", prestataire: "DSAT (du sol au toit)", site: "La Défense" }];
  const ctx = { demandes: [], vehicleOf: () => null, providerNames: ["DSAT (du sol au toit)", "Allo Pare brise"], pricesOf: () => [{ service: "lavage", prixHT: 42 }], garages, sites };
  const mail = (garageMail, over = {}) => ({ id: "m", source: "mail", plaque: "AA-111-AA", service: "lavage", statut: "envoyee", garageMail, ...over });
  // Same provider, two sites: never a second provider, the price stays the provider's.
  assert.deepEqual(D.mailCompletion(mail("Du sol au toit"), ctx),
    { prestataire: "DSAT (du sol au toit)", site: "La Défense", adresse: "Rue des Hautes Pâtures, 92000 Nanterre", siteAuto: "garage", prestataireId: "dsat-du-sol-au-toit", prixHT: 42 });
  const lille = D.mailCompletion(mail("Du Sol au Toit Lille"), ctx);
  assert.equal(lille.prestataire, "DSAT (du sol au toit)"); assert.equal(lille.site, "Lille"); assert.equal(lille.prixHT, 42);
  // A rule set later corrects a site the app guessed, while the request is open, never a site chosen by hand.
  const later = { ...ctx, garages: [...garages, { garage: "Du sol au toit Lille", prestataire: "DSAT (du sol au toit)", site: "Aulnay" }] };
  const guessed = mail("Du sol au toit Lille", { prestataire: "DSAT (du sol au toit)", prestataireId: "dsat-du-sol-au-toit", prixHT: 42, site: "Lille", adresse: "1 rue X, 59000 Lille", siteAuto: "garage" });
  assert.deepEqual(D.mailCompletion(guessed, later), { site: "Aulnay", adresse: "", siteAuto: "garage" });
  assert.equal(D.mailCompletion({ ...guessed, siteAuto: undefined }, later), null, "edited by the team");
  assert.equal(D.mailCompletion({ ...guessed, statut: "realisee" }, later), null, "a closed request stays as it was");
  assert.equal(D.mailCompletion({ ...guessed, site: "Aulnay", adresse: "" }, later), null);
  // Garage names are compared without case, accents or punctuation; unknown words name no site.
  assert.equal(D.garageRuleOf("DU SOL AU TOIT", garages).site, "La Défense");
  assert.equal(D.siteFromGarage("Du sol au toit 78&92", "DSAT (du sol au toit)", sites), null);
  assert.equal(D.siteFromGarage("Allo pare-brise La Défense", "Allo Pare brise", sites).nom, "La Défense");
});

test("the garages list shows every garage seen in mails and what is missing", () => {
  const sites = [{ nom: "La Défense", adresse: "" }, { nom: "Lille", adresse: "" }];
  const demandes = [{ source: "mail", garageMail: "Du sol au toit" }, { source: "mail", garageMail: "du sol au toit" }, { source: "mail", garageMail: "Du sol au toit Lille" }, { garageMail: "x" }];
  const rows = D.garageList(demandes, [{ garage: "Du Sol au Toit", prestataire: "DSAT", site: "La Défense" }], { providerNames: ["DSAT", "DSAT (du sol au toit)"], sites });
  assert.deepEqual(rows.map((r) => [r.garage, r.guessProvider, r.guessSite, r.count, r.missing]),
    [["Du Sol au Toit", "DSAT", "La Défense", 2, false], ["Du sol au toit Lille", "DSAT (du sol au toit)", "Lille", 1, false]]);
  const hayon = D.garageList([{ source: "mail", garageMail: "DHOLLIANDA", service: "hayon" }], [], { providerNames: ["DHOLLIANDA"], sites });
  assert.equal(hayon[0].missing, false, "a tailgate control needs no site");
  assert.equal(D.garageList([], [{ garage: "X", prestataire: "DSAT" }], { providerNames: ["DSAT"], sites })[0].missing, false, "saved without a site on purpose");
  assert.deepEqual(D.normalizeGarages([{ garage: " A " }, { garage: "a" }, { garage: "" }, null]), [{ garage: "A", prestataire: "", site: "" }]);
});

test("editing an imported request keeps what lets a later mail cancel it", () => {
  assert.deepEqual(D.mailMarkers({ source: "mail", mailId: "mail-X", garageMail: "DSAT", km: 1, plaque: "X", statut: "envoyee" }),
    { source: "mail", mailId: "mail-X", garageMail: "DSAT", km: 1 });
});

test("la réponse du prestataire clôt ou confirme la demande elle-même", () => {
  const at = "2026-11-19T10:00:00.000Z";
  const d = { statut: "envoyee", sentAt: "2026-11-18T08:00:00.000Z" };
  assert.deepEqual(D.answerPatch(d, { etat: "fait", par: "k" }, at), { retour: { etat: "fait", par: "k", at }, updatedAt: at, statut: "realisee", confirmedAt: at, doneAt: at });
  assert.deepEqual(D.answerPatch(d, { etat: "confirme", par: "k" }, at), { retour: { etat: "confirme", par: "k", at }, updatedAt: at, statut: "confirmee", confirmedAt: at });
  assert.deepEqual(D.answerPatch({ ...d, statut: "confirmee", confirmedAt: "x" }, { etat: "fait", par: "k" }, at), { retour: { etat: "fait", par: "k", at }, updatedAt: at, statut: "realisee", doneAt: at });
  assert.deepEqual(D.answerPatch(d, { etat: "absent", par: "k" }, at), { retour: { etat: "absent", par: "k", at }, updatedAt: at });
  assert.deepEqual(D.answerPatch({ ...d, statut: "annulee" }, { etat: "fait", par: "k" }, at), { retour: { etat: "fait", par: "k", at }, updatedAt: at });
});

test("washes are complete unless marked inside only, each with its own price", () => {
  const prices = [
    { service: "lavage", formule: "complet", cubageMin: null, cubageMax: null, prixHT: 42 },
    { service: "lavage", formule: "interieur", cubageMin: null, cubageMax: null, prixHT: 25 },
    { service: "pare-brise", cubageMin: null, cubageMax: null, prixHT: 300 },
  ];
  assert.equal(D.priceFor(prices, { service: "lavage", cubage: 20 }), 42);
  assert.equal(D.priceFor(prices, { service: "lavage", formule: "interieur", cubage: 20 }), 25);
  assert.equal(D.priceFor(prices, { service: "pare-brise", cubage: 20 }), 300);
  assert.equal(D.priceFor([{ service: "lavage", prixHT: 37 }], { service: "lavage", formule: "complet" }), 37, "an older wash line counts as complete");
  assert.equal(D.priceLineLabel(prices[1]), "Lavage intérieur · toutes tailles");
  assert.equal(D.jobLabel({ service: "pare-brise" }), "Pare-brise");
  assert.match(D.requestMessage({ service: "lavage", formule: "interieur", plaque: "AB-123-CD", date: "2026-11-12", dateFin: "2026-11-12" }), /\*Demande lavage intérieur\*/);
  const pricesOf = () => prices;
  const previous = { prestataireId: "khalid", service: "lavage", formule: "complet", cubage: 20, prixHT: 42 };
  assert.equal(D.providerFields({ prestataire: "Khalid", service: "lavage", formule: "interieur", cubage: 20 }, previous, pricesOf).prixHT, 25, "switching to inside re-prices");
});

// ---------- tailgate (hayon) controls ----------
const hayon = (over) => demande({ service: "hayon", prestataire: "DHOLLIANDA", ...over });
const TODAY = "2026-11-18";

test("hayon: next control is 180 days after the last one, from the sheet or a past booking", () => {
  const rows = D.hayonFollowUp([{ plaque: "AB-123-CD", dernierControle: "2026-06-01" }, { plaque: "EF-456-GH", dernierControle: "2026-01-10" }],
    [hayon({ id: "a", plaque: "EF-456-GH", date: "2026-11-10" })], TODAY);
  const ab = rows.find((r) => r.plaque === "AB-123-CD");
  assert.equal(ab.nextDue, "2026-11-28");
  assert.equal(ab.daysLeft, 10);
  assert.equal(ab.level, "bientot");
  const ef = rows.find((r) => r.plaque === "EF-456-GH");
  assert.equal(ef.lastControl, "2026-11-10"); // the booking whose day has passed counts as done
  assert.equal(ef.nextDue, "2027-05-09");
  assert.equal(ef.level, "ok");
  assert.equal(ef.lastRequest.id, "a");
});

test("hayon: levels: past due, 5 days or less (both red on screen), 30 days or less (orange)", () => {
  assert.equal(D.hayonLevel(-1), "depasse");
  assert.equal(D.hayonLevel(0), "urgent");
  assert.equal(D.hayonLevel(5), "urgent");
  assert.equal(D.hayonLevel(6), "bientot");
  assert.equal(D.hayonLevel(30), "bientot");
  assert.equal(D.hayonLevel(31), "ok");
  assert.equal(D.hayonLevel(null), "inconnu");
});

test("hayon: cancelled or not-done bookings do not count, upcoming ones show as booked, most urgent first", () => {
  const rows = D.hayonFollowUp([{ plaque: "AB-123-CD", dernierControle: "2026-05-01" }, { plaque: "EF-456-GH", dernierControle: "2026-06-01" }], [
    hayon({ id: "x", date: "2026-11-01", statut: "annulee" }),
    hayon({ id: "y", date: "2026-11-05", statut: "annulee", nonFait: true }),
    hayon({ id: "z", date: "2026-11-25" }),
  ], TODAY);
  assert.equal(rows[0].plaque, "AB-123-CD");
  assert.equal(rows[0].lastControl, "2026-05-01");
  assert.equal(rows[0].level, "depasse");
  assert.equal(rows[0].booked.id, "z");
  assert.equal(rows[0].notDone.id, "y");
});

test("hayon: only sent or confirmed controls whose day has passed are closed automatically", () => {
  assert.equal(D.hayonAutoClose(hayon({ date: "2026-11-17" }), TODAY), true);
  assert.equal(D.hayonAutoClose(hayon({ date: TODAY }), TODAY), false);
  assert.equal(D.hayonAutoClose(hayon({ date: "2026-11-17", statut: "a_envoyer" }), TODAY), false);
  assert.equal(D.hayonAutoClose(hayon({ date: "2026-11-17", statut: "annulee" }), TODAY), false);
  assert.equal(D.hayonAutoClose(demande({ date: "2026-11-17" }), TODAY), false);
});

test("hayon: a control counts as done once its slot is over, not before (19h30 by default)", () => {
  const today = hayon({ id: "t", date: "2026-11-26", debut: "08:30", fin: "19:30" });
  assert.equal(D.hayonDone(today, "2026-11-26T19:29"), false);
  assert.equal(D.hayonDone(today, "2026-11-26T19:30"), true);
  assert.equal(D.hayonAutoClose(today, "2026-11-26T20:00"), true);
  assert.equal(D.hayonDone({ ...today, statut: "annulee" }, "2026-11-27T08:00"), false);
  const before = D.hayonFollowUp([], [today], "2026-11-26T12:00");
  assert.equal(before[0].booked.id, "t");
  const after = D.hayonFollowUp([], [today], "2026-11-26T19:45");
  assert.equal(after[0].booked, null);
  assert.equal(after[0].lastControl, "2026-11-26");
  assert.equal(after[0].daysLeft, 180);
});

test("sans confirmation: on by default for the tailgate provider only, switchable in Réglages", () => {
  assert.equal(D.confirmsAlone({ nom: "DHOLLIANDA", hayon: true }), true);
  assert.equal(D.confirmsAlone({ nom: "DHOLLIANDA", hayon: true, sansConfirmation: false }), false);
  assert.equal(D.confirmsAlone({ nom: "Khalid", lavage: true }), false);
  assert.equal(D.confirmsAlone({ nom: "Nouveau", sansConfirmation: true }), true);
  assert.equal(D.confirmsAlone(undefined), false);
  const alone = { sansConfirmation: true }, asks = { lavage: true };
  const wash = demande({ service: "lavage", date: "2026-11-26", fin: "18:00" });
  assert.equal(D.autoConfirms(wash, alone), true);
  assert.equal(D.autoConfirms(wash, asks), false);
  assert.equal(D.autoConfirms({ ...wash, statut: "a_envoyer" }, alone), false);
  assert.equal(D.autoCloses({ ...wash, statut: "confirmee" }, "2026-11-26T18:00", alone), true);
  assert.equal(D.autoCloses({ ...wash, statut: "confirmee" }, "2026-11-26T17:59", alone), false);
  assert.equal(D.autoCloses({ ...wash, statut: "confirmee" }, "2026-11-27T08:00", asks), false);
});

test("hayon: warns when the same vehicle is booked twice within a week, or long before it is due", () => {
  const existing = [hayon({ id: "a", date: "2026-11-12" })];
  const [close] = D.hayonWarnings(hayon({ date: "2026-11-15" }), existing, [], TODAY);
  assert.match(close, /déjà posé pour AB-123-CD le .* à 3 jours/);
  assert.deepEqual(D.hayonWarnings(hayon({ id: "a", date: "2026-11-15" }), existing, [], TODAY, ["a"]), []);
  const [early] = D.hayonWarnings(hayon({ date: "2026-12-01" }), existing, [], TODAY);
  assert.match(early, /prochain n'est dû que le/);
  assert.deepEqual(D.hayonWarnings(hayon({ date: "2026-12-01" }), [], [{ plaque: "AB-123-CD", dernierControle: "2026-06-10" }], TODAY), []);
  assert.deepEqual(D.hayonWarnings(demande({ date: "2026-11-15" }), existing, [], TODAY), []);
  const rows = D.hayonFollowUp([], [...existing, hayon({ id: "b", date: "2026-11-15" })], TODAY);
  assert.equal(rows[0].tooSoon.gap, 3);
});

test("hayon: the provider's sheet is read line by line (plate + last control date)", () => {
  const list = D.parseHayonList("Immat\tDernier contrôle\nab-123-cd\t12/05/2026\tOK\nEF456GH  2026-04-03\nGH-789-IJ\n\nAB-123-CD\t01/02/2026");
  assert.deepEqual(list, [
    { plaque: "AB-123-CD", dernierControle: "2026-05-12" },
    { plaque: "EF-456-GH", dernierControle: "2026-04-03" },
    { plaque: "GH-789-IJ", dernierControle: "" },
  ]);
  assert.equal(D.dateInText("le 3/4/26"), "2026-04-03");
});

test("hayon: a whole row of Maëva's sheet gives the last control, not the registration date", () => {
  const sheet = "Immat\texploitant\tNuméro de série\tMec\tVéhicule\tMarque\tDate dernier contrôle\tProchain contrôle\tNb de jours\n" +
    "GW404LM\tCITYDROP\t\t18/04/2024\t*MOV - H\t\t01/12/2025\t01/06/2026\t-175\t\tGARAGE\n" +
    "GS775RV\tDRIVALIA\t\t\t\t\t02/12/2025\t02/06/2026\t-174\n" +
    "GG586MC\tCITYDROP\t22010126\t23/05/2022\tMOV - H ABN\t\t11/09/2026\t11/03/2027\t108\n" +
    "HJ844EV \u00a0\tCITYDROP\t\t17/02/2026\t\t\t24/09/2026\t24/03/2027\t121";
  assert.deepEqual(D.parseHayonList(sheet), [
    { plaque: "GW-404-LM", dernierControle: "2025-12-01" },
    { plaque: "GS-775-RV", dernierControle: "2025-12-02" },
    { plaque: "GG-586-MC", dernierControle: "2026-09-11" },
    { plaque: "HJ-844-EV", dernierControle: "2026-09-24" },
  ]);
});

test("hayon: a Metabase vehicle with a tailgate that is in no list shows up on its own, date unknown", () => {
  const mb = D.parseMetabase({ donnees: JSON.stringify({
    AB123CD: ["DAILY - H", "20HM3", "Saint-Cloud", "2026-11-21"], EF456GH: ["*MOV - H", "", "La Def", "2026-11-21"],
    GH789IJ: ["MOV - 12", "12M3", "Aulnay", "2026-11-21"], KL321MN: ["MOV - H", "20HM3", "Aulnay", "2026-11-21"] }) });
  assert.equal(D.metabaseHasHayon({ code: "MOV - HD", categorie: "12M3" }), false);
  const rows = D.hayonFollowUp([{ plaque: "KL-321-MN", dernierControle: "2026-10-01" }], [], TODAY, mb);
  assert.deepEqual(rows.map((r) => r.plaque), ["AB-123-CD", "EF-456-GH", "KL-321-MN"]);
  assert.equal(rows[0].level, "inconnu");
  assert.equal(rows[0].fromMetabase, true);
  assert.equal(rows[1].metabaseCode, "MOV - H");
  assert.equal(rows[2].fromMetabase, undefined); // already in the list: the list wins
  assert.equal(D.hayonFollowUp([], [], TODAY).length, 0); // without Metabase, nothing added
});

test("hayon: only vans active or broken down in the fleet are followed; an inactive one leaves the list", () => {
  const mb = D.parseMetabase({ donnees: JSON.stringify({
    AB123CD: ["DAILY - H", "20HM3", "Rouen", "2026-11-25", "", "A"], EF456GH: ["MOV - H", "20HM3", "", "2026-11-25", "", "P"],
    GH789IJ: ["M20H-DVL", "20HM3", "", "2026-11-25", "", "I"], KL321MN: ["MOV - H", "20HM3", "", "2026-11-25", "", "I"],
    MN111OP: ["DAILY - H", "20HM3", "", "2026-11-25"] }) });
  const rows = D.hayonFollowUp([{ plaque: "KL-321-MN", dernierControle: "2026-10-01" }], [], TODAY, mb);
  const by = Object.fromEntries(rows.map((r) => [r.plaque, r]));
  assert.deepEqual(Object.keys(by).sort(), ["AB-123-CD", "EF-456-GH", "KL-321-MN", "MN-111-OP"]); // GH (inactif, pas dans la liste) : ignoré
  assert.equal(by["EF-456-GH"].enPanne, true);
  assert.equal(by["KL-321-MN"].horsFlotte, true); // dans la liste mais sorti de la flotte : signalé, pas effacé
  assert.equal(by["AB-123-CD"].horsFlotte, undefined);
});

test("hayon: a removed van stays out, even if Metabase still lists it with a tailgate; a new booking shows it again", () => {
  const mb = D.parseMetabase({ donnees: JSON.stringify({ AB123CD: ["MOV - H", "20HM3", "", "2026-11-25", "", "P"], EF456GH: ["DAILY - H", "20HM3", "", "2026-11-25", "", "A"] }) });
  const hayons = [{ plaque: "AB-123-CD", dernierControle: "", retire: true, retireLe: "2026-11-15" }, { plaque: "EF-456-GH", dernierControle: "2026-10-01", retire: true, retireLe: "2026-11-15" }];
  const old = { id: "o", service: "hayon", plaque: "AB-123-CD", date: "2026-10-01", statut: "realisee" };
  assert.deepEqual(D.hayonFollowUp(hayons, [old], TODAY, mb), []);
  const fresh = { id: "n", service: "hayon", plaque: "EF-456-GH", date: "2026-11-20", statut: "envoyee" };
  assert.deepEqual(D.hayonFollowUp(hayons, [old, fresh], TODAY, mb).map((r) => r.plaque), ["EF-456-GH"]);
});

test("hayon: a removed van that comes back with a booking keeps its last control date (GG-593-MC, 2026-11-26)", () => {
  const hayons = [{ plaque: "GG-593-MC", dernierControle: "2026-06-09", retire: true, retireLe: "2026-11-25" }];
  const rdv = { id: "r", service: "hayon", plaque: "GG-593-MC", date: "2026-11-30", statut: "confirmee" };
  const [row] = D.hayonFollowUp(hayons, [rdv], TODAY);
  assert.equal(row.lastControl, "2026-06-09");
  assert.equal(row.nextDue, "2026-12-06");
  assert.equal(row.booked.id, "r");
  assert.deepEqual(D.hayonFollowUp(hayons, [], TODAY), []); // sans RDV, il reste retiré
});

test("hayon: a new Metabase van without any date starts its 180 days today (auto), and shows it", () => {
  const mb = D.parseMetabase({ donnees: JSON.stringify({ AB123CD: ["DAILY - H", "20HM3", "", "2026-11-25", "", "A"], EF456GH: ["DAILY - H", "20HM3", "", "2026-11-25", "", "A"] }) });
  const rows = D.hayonFollowUp([{ plaque: "EF-456-GH", dernierControle: "2026-11-01", auto: true }], [], TODAY, mb);
  assert.deepEqual(D.hayonsToStart(rows, TODAY), [{ plaque: "AB-123-CD", dernierControle: TODAY, auto: true }]);
  assert.equal(rows.find((r) => r.plaque === "EF-456-GH").dateAuto, true);
  assert.equal(rows.find((r) => r.plaque === "EF-456-GH").daysLeft, 163);
});

test("recentWindowStart keeps 40 days (15 for the team), hayonWindowStart 240 days", () => {
  assert.equal(D.recentWindowStart("2026-11-19"), "2026-10-10");
  assert.equal(D.recentWindowStart("2026-01-05"), "2025-11-26");
  assert.equal(D.recentWindowStart("2026-11-19", D.TEAM_RECENT_DAYS), "2026-11-04");
  assert.equal(D.hayonWindowStart("2026-11-19"), "2026-03-24");
  assert.ok(D.HAYON_WINDOW_DAYS >= D.HAYON_CYCLE_DAYS + 30, "a vehicle due soon always has its last control loaded");
  assert.ok(D.recentWindowStart("2026-03-31") < D.monthStart("2026-03-31"), "the whole current month is always loaded");
});

test("olderPart only asks for what lies before the loaded window", () => {
  assert.equal(D.olderPart("2026-09-01", "2026-10-01", "2026-09-01"), null);
  assert.equal(D.olderPart("2026-10-12", null, "2026-09-01"), null);
  assert.deepEqual(D.olderPart("2026-08-01", "2026-09-01", "2026-09-01"), { from: "2026-08-01", to: "2026-09-01" });
  assert.deepEqual(D.olderPart("2026-08-20", "2026-09-10", "2026-09-01"), { from: "2026-08-20", to: "2026-09-01" });
  assert.deepEqual(D.olderPart(D.OLDEST_DAY, null, "2026-09-01"), { from: D.OLDEST_DAY, to: "2026-09-01" });
});

test("mergeSlices keeps one copy per request, the most recently changed", () => {
  const rows = D.mergeSlices([
    [{ id: "a", statut: "envoyee", updatedAt: "2026-11-01T10:00" }, { id: "b", statut: "realisee" }],
    [{ id: "a", statut: "realisee", updatedAt: "2026-11-02T10:00" }],
    [{ id: "a", statut: "confirmee", updatedAt: "2026-10-30T10:00" }, { id: "c" }],
  ]);
  assert.deepEqual(rows.map((r) => r.id).sort(), ["a", "b", "c"]);
  assert.equal(rows.find((r) => r.id === "a").statut, "realisee");
});

test("problème sur un véhicule: the report carries the request, the plate and who saw it", () => {
  const d = { id: "d1", plaque: "AB-123-CD", prestataireId: "allo" };
  const r = D.problemReport(d, { type: "pneu", texte: "  pneu avant gauche lisse " }, "allo@x.fr", "2026-11-18T10:00:00.000Z");
  assert.deepEqual(r, { demandeId: "d1", plaque: "AB-123-CD", prestataireId: "allo", type: "pneu", texte: "pneu avant gauche lisse", statut: "nouveau", at: "2026-11-18T10:00:00.000Z", par: "allo@x.fr" });
  assert.deepEqual(D.problemReport(d, { texte: "x", photos: ["k1", "k2", "k3", "k4"] }, "a", "t").photos, ["k1", "k2", "k3"], "3 photos at most");
  assert.equal("photos" in D.problemReport(d, { texte: "x", photos: [] }, "a", "t"), false);
  // Just words now (type "autre" by default), and the words are required.
  assert.equal(D.problemReport(d, { texte: "rayure" }, "a", "t").type, "autre");
  assert.match(D.problemReport(d, { texte: " " }, "a", "t").error, /quelques mots/);
  assert.match(D.problemReport(d, { type: "inconnu", texte: "x" }, "a", "t").error, /inconnu/);
  assert.equal(D.problemSummary({ type: "autre", texte: "rétro cassé" }), "rétro cassé");
  assert.equal(D.problemReport(d, { type: "choc", texte: "x".repeat(900) }, "a", "t").texte.length, D.PROBLEM_TEXT_MAX);
  assert.equal(D.problemSummary({ type: "voyant", texte: "moteur orange" }), "Voyant allumé – moteur orange");
  assert.equal(D.problemSummary({ type: "choc", texte: "" }), "Choc / carrosserie");
});

test("problème sur un véhicule: still reportable 7 days after the job is done", () => {
  assert.equal(D.canReportAfterDone("2026-11-12T10:00:00Z", "2026-11-19"), true);
  assert.equal(D.canReportAfterDone("2026-11-11", "2026-11-19"), false);
  assert.equal(D.canReportAfterDone("", "2026-11-19"), false);
});

test("problème sur un véhicule: open ones first, newest first; handled ones apart", () => {
  const list = [
    { id: "a", demandeId: "d1", plaque: "AB-123-CD", statut: "nouveau", at: "2026-11-17T08:00" },
    { id: "b", demandeId: "d2", plaque: "ab123cd", statut: "traite", at: "2026-11-16T08:00" },
    { id: "c", demandeId: "d1", plaque: "EF-456-GH", statut: "nouveau", at: "2026-11-18T08:00" },
  ];
  assert.deepEqual(D.openProblems(list).map((s) => s.id), ["c", "a"]);
  assert.deepEqual(D.handledProblems(list).map((s) => s.id), ["b"]);
  assert.deepEqual(D.problemsOfRequest(list, "d1").map((s) => s.id), ["c", "a"]);
  assert.deepEqual(D.problemsOfPlate(list, "AB 123 CD").map((s) => s.id), ["a", "b"]);
});

test("historique : seuls les champs vraiment changés sont notés, avec des libellés lisibles", () => {
  const before = { statut: "envoyee", prixHT: 300, date: "2026-11-20", notes: undefined };
  const changes = D.changesBetween(before, { statut: "realisee", prixHT: 320, date: "2026-11-20", notes: "" });
  assert.deepEqual(changes, [{ champ: "statut", avant: "envoyee", apres: "realisee" }, { champ: "prixHT", avant: 300, apres: 320 }]);
  const [line] = D.historyLines([{ action: "modification", par: "fabian@city-drop.com", at: "2026-11-18T09:05:00", changes }], null);
  assert.equal(line.when, "18/11/2026 à 09h05");
  assert.deepEqual(line.changes.map((c) => `${c.label}: ${c.avant} > ${c.apres}`), ["Statut: Envoyée > Réalisée", "Prix HT: 300 € HT > 320 € HT"]);
});

test("historique : une demande d'avant le suivi garde une ligne de création", () => {
  const lines = D.historyLines([{ action: "reponse", par: "contact@allo-pb.fr", at: { seconds: 1795000000 }, changes: D.answerChanges({ etat: "fait", note: "RAS" }) }],
    { createdAt: "2026-11-01T10:00:00Z", source: "mail" });
  assert.deepEqual(lines.map((l) => l.action), ["Réponse du prestataire", "Création"]);
  assert.equal(lines[0].changes[0].apres, "Fait");
  assert.equal(lines[1].who, "mail City-Drop");
});

test("the team app notices when the mail robot stops, errs or stops receiving mails", () => {
  const now = new Date("2026-11-18T12:00:00Z");
  const ago = (minutes) => new Date(now - minutes * 60000).toISOString();
  assert.equal(D.robotHealth(null, now).level, "off");
  assert.equal(D.robotHealth({ passage: ago(20), dernierMail: ago(60), erreur: "" }, now).level, "ok");
  const stopped = D.robotHealth({ passage: ago(3 * 60), dernierMail: ago(4 * 60), erreur: "" }, now);
  assert.equal(stopped.level, "alert");
  assert.match(stopped.text, /ne tourne plus depuis le 18\/11\/2026/);
  const failing = D.robotHealth({ passage: ago(10), erreur: "connexion refusée", erreurDepuis: ago(50) }, now);
  assert.equal(failing.level, "alert");
  assert.match(failing.text, /connexion refusée/);
  assert.equal(D.robotHealth({ passage: ago(10), dernierMail: ago(5 * 24 * 60), erreur: "" }, now).level, "warn");
  assert.equal(D.robotHealth({ passage: ago(10), dernierMail: ago(3 * 24 * 60), erreur: "" }, now).level, "ok");
  const unread = D.robotHealth({ passage: ago(10), dernierMail: ago(30), nonCompris: "Prise de rendez-vous XX", nonComprisLe: ago(30) }, now);
  assert.equal(unread.level, "warn");
  assert.match(unread.text, /saisis-la à la main/);
  assert.equal(D.robotHealth({ passage: ago(10), dernierMail: ago(30), nonCompris: "Prise de rendez-vous XX", nonComprisLe: ago(4 * 24 * 60) }, now).level, "ok");
});

test("agreed prices: filled once per provider, matched on its name, never twice", () => {
  const stored = new Map([["khalid-lavage", [{ service: "lavage", formule: "complet", cubageMin: null, cubageMax: null, prixHT: 40 }]]]);
  const pricesOf = (id) => stored.get(id) || [];
  const missing = D.missingKnownPrices(["ALLO pare-brise 78", "Khalid Lavage", "DSAT (du sol au toit)", "ASG BDX LAVAGE", "DHOLLIANDA", "Lavage Rouag"], pricesOf);
  assert.deepEqual(missing.map((m) => m.name), ["ALLO pare-brise 78", "Khalid Lavage", "DSAT (du sol au toit)", "ASG BDX LAVAGE"]);
  const allo = missing[0].add;
  assert.equal(D.priceFor(allo, { service: "pare-brise", cubage: 3 }), 320);
  assert.equal(D.priceFor(allo, { service: "pare-brise", cubage: 6 }), 320);
  assert.equal(D.priceFor(allo, { service: "pare-brise", cubage: 12 }), 360);
  assert.equal(D.priceFor(allo, { service: "pare-brise", cubage: 20 }), 360);
  assert.equal(D.priceFor(allo, { service: "lavage", formule: "complet", cubage: 20 }), 37);
  assert.equal(D.priceFor(allo, { service: "lavage", formule: "interieur", cubage: 20 }), 25);
  // Khalid already has a complete wash price: only the inside one is added, his own price is kept.
  assert.deepEqual(missing[1].add.map((l) => l.formule), ["interieur"]);
  assert.equal(D.priceFor(missing[2].add, { service: "lavage", formule: "complet", cubage: 12 }), 42);
  stored.set("allo-pare-brise-78", allo);
  assert.equal(D.missingKnownPrices(["ALLO pare-brise 78"], pricesOf).length, 0, "nothing left once filled");
});

test("plateLookup: today, next and last request of a plate", () => {
  const T = "2026-11-19";
  const list = [
    { id: "a", plaque: "AB-123-CD", modele: "Movano", cubage: "20", service: "lavage", date: "2026-11-10", statut: "realisee" },
    { id: "b", plaque: "AB-123-CD", service: "lavage", date: "2026-11-15", statut: "realisee" },
    { id: "c", plaque: "AB-123-CD", service: "lavage", date: "2026-11-17", statut: "annulee" },
    { id: "d", plaque: "AB123CD", service: "lavage", date: "2026-11-19", debut: "09:00", statut: "envoyee" },
    { id: "e", plaque: "AB-123-CD", service: "lavage", date: "2026-11-25", statut: "a_envoyer" },
    { id: "f", plaque: "AB-123-CD", service: "lavage", date: "2026-11-21", statut: "envoyee" },
    { id: "g", plaque: "XY-999-ZZ", service: "lavage", date: "2026-11-21", statut: "envoyee" },
  ];
  const r = D.plateLookup(list, "ab 123", T);
  assert.equal(r.plates.length, 1);
  const p = r.plates[0];
  assert.equal(p.plaque, "AB-123-CD");
  assert.deepEqual(p.today.map((d) => d.id), ["d"]);
  assert.equal(p.next.id, "f");
  assert.equal(p.moreUpcoming, 1);
  assert.equal(p.last.id, "b"); // the cancelled one of the 17th is left out
  assert.equal(p.vehicle.modele, "Movano");
});

test("plateLookup: needs 3 characters, exact plate first, multi-day request counts as today", () => {
  const T = "2026-11-19";
  assert.equal(D.plateLookup([{ plaque: "AB-123-CD", date: T }], "ab", T).plates.length, 0);
  const list = [
    { id: "1", plaque: "AB-123-CE", date: "2026-11-01" },
    { id: "2", plaque: "AB-123-CD", date: "2026-11-18", dateFin: "2026-11-20" },
  ];
  const r = D.plateLookup(list, "AB123C", T);
  assert.deepEqual(r.plates.map((p) => p.key), ["AB123CD", "AB123CE"]);
  assert.equal(D.plateLookup(list, "AB-123-CD", T).plates[0].today[0].id, "2");
  assert.equal(D.plateLookup(list, "AB-123-CD", T).plates[0].last, null);
});

test("isFullPlate: SIV and old FNI plates only", () => {
  assert.equal(D.isFullPlate("ab 123 cd"), true);
  assert.equal(D.isFullPlate("123 ABC 75"), true);
  assert.equal(D.isFullPlate("AB-123"), false);
});

test("trash keeps a request 20 days and counts the days left", () => {
  assert.equal(D.TRASH_DAYS, 20);
  assert.equal(D.trashPurgeDate("2026-11-19T10:00:00.000Z"), "2026-12-09T10:00:00.000Z");
  assert.equal(D.trashDaysLeft("2026-11-19T10:00:00.000Z", "2026-11-19T10:00:00.000Z"), 20);
  assert.equal(D.trashDaysLeft("2026-11-19T10:00:00.000Z", "2026-11-19T18:00:00.000Z"), 20);
  assert.equal(D.trashDaysLeft("2026-11-19T10:00:00.000Z", "2026-12-06T12:00:00.000Z"), 3);
  assert.equal(D.trashDaysLeft("2026-11-19T10:00:00.000Z", "2026-12-08T11:00:00.000Z"), 1);
  assert.equal(D.trashDaysLeft("2026-11-19T10:00:00.000Z", "2026-12-09T10:00:00.000Z"), 0);
  assert.equal(D.trashDaysLeft("2026-11-19T10:00:00.000Z", "2027-01-01T00:00:00.000Z"), 0);
});

test("groupTrash joins the vehicles of a grouped request and puts the latest deletion first", () => {
  const row = (id, groupe, supprimeLe, supprimePar = "a@x.fr") => ({ id, demande: { plaque: id, groupe }, supprimeLe, supprimePar });
  const groups = D.groupTrash([
    row("A", "", "2026-11-10T08:00:00.000Z"),
    row("B", "g1", "2026-11-12T08:00:00.000Z", "b@x.fr"),
    row("C", "g1", "2026-11-12T08:00:05.000Z", "b@x.fr"),
    row("D", undefined, "2026-11-15T08:00:00.000Z"),
    row("E", "", "2026-11-11T08:00:00.000Z"),
  ]);
  assert.deepEqual(groups.map((g) => g.ids), [["D"], ["B", "C"], ["E"], ["A"]]);
  assert.equal(groups[1].supprimeLe, "2026-11-12T08:00:05.000Z");
  assert.equal(groups[1].supprimePar, "b@x.fr");
  assert.equal(groups[1].rows.length, 2);
  assert.deepEqual(D.groupTrash([]), []);
});

test("alertes : qui les reçoit, par compte et par prestataire", () => {
  const now = new Date("2026-11-19T12:00:00Z");
  const devices = [
    { email: "Khalid@x.fr", appareil: "iPhone", updatedAt: "2026-11-19T08:00:00Z" },
    { email: "khalid@x.fr", appareil: "PC Windows", updatedAt: "2026-10-02T08:00:00Z" },
    { email: "roag@x.fr", appareil: "Android", updatedAt: "2026-08-01T08:00:00Z" },
  ];
  assert.equal(D.alertStatus(null, "khalid@x.fr"), null, "liste illisible : rien affiché");
  const k = D.alertStatus(devices, "KHALID@x.fr", now);
  assert.equal(k.level, "on");
  assert.equal(k.text, "Alertes actives · iPhone, PC Windows");
  assert.equal(D.alertStatus(devices, "roag@x.fr", now).level, "stale", "appli pas ouverte depuis plus de 2 mois");
  assert.equal(D.alertStatus(devices, "allo@x.fr", now).level, "none");
  const accounts = [
    { id: "roag@x.fr", role: "prestataire", prestataireId: "roag" },
    { id: "roag2@x.fr", role: "prestataire", prestataireId: "roag" },
    { id: "allo@x.fr", role: "prestataire", prestataireId: "allo" },
  ];
  assert.equal(D.providerAlertStatus(devices, accounts, "roag", now).level, "stale", "le meilleur compte du prestataire compte");
  assert.equal(D.providerAlertStatus(devices, accounts, "allo", now).level, "none");
  assert.equal(D.providerAlertStatus(devices, accounts, "dhollianda", now).level, "nobody");
  assert.equal(D.providerAlertStatus(null, accounts, "allo", now), null);
});

test("« Corriger » : 10 minutes, seulement pour celui qui a fait le « OK »", () => {
  const at = "2026-11-20T10:00:00.000Z", t0 = Date.parse(at);
  const d = { statut: "realisee", retour: { etat: "fait", at, par: "Khalid@lavage.fr", le: { seconds: 1 } } };
  assert.equal(D.canUndoDone(d, "khalid@lavage.fr", t0 + 9 * 60000), true);
  assert.equal(D.undoDoneLeftMs(d, "khalid@lavage.fr", t0 + 9 * 60000), 60000);
  assert.equal(D.canUndoDone(d, "khalid@lavage.fr", t0 + 10 * 60000), false, "après 10 minutes");
  assert.equal(D.canUndoDone(d, "autre@lavage.fr", t0), false, "pas pour un collègue");
  assert.equal(D.canUndoDone({ ...d, retour: { ...d.retour, le: undefined } }, "khalid@lavage.fr", t0), false, "ancien « fait » sans heure du serveur");
  assert.equal(D.canUndoDone({ ...d, statut: "confirmee" }, "khalid@lavage.fr", t0), false);
  const now = "2026-11-20T10:05:00.000Z";
  assert.deepEqual(D.undoDonePatch(d, "khalid@lavage.fr", now, "c'était l'autre"), { retour: { etat: "erreur", at: now, par: "khalid@lavage.fr", note: "c'était l'autre" }, statut: "confirmee", updatedAt: now });
  assert.deepEqual(D.undoDoneChanges().map((c) => c.champ), ["reponse", "statut"]);
  assert.equal(D.answerOf("erreur").team, "a annulé son « fait » sur");
  // back in the provider's list, no longer done
  const lists = D.providerLists([{ ...d, id: "x", date: "2026-11-20", ...D.undoDonePatch(d, "k", now) }], "2026-11-20");
  assert.equal(lists.today.length, 1); assert.equal(lists.done.length, 0);
});

test("« Signaler » : remontée terrain sur n'importe quel véhicule", () => {
  const r = D.fieldReport({ plaque: "ab123cd", quoi: ["Pneu avant", "Véhicule sale", "inconnu"], texte: " côté gauche " }, "khalid", "k@x.fr", "2026-11-20T10:00:00.000Z");
  assert.equal(r.plaque, "AB-123-CD");
  assert.equal(r.demandeId, "");
  assert.equal(r.source, "terrain");
  assert.deepEqual(r.quoi, ["Véhicule sale", "Pneu avant"]);
  assert.equal(r.texte, "Véhicule sale, Pneu avant – côté gauche");
  assert.equal(D.problemSummary(r), r.texte);
  assert.ok(D.isFieldReport(r));
  assert.equal(D.fieldReport({ plaque: "AB-123-CD", texte: "rétro cassé" }, "k", "e", "t").texte, "rétro cassé");
  assert.match(D.fieldReport({ plaque: "", quoi: ["Pare-brise"] }, "k", "e", "t").error, /Immatriculation/);
  assert.match(D.fieldReport({ plaque: "AB1", quoi: ["Pare-brise"] }, "k", "e", "t").error, /incomplète/);
  assert.match(D.fieldReport({ plaque: "AB-123-CD" }, "k", "e", "t").error, /Cochez/);
});

test("« Signaler » : Autre demande des mots, et on retrouve les mots pour modifier", () => {
  assert.match(D.fieldReport({ plaque: "AB-123-CD", quoi: ["Autre"] }, "k", "e", "t").error, /Autre/);
  const r = D.fieldReport({ plaque: "AB-123-CD", quoi: ["Autre", "Pare-brise"], texte: "antenne pliée" }, "k", "e", "t");
  assert.equal(r.texte, "Pare-brise – antenne pliée");
  assert.equal(D.fieldNoteOf(r), "antenne pliée");
  assert.equal(D.fieldNoteOf({ quoi: ["Pneu avant"], texte: "Pneu avant" }), "");
  assert.equal(D.fieldNoteOf({ quoi: [], texte: "rétro" }), "rétro");
  const p = D.fieldEditPatch({ ...r, at: "t0" }, { plaque: "ef456gh", quoi: ["Véhicule sale"], texte: "" }, "t1");
  assert.deepEqual(p, { plaque: "EF-456-GH", quoi: ["Véhicule sale"], texte: "Véhicule sale", photos: [], modifieAt: "t1" });
  // An older report with one photo: the edit moves it into the list and empties « photo ».
  const old = D.fieldEditPatch({ ...r, at: "t0", photo: "k0" }, { plaque: "ef456gh", quoi: ["Véhicule sale"], photos: ["k0", "k1"] }, "t1");
  assert.deepEqual([old.photos, old.photo], [["k0", "k1"], ""]);
});

test("photos des signalements : ancien et nouveau format, effacées 40 jours après « Traité »", () => {
  assert.deepEqual(D.reportPhotos({ photo: "a" }), ["a"]);
  assert.deepEqual(D.reportPhotos({ photo: "", photos: ["b", "c"] }), ["b", "c"]);
  assert.deepEqual(D.reportPhotos({}), []);
  assert.equal(D.photosLabel({ photos: ["b", "c"] }), " · 2 photos");
  assert.equal(D.photosLabel({ photo: "a" }), " · avec photo");
  assert.equal(D.photosLabel({ photos: [], photosEffacees: true }), " · photo effacée");
  const now = "2026-11-25T10:00:00.000Z";
  const list = [
    { id: "old", statut: "traite", traiteAt: "2026-10-10T09:00:00.000Z", photos: ["x"] },
    { id: "oldSingle", statut: "traite", traiteAt: "2026-09-01T09:00:00.000Z", photo: "y" },
    { id: "recent", statut: "traite", traiteAt: "2026-10-20T09:00:00.000Z", photos: ["x"] },
    { id: "open", statut: "nouveau", traiteAt: "", at: "2026-01-01T00:00:00.000Z", photos: ["x"] },
    { id: "noPhoto", statut: "traite", traiteAt: "2026-09-01T09:00:00.000Z" },
  ];
  assert.deepEqual(D.photosToErase(list, now).map((s) => s.id), ["old", "oldSingle"]);
});

test("Nouvelle demande : seulement les sites donnés au prestataire, tous s'il n'en a aucun", () => {
  const names = ["Saint-Cloud", "La Défense", "Aulnay", "Lille"];
  const garages = [{ garage: "Allo", prestataire: "ALLO", site: "Aulnay" }, { garage: "Allo Défense", prestataire: "ALLO", site: "La Défense" },
    { garage: "Allo vieux", prestataire: "ALLO", site: "Ancien site" }, { garage: "Allo ?", prestataire: "ALLO", site: "" }, { garage: "DSAT", prestataire: "DSAT", site: "Lille" }];
  assert.deepEqual(D.providerSites(garages, "ALLO", names), ["La Défense", "Aulnay"]);
  assert.deepEqual(D.providerSites(garages, "Khalid", names), []);
  assert.deepEqual(D.providerSites(garages, "", names), []);
  assert.deepEqual(D.providerSites(null, "ALLO", names), []);
});

// ---------- véhicules de l'export Metabase ----------
const MB = D.parseMetabase({ donnees: JSON.stringify({
  AB123CD: ["MOV - 17", "17M3", "La Def", "2026-11-21"], EF456GH: ["MOV - 12", "12M3", "Saint-Cloud", "2026-11-21"],
  GS487PR: ["M20H-DVL", "20HM3", "Nice - Carros", "2026-11-21"], MB000AA: ["MINIBUS", "MINIBUS-9P", "Aulnay", "2026-11-21"] }) });

test("Metabase : code + catégorie donnent le modèle de la flotte, ou seulement le cubage quand l'année manque", () => {
  const f = D.DEFAULT_FLEET;
  assert.deepEqual(D.metabaseModel("MOV - 17", "17M3", f), { modele: "Opel Movano 2023", cubage: 17, base: "Opel Movano", code: "MOV - 17", hayon: false });
  assert.deepEqual(D.metabaseModel("MOV - 12", "12M3", f), { modele: "", cubage: 12, base: "Opel Movano", code: "MOV - 12", hayon: false }); // 2023 ou 2025
  assert.equal(D.metabaseModel("*MAX - 12", "12M3", f).modele, "Maxus");
  assert.deepEqual(D.metabaseCubage("20HM3"), { cubage: 20, hayon: true });
  assert.deepEqual(D.metabaseCubage("MINIBUS-9P"), { cubage: null, hayon: false });
  assert.equal(D.metabaseModel("M20H-DVL", "20HM3", f).cubage, 20);
});

test("Metabase : le site de l'export retrouve celui des Réglages (La Def = La Défense)", () => {
  assert.equal(D.metabaseSite("La Def", SITES).nom, "La Défense");
  assert.equal(D.metabaseSite("Saint-Cloud", SITES).nom, "Saint-Cloud");
  assert.equal(D.metabaseSite("Nice - Carros", SITES), null);
  assert.equal(D.parseMetabase({ donnees: "pas du json" }).size, 0);
});

test("Metabase : la fiche véhicule choisie par l'équipe passe avant l'export", () => {
  const own = new Map([["AB123CD", { plaque: "AB-123-CD", modele: "Citroën Jumper", cubage: 17, photos: [] }]]);
  assert.equal(D.knownVehicle("AB-123-CD", own, MB, D.DEFAULT_FLEET, SITES).modele, "Citroën Jumper");
  const v = D.knownVehicle("ef-456-gh", new Map(), MB, D.DEFAULT_FLEET, SITES);
  assert.equal(v.cubage, 12); assert.equal(v.siteMetabase, "Saint-Cloud"); assert.equal(v.metabase, true);
  assert.equal(D.metabaseHint(v), "Metabase : Opel Movano 2025 – 12 m³ (année estimée) · Saint-Cloud");
  assert.equal(D.knownVehicle("ZZ-999-ZZ", new Map(), MB, D.DEFAULT_FLEET, SITES), null);
});

test("Metabase : une demande reçue par mail prend modèle, cubage, prix et site de l'export", () => {
  const prices = { "allo-pare-brise-78": [{ service: "pare-brise", cubageMin: 3, cubageMax: 6, prixHT: 320 }, { service: "pare-brise", cubageMin: 12, cubageMax: 20, prixHT: 360 }] };
  const ctx = { demandes: [], vehicleOf: (p) => D.knownVehicle(p, new Map(), MB, D.DEFAULT_FLEET, SITES), providerNames: ["ALLO pare-brise 78"],
    pricesOf: (id) => prices[id] || [], garages: [], sites: SITES };
  const mail = { id: "mail-AB123CD", source: "mail", statut: "envoyee", service: "pare-brise", plaque: "AB-123-CD", garageMail: "Allo pare-brise", date: "2026-11-25" };
  const patch = D.mailCompletion(mail, ctx);
  assert.equal(patch.modele, "Opel Movano 2023"); assert.equal(patch.cubage, 17); assert.equal(patch.prixHT, 360);
  assert.equal(patch.site, "La Défense"); assert.equal(patch.siteAuto, "metabase");
  const sansAnnee = D.mailCompletion({ ...mail, id: "m2", plaque: "EF-456-GH" }, ctx);
  assert.equal(sansAnnee.modele, undefined); assert.equal(sansAnnee.cubage, 12); assert.equal(sansAnnee.prixHT, 360);
  assert.equal(D.mailCompletion({ ...mail, id: "m2", plaque: "EF-456-GH", ...sansAnnee }, ctx), null, "rien de plus une fois complétée");
});

test("« Valider le lavage » : un signalement « Véhicule sale » devient un lavage pour ce prestataire", () => {
  const report = { id: "s9", source: "terrain", plaque: "gs487pr", quoi: ["Véhicule sale", "Pneu avant"], at: "2026-11-23T09:12:00.000Z", prestataireId: "du-sol-au-toit" };
  assert.ok(D.isWashReport(report));
  assert.ok(!D.isWashReport({ ...report, quoi: ["Pneu avant"] }));
  assert.ok(!D.isWashReport({ ...report, source: undefined }), "un problème sur une demande n'est pas un lavage repéré");
  const sites = [{ nom: "La Défense", adresse: "1 parvis" }];
  const f = D.washFromReport(report, { providerName: "Du Sol au Toit", vehicle: { modele: "Movano", cubage: 12, siteMetabase: "La Défense" }, sites, date: "2026-11-24", formule: "interieur" });
  assert.equal(f.service, "lavage"); assert.equal(f.formule, "interieur");
  assert.equal(f.plaque, "GS-487-PR"); assert.equal(f.cubage, 12);
  assert.equal(f.site, "La Défense"); assert.equal(f.adresse, "1 parvis");
  assert.equal(f.date, "2026-11-24"); assert.equal(f.dateFin, "2026-11-24");
  assert.equal(f.prestataire, "Du Sol au Toit"); assert.equal(f.signalementId, "s9");
  assert.match(f.notes, /repéré par Du Sol au Toit le 23\/11\/2026/);
  const inconnu = D.washFromReport(report, { providerName: "Khalid", vehicle: null, date: "2026-11-23", formule: "??" });
  assert.equal(inconnu.site, ""); assert.equal(inconnu.formule, "complet");
  assert.equal(D.washFromReport(report, { providerName: "K", vehicle: {}, sites, date: "2026-11-23", lastSite: "La Défense" }).adresse, "1 parvis");
  const demandes = [{ id: "d1", signalementId: "s9", statut: "confirmee" }, { id: "d2", signalementId: "s8", statut: "annulee" }];
  assert.equal(D.washOfReport(report, demandes).id, "d1");
  assert.equal(D.washOfReport({ id: "s8" }, demandes), null, "un lavage annulé ne compte plus");
});

test("Metabase sans année : année du véhicule connu immatriculé le plus près, sinon la plus récente", () => {
  const MB = new Map([["GP310FQ", { code: "MOV - 12", categorie: "12M3", site: "Saint-Cloud" }]]);
  const own = new Map([["GN702QF", { plaque: "GN-702-QF", modele: "Opel Movano 2023", cubage: 17 }],
    ["HK100AA", { plaque: "HK-100-AA", modele: "Opel Movano 2025", cubage: 12 }]]);
  const v = D.knownVehicle("GP-310-FQ", own, MB, D.DEFAULT_FLEET, []);
  assert.equal(v.modele, "Opel Movano 2023"); assert.equal(v.cubage, 12); assert.ok(v.anneeEstimee);
  assert.match(D.metabaseHint(v), /Opel Movano 2023 – 12 m³ \(année estimée\)/);
  assert.equal(D.knownVehicle("GP-310-FQ", new Map(), MB, D.DEFAULT_FLEET, []).modele, "Opel Movano 2025");
  assert.ok(D.plateOrder("GN-702-QF") < D.plateOrder("GP-310-FQ"));
  // A mail request is not written with a guessed year: only the cubage (for the price).
  const p = D.mailCompletion({ source: "mail", plaque: "GP-310-FQ" }, { demandes: [], vehicleOf: () => v, providerNames: [], pricesOf: () => null });
  assert.equal(p.modele, undefined); assert.equal(p.cubage, 12);
});

test("Metabase avec le Matrice ID : même matrice = même version, quelle que soit l'année d'immatriculation", () => {
  const mb = D.parseMetabase({ donnees: JSON.stringify({ GP310FQ: ["MOV - 12", "12M3", "Saint-Cloud", "2026-11-25", "27"],
    AB123CD: ["MOV - 12", "12M3", "", "2026-11-25", "19"], XX111XX: ["MOV - 12", "12M3", "", "2026-11-25", "99"],
    YY222YY: ["MOV - 12", "12M3", "", "2026-11-25", "99"] }) });
  const v = D.knownVehicle("GP-310-FQ", new Map(), mb, D.DEFAULT_FLEET, []);
  assert.equal(v.modele, "Opel Movano 2025"); assert.equal(v.cubage, 12); assert.ok(!v.anneeEstimee);
  assert.equal(D.knownVehicle("AB-123-CD", new Map(), mb, D.DEFAULT_FLEET, []).modele, "Opel Movano 2023");
  // Unknown matrix 99: the model the team chose for another vehicle of the same matrix.
  const own = new Map([["YY222YY", { plaque: "YY-222-YY", modele: "Opel Movano 2023", cubage: 12 }]]);
  const x = D.knownVehicle("XX-111-XX", own, mb, D.DEFAULT_FLEET, []);
  assert.equal(x.modele, "Opel Movano 2023"); assert.ok(!x.anneeEstimee);
  // A mail request may take this model: it is not guessed.
  const p = D.mailCompletion({ source: "mail", plaque: "GP-310-FQ" }, { demandes: [], vehicleOf: () => v, providerNames: [], pricesOf: () => null });
  assert.equal(p.modele, "Opel Movano 2025");
  // Old 4-value entries still read.
  assert.equal(D.parseMetabase({ donnees: JSON.stringify({ AB123CD: ["MOV - 17", "17M3", "La Def", "2026-11-21"] }) }).get("AB123CD").matrice, "");
});

// ---------- export Excel des hayons (format du tableau de DHOLLIANDA) ----------
test("Hayons : l'export Excel garde les colonnes de DHOLLIANDA et ne prend que l'à programmer et les RDV", () => {
  const X = require("./hayon-excel.js");
  const hayons = [{ plaque: "GW-404-LM", dernierControle: "2025-12-01" }, { plaque: "GS-775-RV", dernierControle: "2025-12-02" }, { plaque: "HG-699-QQ", dernierControle: "2026-11-17" }];
  const demandes = [{ id: "a", service: "hayon", plaque: "GS-775-RV", date: "2026-12-10", statut: "confirmee", site: "Lille" }];
  const rows = D.hayonFollowUp(hayons, demandes, "2026-12-07T15:00");
  assert.deepEqual(X.HEADER, ["Immat", "exploitant", "Numéro de série", "Mec", "Véhicule", "Marque", "Date dernier contrôle", "Prochain contrôle", "Nb de jours", "Date rdv", "Etat", "Commentaires"]);
  assert.deepEqual(X.pick(rows, "todo").map((r) => r.plaque), ["GW-404-LM", "GS-775-RV"]);
  assert.equal(X.pick(rows, "all").length, 3);
  const l = X.line(rows.find((r) => r.plaque === "GS-775-RV"));
  assert.equal(l.immat, "GS775RV"); assert.equal(l.exploitant, "DRIVALIA"); assert.equal(l.rdv, "2026-12-10"); assert.equal(l.etat, "RDV POSÉ");
  assert.equal(X.serial("2025-12-01"), 45992); assert.equal(X.sheetName("2026-12-07"), "DEC26");
  const { bytes, count } = X.workbook(rows, { todayIso: "2026-12-07" });
  assert.equal(count, 2); assert.equal(bytes[0], 0x50); assert.equal(bytes[1], 0x4b);
});

test("a complete wash done halfway is shown and priced as the half really done", () => {
  const prices = [
    { service: "lavage", formule: "complet", cubageMin: null, cubageMax: null, prixHT: 42 },
    { service: "lavage", formule: "exterieur", cubageMin: null, cubageMax: null, prixHT: 20 },
  ];
  const d = { service: "lavage", formule: "complet", prixHT: 42, retour: { etat: "fait", partie: "exterieur" } };
  assert.equal(D.donePartOf(d).label, "Extérieur seulement");
  assert.equal(D.donePrice(d, prices), 20);
  assert.equal(D.answerSummary(d.retour), "Fait à moitié : extérieur seulement");
  assert.equal(D.donePrice({ ...d, retour: { etat: "fait" } }, prices), 42, "done in full keeps the frozen price");
  assert.equal(D.canBeHalfDone({ service: "lavage", formule: "interieur" }), false);
  assert.ok(!D.ASKED_WASH_KINDS.some((k) => k.id === "exterieur"), "outside only is never asked in the form");
});

test("the invoice counts a wash done halfway at the half's price, once known", () => {
  const prices = [{ service: "lavage", formule: "exterieur", cubageMin: null, cubageMax: null, prixHT: 20 }];
  const half = { service: "lavage", formule: "complet", prixHT: 42, statut: "realisee", retour: { etat: "fait", partie: "exterieur" } };
  assert.deepEqual(D.halfPricePatch(half, prices), { prixFait: 20 });
  assert.equal(D.halfPricePatch(half, []), null, "no outside price yet: nothing written");
  assert.equal(D.halfPricePatch({ ...half, prixFait: 20 }, prices), null, "written once");
  const lines = D.invoiceLines([{ ...half, prixFait: 20 }, { ...half, retour: { etat: "fait" } }]);
  assert.deepEqual(lines.map((l) => [l.label, l.unit]), [["Lavage complet", 42], ["Lavage extérieur seul (complet demandé)", 20]]);
  assert.equal(D.amountsOf ? D.amountsOf([half]).unpriced : 1, 1, "half done without its price = sans prix");
});

// ---------- vitrage : pare-brise, custode, vitre latérale (2026-12-11) ----------
test("vitrage : la vitre et sa position donnent le libellé, un pare-brise reste « Pare-brise »", () => {
  assert.equal(D.jobLabel({ service: "pare-brise" }), "Pare-brise");
  assert.equal(D.jobLabel({ service: "pare-brise", vitre: "custode", cote: "avant-droite" }), "Custode avant droite");
  assert.equal(D.jobLabel({ service: "pare-brise", vitre: "vitre", cote: "arriere-gauche" }), "Vitre latérale arrière gauche");
  assert.equal(D.jobTitle({ service: "pare-brise", vitre: "custode", cote: "avant-droite" }), "remplacement custode avant droite");
  assert.ok(D.isWindshield({ service: "pare-brise" }));
  assert.ok(!D.isWindshield({ service: "pare-brise", vitre: "custode" }), "pas de photos de pare-brise pour une custode");
});
test("vitrage : une demande venue d'un mail est lue dans la tâche", () => {
  const d = (tache) => ({ service: "pare-brise", tache });
  assert.equal(D.jobLabel(d("Remplacement custode avant droite")), "Custode avant droite");
  assert.equal(D.jobLabel(d("Custode AVD")), "Custode avant droite");
  assert.equal(D.jobLabel(d("Remplacement vitre arrière gauche")), "Vitre latérale arrière gauche");
  assert.equal(D.jobLabel(d("Changement glace AR G")), "Vitre latérale arrière gauche");
  assert.equal(D.jobLabel(d("Remplacement pare-brise")), "Pare-brise");
  assert.equal(D.jobLabel(d("Remplacement custode")), "Custode");
});
test("vitrage : une custode sans position est refusée, avec position elle passe", () => {
  const base = { plaque: "HJ-954-EL", date: "2026-12-12", site: "La Défense", prestataire: "ALLO pare-brise 78", service: "pare-brise", vitre: "custode" };
  assert.ok(D.missingFields(base).includes("la position de la vitre"));
  assert.deepEqual(D.missingFields({ ...base, cote: "avant-droite" }), []);
  assert.deepEqual(D.missingFields({ ...base, vitre: undefined }), []);
});
test("vitrage : chaque vitre a son tarif, le pare-brise garde le sien", () => {
  const prices = [{ service: "pare-brise", cubageMin: null, cubageMax: 11, prixHT: 320 }, { service: "pare-brise", vitre: "custode", cubageMin: null, cubageMax: null, prixHT: 150 }];
  assert.equal(D.priceFor(prices, { service: "pare-brise", cubage: 6 }), 320);
  assert.equal(D.priceFor(prices, { service: "pare-brise", vitre: "custode", cote: "avant-droite", cubage: 6 }), 150);
  assert.equal(D.priceFor(prices, { service: "pare-brise", vitre: "vitre", cote: "avant-droite", cubage: 6 }), null, "pas de tarif vitre : pas de prix");
  assert.equal(D.priceFor(prices, { service: "pare-brise", tache: "Remplacement custode avant droite", cubage: 6 }), 150, "mail lu dans la tâche");
});
test("vitrage : une custode et un pare-brise le même jour ne sont pas un doublon", () => {
  const existing = [{ id: "a", plaque: "HJ-954-EL", service: "pare-brise", date: "2026-12-12", statut: "envoyee" }];
  assert.equal(D.existingDuplicate({ plaque: "HJ-954-EL", service: "pare-brise", vitre: "custode", cote: "avant-droite", date: "2026-12-12" }, existing), null);
  assert.ok(D.existingDuplicate({ plaque: "HJ-954-EL", service: "pare-brise", date: "2026-12-12" }, existing));
});
test("custode : avant seulement sur un utilitaire, les quatre sur un minibus ou une 208", () => {
  const ids = (d, v) => D.glassSidesFor(d, v).map((x) => x.id);
  assert.deepEqual(ids({ service: "pare-brise", vitre: "custode", modele: "Opel Movano 2023" }), ["avant-gauche", "avant-droite"]);
  assert.equal(ids({ service: "pare-brise", vitre: "custode" }, { code: "MINIBUS-9P" }).length, 4);
  assert.equal(ids({ service: "pare-brise", vitre: "custode", modele: "Peugeot 208" }).length, 4);
  assert.equal(ids({ service: "pare-brise", vitre: "vitre", modele: "Opel Movano 2023" }).length, 4, "une vitre peut être à l'arrière");
});

test("vitrage : le commentaire tapé à la main est compris malgré les fautes et les abréviations", () => {
  const vans = D.GLASS_SIDES.filter((x) => x.id.startsWith("avant"));
  for (const text of ["custode avant droite", "custode AVD", "custode avd", "costode av d", "cutsode av.d", "custde avt droit", "Custode Av Dte", "custod avant droiet"]) {
    assert.equal(D.glassInText(text), "custode", text);
    assert.equal(D.sideInText(text), "avant-droite", text);
  }
  assert.equal(D.sideInText("custode droite", vans), "avant-droite", "sur un utilitaire la custode est forcément à l'avant");
  assert.equal(D.sideInText("custode droite"), "", "sur un minibus il faut savoir avant ou arrière");
  assert.equal(D.sideInText("vitre arr gauche"), "arriere-gauche");
  assert.equal(D.sideInText("vitre conducteur avant"), "avant-gauche");
  assert.equal(D.glassInText("parbrise fissuré"), "pare-brise");
  for (const text of ["vitre descendante avant gauche", "vitre desc AVG", "vite descendente av g", "descendante AVG"]) {
    assert.equal(D.glassInText(text), "vitre", text);
    assert.equal(D.sideInText(text), "avant-gauche", text);
  }
  assert.equal(D.glassInText("Clés à l'accueil"), "");
  assert.equal(D.sideInText("passage le matin, on arrive à 9h"), "");
  assert.equal(D.glassInText("lève-vitre avant droit"), "", "un lève-vitre n'est pas une vitre");
});
test("vitrage : un mail sans position dans la tâche la prend dans son commentaire", () => {
  assert.equal(D.jobLabel({ service: "pare-brise", source: "mail", tache: "Remplacement custode", notes: "custode AVD cassée" }), "Custode avant droite");
});

test("« Pas possible » leaves « À valider » at once, the team app cancels it, a new sending brings it back", () => {
  const at = "2026-12-31T10:00:00.000Z";
  const d = { id: "a", statut: "envoyee", date: "2027-01-04", plaque: "AB-123-CD", prestataire: "Khalid" };
  const patch = D.answerPatch(d, { etat: "refuse", par: "k", note: "pièce indisponible" }, at);
  assert.equal(patch.statut, undefined, "the provider never writes « Annulée » (access rules)");
  const refused = { ...d, ...patch };
  assert.deepEqual(D.providerLists([refused], "2026-12-31").validate, [], "no « Accepter » to tap again");
  assert.equal(D.statusFromAnswer(refused), "annulee");
  assert.equal(D.statusFromAnswer({ ...refused, statut: "realisee" }), null);
  const cancelled = { ...refused, statut: "annulee", retour: { ...refused.retour, applique: true }, updatedAt: "2026-12-31T10:01:00.000Z" };
  assert.equal(D.statusFromAnswer(cancelled), null);
  assert.deepEqual(D.providerLists([cancelled], "2026-12-31").validate, []);
  // A new City-Drop mail for the same slot revives the cancelled request: the provider sees it again, with « Accepter ».
  const revived = { ...cancelled, statut: "envoyee", updatedAt: "2026-12-31T15:00:00.000Z" };
  assert.deepEqual(D.providerLists([revived], "2026-12-31").validate.map((x) => x.id), ["a"]);
  assert.equal(D.awaitsTeam(revived), false);
  // The team's « Replanifier » drops the refusal.
  assert.equal(D.refusalReplanned(cancelled, { ...cancelled, statut: "envoyee" }), true);
  assert.equal(D.refusalReplanned(refused, { ...refused, date: "2027-01-05" }), true);
  assert.equal(D.refusalReplanned(refused, { ...refused, prestataire: "Roig" }), true);
  assert.equal(D.refusalReplanned(refused, { ...refused, notes: "x" }), false, "an edit that sends nothing again keeps it");
  assert.equal(D.refusalReplanned(cancelled, { ...cancelled }), false, "still cancelled");
  assert.equal(D.refusalReplanned({ ...d, statut: "annulee", retour: { etat: "autre-date" } }, d), false);
  // What the team's form does: a cancelled refusal is sent again only if the day, time or provider changed.
  const resent = (f) => D.refusalReplanned({ ...cancelled, statut: "envoyee" }, { ...f, statut: "envoyee" });
  assert.equal(resent({ ...cancelled, date: "2027-01-06" }), true);
  assert.equal(resent({ ...cancelled, notes: "x" }), false);
  assert.equal(D.refusalOver(revived), true);
  assert.equal(D.refusalOver(cancelled), false);
});
test("« Véhicule absent » leaves the provider's lists too and the team app cancels it; another date still waits", () => {
  const at = "2026-12-31T10:00:00.000Z";
  const d = { id: "a", statut: "confirmee", date: "2026-12-31", plaque: "AB-123-CD" };
  const patch = D.answerPatch(d, { etat: "absent", par: "k" }, at);
  assert.equal(patch.statut, undefined);
  const lists = D.providerLists([{ ...d, ...patch }], "2026-12-31");
  assert.deepEqual([...lists.validate, ...lists.today, ...lists.upcoming], []);
  assert.equal(D.statusFromAnswer({ ...d, ...patch }), "annulee");
  const other = { ...d, statut: "envoyee", retour: { etat: "autre-date", date: "2027-01-02", at } };
  assert.equal(D.statusFromAnswer(other), null);
  assert.deepEqual(D.providerLists([other], "2026-12-31").validate.map((x) => x.id), ["a"]);
  assert.equal(D.awaitsTeam(other), true);
});
test("awaitsTeam: no « Accepter » while City Drop has not answered the provider's proposal", () => {
  const d = { id: "a", statut: "envoyee", date: "2026-12-23" };
  assert.equal(D.awaitsTeam(d), false);
  assert.equal(D.awaitsTeam({ ...d, retour: { etat: "autre-date", date: "2026-12-24" } }), true);
  assert.equal(D.awaitsTeam({ ...d, retour: { etat: "refuse" } }), true);
  assert.equal(D.awaitsTeam({ ...d, retour: { etat: "autre-date", date: "2026-12-24", vu: true } }), false);
  assert.equal(D.awaitsTeam({ ...d, statut: "confirmee", retour: { etat: "autre-date", date: "2026-12-24", vu: true } }), false);
  assert.equal(D.awaitsTeam({ ...d, retour: { etat: "confirme" } }), false);
});

test("requestPhotos: only well-formed entries of the request, none on an old request", () => {
  assert.deepEqual(D.requestPhotos({}), []);
  assert.deepEqual(D.requestPhotos(null), []);
  assert.deepEqual(D.requestPhotos({ photos: [{ key: "req_A_1", thumb: "t" }, null, { thumb: "x" }, { key: "" }] }), [{ key: "req_A_1", thumb: "t" }]);
  assert.equal(D.MAX_REQUEST_PHOTOS, 3);
});

test("a mail asking « Lavage intérieur » only is an inside wash, priced as such (2026-12-31)", () => {
  const mail = (tache, extra = {}) => ({ source: "mail", service: "lavage", tache, cubage: 12, ...extra });
  assert.equal(D.washKindOf(mail("Lavage intérieur")).id, "interieur");
  assert.equal(D.washKindOf(mail("Lavage interieur")).id, "interieur");
  assert.equal(D.washKindOf(mail("Nettoyage intérieur")).id, "interieur");
  assert.equal(D.washKindOf(mail("Lavage intérieur + Lavage extérieur")).id, "complet");
  assert.equal(D.washKindOf(mail("Lavage complet")).id, "complet");
  assert.equal(D.washKindOf(mail("Lavage extérieur")).id, "complet");
  assert.equal(D.washKindOf(mail("Lavage")).id, "complet");
  assert.equal(D.washKindOf(mail("Lavage intérieur", { formule: "complet" })).id, "complet", "the team's choice wins");
  assert.equal(D.washKindOf({ service: "lavage", tache: "Lavage intérieur" }).id, "complet", "only mails are read");
  const prices = [{ service: "lavage", formule: "complet", prixHT: 42 }, { service: "lavage", formule: "interieur", prixHT: 25 }];
  assert.equal(D.priceFor(prices, mail("Lavage intérieur")), 25);
  assert.equal(D.priceFor(prices, mail("Lavage intérieur + Lavage extérieur")), 42);
});
