// Onglet « Contrôles hayon » dans la barre du haut (22/12/2026) (21/11/2026) : Planning, Retours › Déjà traité, Bilan, menu Plus, Réglages, Sites.
// npx firebase emulators:exec --only firestore,auth --project suivi-prestations "node tests-regles/barre-hayon.e2e.js <dossier> [avant]"
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.join(__dirname, '..');
const OUT = process.argv[2] || path.join(__dirname, 'captures-bilan');
const BEFORE = process.argv[3] === 'avant'; // seulement les captures de l'ancienne page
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
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const now = new Date(); const TODAY = iso(now);
const inMonth = (offset, dayN) => iso(new Date(now.getFullYear(), now.getMonth() + offset, dayN));

const day = (n) => iso(new Date(now.getTime() - n * 864e5));
async function seed() {
  await put('comptes/fabian@city-drop.com', { role: 'admin', email: 'fabian@city-drop.com' });
  await put('config/reglages', { prestataires: ['Khalid', 'DHOLLIANDA'], sites: [{ nom: 'Saint-Cloud', adresse: 'Quai Carnot' }], flotte: [{ modele: 'Renault Master 2023', cubage: 20 }] });
  await put('prestataires/dhol', { nom: 'DHOLLIANDA', hayon: true, lavage: false, interventions: false, tarifs: [] });
  await put('prestataires/khalid', { nom: 'Khalid', lavage: true, interventions: true, tarifs: [] });
  const H = { 'GG-593-MC': 190, 'GH-101-AA': 178, 'GH-202-BB': 60 };
  for (const [plaque, n] of Object.entries(H)) await put('hayons/' + plaque.replace(/-/g, ''), { plaque, dernierControle: day(n) });
  await signUp('fabian@city-drop.com');
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  await seed();
  const srv = http.createServer((q, r) => {
    const f = path.join(ROOT, q.url === '/' ? 'index.html' : decodeURIComponent(q.url.split('?')[0])); fs.existsSync(f) ? r.end(fs.readFileSync(f)) : (r.statusCode = 404, r.end());
  }).listen(8765);
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const errors = [];
  async function open(opts) {
    const ctx = await b.newContext({ locale: 'fr-FR', timezoneId: 'Europe/Paris', ...opts });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => { errors.push(e.message); console.log('PAGEERROR', e.message); });
    await p.route('https://www.gstatic.com/firebasejs/**', (r) => r.fulfill({ contentType: 'text/javascript',
      body: fs.readFileSync(path.join(__dirname, 'node_modules/firebase', r.request().url().split('/').pop())) }));
    await p.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ contentType: 'text/css', body: '' }));
    await p.addInitScript(() => {
      let fb; Object.defineProperty(window, 'firebase', { configurable: true, get: () => fb, set: (v) => {
        fb = v; const init = v.initializeApp.bind(v);
        v.initializeApp = (c) => { const app = init(c); v.firestore().useEmulator('127.0.0.1', 8080); v.auth().useEmulator('http://127.0.0.1:9099', { disableWarnings: true }); return app; };
      } });
    });
    await p.goto('http://localhost:8765/'); await p.waitForSelector('#login input');
    await p.fill('#login input[type=email]', 'fabian@city-drop.com'); await p.fill('#login input[type=password]', 'secret123'); await p.click('#login button');
    await p.waitForTimeout(2200);
    return { p, ctx };
  }
  const go = async (p, v) => { await p.evaluate((x) => { location.hash = x; }, v); await p.waitForTimeout(1200); };
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };
  const ok = (m, c) => { console.log((c ? 'OK  ' : 'KO  ') + m); if (!c) errors.push(m); };
  for (const scheme of ['light', 'dark']) {
    const { p, ctx } = await open({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, colorScheme: scheme });
    const s = (n) => p.screenshot({ path: `${OUT}/ordi-${scheme}-${n}.png`, clip: { x: 0, y: 0, width: 1280, height: 300 } });
    await go(p, 'planning'); await s('1-barre');
    ok('ordi : onglet visible après Historique', await p.isVisible('nav.tabs > .tab-desk[data-view="hayon"]')
      && await p.evaluate(() => document.querySelector('nav.tabs [data-view="historique"]').nextElementSibling.dataset.view === 'hayon'));
    ok('ordi : badge urgent sur l\'onglet', (await p.textContent('#hayonTabBadge')) === '2' && await p.isVisible('#hayonTabBadge'));
    await p.click('nav.tabs > .tab-desk'); await p.waitForTimeout(900); await s('2-hayon-ouvert');
    ok('ordi : ouvre la page, Plus reste « Plus »', await p.isVisible('#view-hayon') && (await p.textContent('#navMoreLabel')) === 'Plus');
    await p.click('#navMore summary'); await p.waitForTimeout(500); await s('3-plus');
    ok('ordi : plus dans le menu Plus', !(await p.isVisible('#navMore .nav-menu [data-view="hayon"]')));
    await ctx.close();
  }
  for (const w of [1440, 1280, 1200, 1100, 1024, 900, 760]) {
    const { p, ctx } = await open({ viewport: { width: w, height: 700 }, deviceScaleFactor: 2 });
    await go(p, 'planning'); await p.screenshot({ path: `${OUT}/ordi-${w}.png`, clip: { x: 0, y: 0, width: w, height: 120 } });
    ok(`ordi ${w}px : rien ne déborde`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await ctx.close();
  }
  {
    const { p, ctx } = await open({ ...phone, colorScheme: 'light' });
    const s = (n) => p.screenshot({ path: `${OUT}/tel-${n}.png` });
    await go(p, 'planning'); await s('1-barre');
    ok('téléphone : pas d\'onglet en plus', !(await p.isVisible('nav.tabs > .tab-desk')));
    await go(p, 'hayon'); await s('2-hayon');
    ok('téléphone : Plus nommé « Contrôles hayon »', (await p.textContent('#navMoreLabel')) === 'Contrôles hayon');
    await ctx.close();
  }
  await b.close(); srv.close();
  if (errors.length) { console.log('ERREURS', errors); process.exit(1); }
  console.log('OK barre hayon');
})().catch((e) => { console.error(e); process.exit(1); });
