const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto('https://www.edelweiss.plus/', { waitUntil: 'domcontentloaded' });
  const selectors = ['.product', '.book', '.card', '.item', '.catalog .item', '.product-item', 'article', 'li', '.product-list', '.search-results', '.result-item', '.listing', '.media', '.product-grid', '.book-teaser', '.browse-results', '.search-row', '.grid', '.results'];
  for (const s of selectors) {
    const cnt = await p.$$eval(s, els => els.length).catch(() => 0);
    console.log(`${s}: ${cnt}`);
  }
  await b.close();
})();
