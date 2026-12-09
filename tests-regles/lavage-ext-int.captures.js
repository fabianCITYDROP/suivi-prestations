// Screenshots of every screen with realistic data, against the local Firebase emulators (never the real project).
// Used to review the design: node captures.js <output folder>, inside `firebase emulators:exec --only firestore,auth`.
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = '/home/user/suivi-prestations';
const OUT = process.argv[2] || path.join(__dirname, 'captures');
const FS = 'http://127.0.0.1:8080/v1/projects/suivi-prestations/databases/(default)/documents';
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const owner = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
const val = (v) => v === null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { doubleValue: v }
  : typeof v === 'string' ? { stringValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } }
  : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } };
const put = (p, obj) => fetch(`${FS}/${p}`, { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: val(obj).mapValue.fields }) })
  .then((r) => { if (!r.ok) throw new Error(p + ' ' + r.status); });
const signUp = (email) => fetch(`${AUTH}/accounts:signUp?key=demo`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password: 'secret123', returnSecureToken: true }) }).then((r) => r.json());
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const at = (n, hm) => `${day(n)}T${hm}:00.000Z`;


// Mockup of the wash kind (complet / extérieur seul / intérieur seul), fictional data only, phone, light mode.
const SITES = [
  { nom: 'La Défense', adresse: '4 place de la Défense, 92400 Courbevoie' },
  { nom: 'Saint-Cloud', adresse: 'Quai du Président Carnot, 92210 Saint-Cloud' },
];
async function seed() {
  await put('comptes/fabian@city-drop.com', { role: 'admin', email: 'fabian@city-drop.com' });
  await put('comptes/lavage@exemple.fr', { role: 'prestataire', prestataireId: 'du-sol-au-toit', email: 'lavage@exemple.fr' });
  await put('config/reglages', { prestataires: ['Du sol au toit', 'Khalid'], sites: SITES, flotte: [{ modele: 'Renault Master 2023', cubage: 20 }, { modele: 'Opel Movano 2023', cubage: 12 }] });
  const W = (f, p) => ({ service: 'lavage', formule: f, cubageMin: null, cubageMax: null, prixHT: p });
  await put('prestataires/du-sol-au-toit', { nom: 'Du sol au toit', lavage: true, tarifs: [W('complet', 42), W('exterieur', 20), W('interieur', 25)] });
  await put('prestataires/khalid', { nom: 'Khalid', lavage: true, tarifs: [W('complet', 42), W('interieur', 25)] });
  const base = (o) => ({ debut: '08:30', fin: '18:00', statut: 'confirmee', prestataire: 'Du sol au toit', prestataireId: 'du-sol-au-toit', service: 'lavage', site: 'La Défense', adresse: SITES[0].adresse, ...o });
  const rows = [
    base({ id: 'a1', statut: 'envoyee', source: 'mail', formule: 'exterieur', tache: 'Lavage extérieur', plaque: 'DM-214-KB', modele: 'Renault Master 2023', cubage: 20, date: day(1), debut: '09:00', fin: '12:00', prixHT: 20 }),
    base({ id: 'a2', statut: 'envoyee', formule: 'complet', plaque: 'DM-388-LP', modele: 'Opel Movano 2023', cubage: 12, date: day(2), prixHT: 42 }),
    base({ id: 't1', formule: 'complet', plaque: 'DM-501-AC', modele: 'Opel Movano 2023', cubage: 12, date: day(0), debut: '08:30', fin: '12:00', prixHT: 42 }),
    base({ id: 't2', formule: 'exterieur', plaque: 'DM-502-AD', modele: 'Opel Movano 2023', cubage: 12, date: day(0), debut: '08:30', fin: '12:00', prixHT: 20 }),
    base({ id: 't3', formule: 'interieur', plaque: 'DM-617-BF', modele: 'Renault Master 2023', cubage: 20, date: day(0), debut: '13:00', fin: '17:00', prixHT: 25 }),
    base({ id: 'u1', formule: 'interieur', plaque: 'DM-812-JK', modele: 'Renault Master 2023', cubage: 20, site: 'Saint-Cloud', adresse: SITES[1].adresse, date: day(1), debut: '13:00', fin: '17:00', prixHT: 25 }),
    base({ id: 'u2', formule: 'complet', plaque: 'DM-845-LM', modele: 'Opel Movano 2023', cubage: 12, date: day(2), prixHT: 42 }),
  ];
  for (const { id, ...r } of rows) await put('demandes/' + id, { ...r, createdAt: at(-1, '08:00'), updatedAt: at(0, '06:00') });
  for (const v of rows) await put('vehicules/' + v.plaque.replace(/-/g, ''), { plaque: v.plaque, modele: v.modele, cubage: v.cubage });
  await signUp('fabian@city-drop.com'); await signUp('lavage@exemple.fr');
}
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await seed();
  const srv = http.createServer((q, r) => {
    if (q.url.startsWith('/__fonts/')) { r.setHeader('Content-Type', 'font/woff2'); return r.end(fs.readFileSync(path.join(process.env.FONT_DIR, q.url.slice(9).replace(/\//g, '_')))); }
    const f = path.join(ROOT, q.url === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0])); fs.existsSync(f) ? r.end(fs.readFileSync(f)) : (r.statusCode = 404, r.end());
  }).listen(8765);
  const b = await chromium.launch();
  const errors = [];
  async function open(email, viewport) {
    const p = await b.newPage({ viewport });
    p.on('pageerror', (e) => errors.push(email + ': ' + e.message));
    await p.route('https://www.gstatic.com/firebasejs/**', (r) => r.fulfill({ contentType: 'text/javascript',
      body: fs.readFileSync(path.join('/home/user/suivi-prestations/tests-regles/node_modules/firebase', r.request().url().split('/').pop())) }));
    // Fonts: a local copy when FONT_DIR holds one (fonts.css + files), otherwise none.
    const fontDir = process.env.FONT_DIR;
    await p.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ contentType: 'text/css',
      body: fontDir ? fs.readFileSync(path.join(fontDir, 'fonts.css'), 'utf8').replace(/LOCALFONT\//g, 'http://localhost:8765/__fonts/') : '' }));
    await p.addInitScript(() => {
      let fb; Object.defineProperty(window, 'firebase', { configurable: true, get: () => fb, set: (v) => {
        fb = v; const init = v.initializeApp.bind(v);
        v.initializeApp = (c) => { const app = init(c); v.firestore().useEmulator('127.0.0.1', 8080); v.auth().useEmulator('http://127.0.0.1:9099', { disableWarnings: true }); return app; };
      } });
    });
    await p.goto('http://localhost:8765/'); await p.waitForSelector('#login input');
    await p.fill('#login input[type=email]', email); await p.fill('#login input[type=password]', 'secret123'); await p.click('#login button');
    await p.waitForTimeout(1800);
    return p;
  }

  const shot = (p, name) => p.screenshot({ path: `${OUT}/${name}.png` });
  const k = await open('lavage@exemple.fr', { width: 390, height: 844 });
  for (const [tab, name] of [['validate', '1-prestataire-a-valider'], ['today', '2-prestataire-aujourdhui'], ['upcoming', '3-prestataire-a-venir']]) {
    await k.click(`[data-tab=${tab}]`); await k.waitForTimeout(500); await shot(k, name);
  }
  await k.close();
  const f = await open('fabian@city-drop.com', { width: 390, height: 844 });
  await f.evaluate(() => { location.hash = 'planning'; }); await f.waitForTimeout(600);
  await f.evaluate(() => { const el = document.querySelector('.plan-site'); window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 70); }); await f.waitForTimeout(400);
  await shot(f, '4-equipe-planning');
  await f.click('[data-open="t2"]'); await f.waitForTimeout(700); await shot(f, '5-equipe-fiche-exterieur');
  await f.keyboard.press('Escape'); await f.waitForTimeout(400);
  await f.evaluate(() => { location.hash = 'demande'; }); await f.waitForTimeout(600);
  await f.click('[data-nd-svc="lavage"]'); await f.waitForTimeout(300);
  await f.click('label:has(#wash-exterieur)'); await f.waitForTimeout(300);
  await f.waitForTimeout(300);
  await shot(f, '6-equipe-nouvelle-demande');
  console.log(errors.length ? 'PAGE ERRORS\n' + errors.join('\n') : 'no page errors');
  await b.close(); srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
