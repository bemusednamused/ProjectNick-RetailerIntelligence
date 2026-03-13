const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const SEARCH_TERM = 'art';
const MAX_BOOKS = 50;
const OUTPUT_CSV = 'matrixify_import.csv';
const COVER_DIR = 'covers';
const STORAGE_STATE = 'edelweiss_auth.json';

if (!fs.existsSync(STORAGE_STATE)) {
  throw new Error(`${STORAGE_STATE} not found; run playwright_login_pause.js first and save auth state.`);
}
if (!fs.existsSync(COVER_DIR)) fs.mkdirSync(COVER_DIR, { recursive: true });

function quoteCsv(v) {
  if (v == null) return '';
  const s = `${v}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

(async () => {
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({ storageState: STORAGE_STATE, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const searchUrl = `https://www.edelweiss.plus/?keywords=${encodeURIComponent(SEARCH_TERM)}`;
  console.log('Search:', searchUrl);
  await page.goto(searchUrl, { timeout: 60000, waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);

  const cardSelectorCandidates = ['.bookCard', '.product-card', '.book-item', '.grid-item', '.search-result-item', '.result-item', '.search-list li', 'article', 'ul li'];
  let cards = [];
  for (const sel of cardSelectorCandidates) {
    cards = await page.$$(sel);
    if (cards.length > 0) {
      console.log('Using selector:', sel, 'count:', cards.length);
      break;
    }
  }

  if (!cards.length) {
    const body = await page.content();
    console.log('No cards found. snapshot length:', body.length);
    throw new Error('No book cards found; inspect the DOM selector on the logged-in search page.');
  }

  const rows = [];
  for (let i = 0; i < Math.min(cards.length, MAX_BOOKS); i++) {
    const card = cards[i];
    const title = await card.$eval('h1,h2,h3,.title,.book-title', e => e.textContent.trim()).catch(() => '');
    const link = await card.$eval('a', a => a.href).catch(() => '');
    const price = await card.$eval('.price,.prc,.book-price', e => e.textContent.trim()).catch(() => '');
    const isbn = await card.$eval('*:is(.isbn)', e => e.textContent.trim()).catch(() => '');
    const description = await card.$eval('.description,.summary,.blurb', e => e.innerHTML.trim()).catch(() => '');

    let imageUrl = await card.$eval('img', i => i.getAttribute('data-src') || i.src).catch(() => '');
    if (imageUrl.startsWith('//')) imageUrl = 'https:' + imageUrl;
    if (imageUrl.includes('width=150')) imageUrl = imageUrl.replace(/width=150/g, 'width=800');
    if (imageUrl && !imageUrl.match(/^https?:\/\//)) {
      try {
        imageUrl = new URL(imageUrl, searchUrl).toString();
      } catch (err) {
        // ignore
      }
    }

    let imageFile = '';
    if (imageUrl) {
      try {
        const urlObj = new URL(imageUrl);
        const ext = path.extname(urlObj.pathname).split('?')[0] || '.jpg';
        imageFile = path.join(COVER_DIR, `book_${String(i + 1).padStart(2, '0')}${ext}`);
        const res = await page.request.get(imageUrl);
        const buf = await res.body();
        fs.writeFileSync(imageFile, buf);
      } catch (err) {
        console.warn('Image download failed', imageUrl, err.message);
      }
    }

    rows.push({
      Handle: `edelweiss-${i + 1}`,
      Title: title || '',
      BodyHTML: description || '',
      Vendor: 'Edelweiss',
      Type: 'Book',
      Tags: 'book',
      Published: 'TRUE',
      VariantSKU: isbn || '',
      VariantPrice: price || '',
      VariantBarcode: isbn || '',
      ImageSrc: imageUrl || '',
      ImageFile: imageFile || '',
      ISBN13: isbn || '',
    });
  }

  await context.close();
  await browser.close();

  const headers = ['Handle','Title','BodyHTML','Vendor','Type','Tags','Published','VariantSKU','VariantPrice','VariantBarcode','ImageSrc','ImageFile','ISBN13'];
  const csvText = [headers.join(','), ...rows.map(r => headers.map(h => quoteCsv(r[h])).join(','))].join('\n');
  fs.writeFileSync(OUTPUT_CSV, csvText, 'utf8');
  console.log('Wrote', OUTPUT_CSV, 'rows', rows.length);
})();