// Photos added to a request after it was sent (2026-12-22): team card + provider view. Fictional data, emulators only.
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

const SITES = [{ nom: 'La Défense', adresse: '4 place de la Défense, 92400 Courbevoie' }];
const ALLO = 'ALLO pare-brise 78';
async function seed() {
  await put('comptes/fabian@city-drop.com', { role: 'admin', email: 'fabian@city-drop.com' });
  await put('comptes/allo@exemple.fr', { role: 'prestataire', prestataireId: 'allo-pare-brise-78', email: 'allo@exemple.fr' });
  await put('config/reglages', { prestataires: [ALLO], sites: SITES, flotte: [{ modele: 'Renault Master 2023', cubage: 20 }, { modele: 'Opel Movano 2023', cubage: 12 }] });
  await put('prestataires/allo-pare-brise-78', { nom: ALLO, pareBrise: true, lavage: true, tarifs: [
    { service: 'pare-brise', cubageMin: null, cubageMax: 11, prixHT: 320 }, { service: 'pare-brise', cubageMin: 12, cubageMax: null, prixHT: 360 }] });
  const base = (o) => ({ debut: '08:30', fin: '12:30', statut: 'envoyee', prestataire: ALLO, prestataireId: 'allo-pare-brise-78', service: 'pare-brise', site: 'La Défense', adresse: SITES[0].adresse, date: day(0), dateFin: day(0), ...o });
  const rows = [
    base({ id: 'm1', plaque: 'HJ-954-EL', modele: 'Opel Movano 2023', cubage: 12, vitre: 'custode', cote: 'avant-droite', prixHT: 125 }),
    base({ id: 'm2', plaque: 'GA-731-PM', modele: 'Renault Master 2023', cubage: 20, prixHT: 360, debut: '13:30', fin: '19:30' }),
  ];
  for (const { id, ...r } of rows) await put('demandes/' + id, { ...r, createdAt: at(-1, '08:00'), updatedAt: at(0, '06:00') });
  await signUp('fabian@city-drop.com'); await signUp('allo@exemple.fr');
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
  const IMG = path.join(OUT, '_exemple.jpg');
  fs.writeFileSync(IMG, Buffer.from(fs.readFileSync(path.join(__dirname, 'exemple-photo.b64'), 'utf8').trim().replace(/^data:image\/\w+;base64,/, ''), 'base64'));
  const f = await open('fabian@city-drop.com', { width: 390, height: 844 });
  await f.waitForTimeout(1500);
  await f.evaluate(() => { location.hash = 'planning'; }); await f.waitForTimeout(800);
  await f.click('[data-open="m1"]'); await f.waitForTimeout(700);
  await f.evaluate(() => document.querySelector('.plan-photos')?.scrollIntoView({ block: 'center' })); await f.waitForTimeout(300);
  await shot(f, '1-equipe-fiche-avant');
  const [chooser] = await Promise.all([f.waitForEvent('filechooser'), f.click('[data-req-photo-add="m1"]')]);
  await chooser.setFiles([IMG, IMG]); await f.waitForTimeout(3500);
  await f.evaluate(() => document.querySelector('.plan-photos')?.scrollIntoView({ block: 'center' })); await f.waitForTimeout(300);
  await shot(f, '2-equipe-fiche-2-photos');
  const n = await f.$$eval('.plan-sheet .plan-photos img', (x) => x.length);
  if (n !== 2) errors.push('expected 2 photos on the card, got ' + n);
  // Edit the request: the photos must survive « Modifier la demande ».
  await f.click('.team-sheet [data-plan-edit]'); await f.waitForTimeout(700);
  await f.fill('#f-notes', 'Accès par le portail B').catch(() => {});
  await f.click('#saveBtn'); await f.waitForTimeout(1500);
  const kept = await f.evaluate(() => fetch('http://127.0.0.1:8080/v1/projects/suivi-prestations/databases/(default)/documents/demandes/m1', { headers: { Authorization: 'Bearer owner' } }).then((r) => r.json()).then((j) => (j.fields.photos?.arrayValue?.values || []).length));
  if (kept !== 2) errors.push('photos lost after edit: ' + kept);
  // Remove one (two taps).
  await f.evaluate(() => { location.hash = 'planning'; }); await f.waitForTimeout(800);
  await f.click('[data-open="m1"]'); await f.waitForTimeout(700);
  await f.click('[data-req-photo-remove]'); await f.waitForTimeout(300);
  await f.evaluate(() => document.querySelector('.plan-photos')?.scrollIntoView({ block: 'center' })); await f.waitForTimeout(200);
  await shot(f, '3-equipe-retirer-armee');
  await f.click('[data-req-photo-remove]'); await f.waitForTimeout(1500);
  const left = await f.$$eval('.plan-sheet .plan-photos img', (x) => x.length);
  if (left !== 1) errors.push('expected 1 photo after removal, got ' + left);
  // Provider sees it on its card.
  const a = await open('allo@exemple.fr', { width: 390, height: 844 });
  await a.waitForTimeout(1500);
  const seen = await a.$$eval('.job-photos img', (x) => x.length);
  if (seen < 1) errors.push('provider does not see the photo');
  await a.evaluate(() => document.querySelector('.job-photos')?.scrollIntoView({ block: 'center' })); await a.waitForTimeout(300);
  await shot(a, '4-prestataire-voit-la-photo');
  await a.click('.job-photos img'); await a.waitForTimeout(1200);
  await shot(a, '5-prestataire-photo-en-grand');
  await b.close(); srv.close(); fs.unlinkSync(IMG);
  if (errors.length) { console.log('ERREURS', errors); process.exit(1); }
  console.log('OK photo apres coup');
})().catch((e) => { console.error(e); process.exit(1); });
