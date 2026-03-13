const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const url = 'https://www.edelweiss.plus/';

function escapeCsv(value) {
  if (value == null) return '';
  const str = value.toString();
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  console.log('Go to', url);
  await page.goto(url, { timeout: 60000, waitUntil: 'domcontentloaded' });

  const cardSelectors = [
    '.products-grid .product',
    'article.product',
    'li.product',
    '.product',
    '.book-item',
    '.grid-item',
    '.product-item',
    '.catalogue-item',
  ];

  let cards = [];
  for (const sel of cardSelectors) {
    cards = await page.$$(sel);
    if (cards.length >= 1) {
      console.log('Found', cards.length, 'cards with selector', sel);
      break;
    }
  }

  if (!cards.length) {
    throw new Error('No product cards found; please inspect selector on site.');
  }

  const links = [];
  for (const card of cards) {
    const link = await card.getAttribute('href');
    if (link) {
      links.push(new URL(link, url).toString());
    } else {
      const a = await card.$('a');
      if (a) {
        const href = await a.getAttribute('href');
        if (href) links.push(new URL(href, url).toString());
      }
    }
    if (links.length >= 50) break;
  }

  // dedupe while preserving order
  const uniqueLinks = Array.from(new Set(links)).slice(0, 50);
  console.log('Links to scrape:', uniqueLinks.length);

  const data = [];
  if (!fs.existsSync('covers')) fs.mkdirSync('covers', { recursive: true });

  for (let idx = 0; idx < uniqueLinks.length; idx++) {
    const itemUrl = uniqueLinks[idx];
    console.log(`Scraping ${idx + 1}/${uniqueLinks.length}: ${itemUrl}`);

    const productPage = await browser.newPage();
    await productPage.goto(itemUrl, { timeout: 60000, waitUntil: 'domcontentloaded' });
    await productPage.waitForTimeout(1000);

    const title = await productPage.$eval('h1, .product-title, .title', el => el.textContent.trim(), { timeout: 5000 }).catch(()=> '');
    const price = await productPage.$eval('.price, .product-price, .sale-price', el => el.textContent.trim(), { timeout: 5000 }).catch(()=> '');
    let description = await productPage.$eval('.description, .product-description, #description', el => el.innerHTML.trim(), { timeout: 5000 }).catch(()=> '');
    if (!description) {
      description = await productPage.$eval('p', el => el.outerHTML.trim(), { timeout: 5000 }).catch(()=> '');
    }

    const isbnRaw = await productPage.$eval('text=ISBN-13, text=ISBN', el => el.textContent, { timeout: 5000 }).catch(()=> '');
    let isbn13 = '';
    if (isbnRaw) {
      const m = isbnRaw.match(/\b97[89][-–\s]?[0-9]{1,5}[-–\s]?[0-9]+[-–\s]?[0-9]+[-–\s]?[0-9]/);
      if (m) isbn13 = m[0];
    }

    // try extra parse from details area
    if (!isbn13) {
      const allText = await productPage.content();
      const m = allText.match(/ISBN(?:-13)?:?\s*([0-9\-\s]+)/i);
      if (m) isbn13 = m[1].replace(/[\s-]/g, '');
    }

    let imageUrl = await productPage.$eval('img[data-src], img[src]', img => img.getAttribute('data-src') || img.getAttribute('src'), { timeout: 5000 }).catch(()=> '');
    if (imageUrl && imageUrl.startsWith('//')) imageUrl = 'https:' + imageUrl;
    if (imageUrl && imageUrl.includes('width=150')) {
      imageUrl = imageUrl.replace(/width=150/g, 'width=800');
    }
    if (imageUrl && !imageUrl.match(/^https?:\/\//)) {
      imageUrl = new URL(imageUrl, itemUrl).toString();
    }

    let imageFile = '';
    if (imageUrl) {
      try {
        const urlObj = new URL(imageUrl);
        const ext = path.extname(urlObj.pathname).split('?')[0] || '.jpg';
        imageFile = `covers/book_${idx + 1}${ext}`;
        const w = await productPage.request.get(imageUrl);
        const buffer = await w.body();
        fs.writeFileSync(imageFile, buffer);
      } catch (err) {
        console.error('Image download failed:', err.message);
      }
    }

    data.push({
      Handle: `edelweiss-${idx + 1}`,
      Title: title || '',
      BodyHTML: description || '',
      Vendor: 'Edelweiss',
      Type: 'Book',
      Tags: 'book',
      Published: 'TRUE',
      VariantSKU: isbn13 || '',
      VariantPrice: price || '',
      VariantBarcode: isbn13 || '',
      ImageSrc: imageUrl || '',
      ImageFile: imageFile || '',
      ISBN13: isbn13 || '',
    });

    await productPage.close();
  }

  await browser.close();

  const csvPath = 'matrixify_import.csv';
  const cols = ['Handle','Title','BodyHTML','Vendor','Type','Tags','Published','VariantSKU','VariantPrice','VariantBarcode','ImageSrc','ImageFile','ISBN13'];
  const header = cols.map(escapeCsv).join(',') + '\n';
  const rows = data.map(item => cols.map(c => escapeCsv(item[c])).join(',')).join('\n');
  fs.writeFileSync(csvPath, header + rows, 'utf8');
  console.log('Wrote', csvPath, 'with', data.length, 'rows.');
})();