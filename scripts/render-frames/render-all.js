/* Re-render the 48 fallback frames of the scroll film.
   The home page renders the film LIVE from the 3D model; these JPEGs are only
   used when WebGL is unavailable or the live render fails — but regenerate
   them after changing the model so the fallback matches.

   Usage (from the project root):
     npm i three@0.160.0 puppeteer-core          # one-time, anywhere (cwd, project root or /tmp)
     CHROME_PATH=/path/to/chrome node scripts/render-frames/render-all.js
   Optional: THREE_DIR=/path/to/node_modules/three  FRAMES=48  PORT=8099          */
const puppeteer = require('puppeteer-core');
const fs = require('fs'), path = require('path'), http = require('http');

const ROOT = path.resolve(__dirname, path.basename(__dirname) === 'render-frames' ? '../..' : '..');
const OUT = path.join(ROOT, 'assets/frames/explode');
const N = parseInt(process.env.FRAMES || '48', 10);
const PORT = parseInt(process.env.PORT || '8099', 10);

function find(cands) { return cands.find(p => p && fs.existsSync(p)); }
const THREE_DIR = find([process.env.THREE_DIR, path.join(process.cwd(), 'node_modules/three'),
  path.join(ROOT, 'node_modules/three'), '/tmp/node_modules/three']);
const CHROME = find([process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:/Program Files/Google/Chrome/Application/chrome.exe']);
if (!THREE_DIR) { console.error('three@0.160.0 not found — run: npm i three@0.160.0 (or set THREE_DIR)'); process.exit(1); }
if (!CHROME)    { console.error('Chrome/Chromium not found — set CHROME_PATH'); process.exit(1); }

const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.jpg':'image/jpeg', '.png':'image/png', '.svg':'image/svg+xml' };
const server = http.createServer((req, res) => {           // tiny static server rooted at the project
  const f = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});

(async () => {
  await new Promise(r => server.listen(PORT, r));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.setRequestInterception(true);
  page.on('request', req => {                                  // serve three.js locally instead of unpkg
    const u = req.url();
    if (u.includes('unpkg.com/three')) {
      const rel = u.split('three@0.160.0/')[1] || '';
      const file = path.join(THREE_DIR, rel);
      if (fs.existsSync(file)) return req.respond({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fs.readFileSync(file, 'utf8') });
    }
    req.continue();
  });
  await page.goto(`http://localhost:${PORT}/scripts/render-frames/render-frames.html`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction('window.__ready === true', { timeout: 60000 });
  fs.mkdirSync(OUT, { recursive: true });
  for (let i = 0; i < N; i++) {
    const data = await page.evaluate(p => window.__renderFrame(p), i / (N - 1));
    fs.writeFileSync(path.join(OUT, `frame-${String(i + 1).padStart(3, '0')}.jpg`), Buffer.from(data.split(',')[1], 'base64'));
    if ((i + 1) % 12 === 0) console.log('rendered', i + 1, '/', N);
  }
  console.log('page errors:', errors.length ? errors : 'none');
  await browser.close(); server.close();
})().catch(e => { console.error('ERR:', e.message); process.exit(1); });
