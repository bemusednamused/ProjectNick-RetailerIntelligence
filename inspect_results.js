const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const p = await browser.newPage();
  const q = 'art';
  const searchUrl = `https://www.edelweiss.plus/?keywords=${encodeURIComponent(q)}`;
  console.log('searchUrl', searchUrl);
  await p.goto(searchUrl, { waitUntil: 'domcontentloaded' });

  const all = await p.$$eval('*', els => els.map(el => ({tag: el.tagName, cls: el.className, id: el.id})).slice(0, 120));
  console.log('first 120 elements', all);

  const possible = ['.product', '.book', '.grid', '.item', '.tile', '.search-result', '.results', '.result', '.productTile', '.item-grid', '.list-item', '.result-item'];
  for (const sel of possible) {
    const cnt = await p.$$eval(sel, els => els.length).catch(() => 0);
    console.log(sel, cnt);
  }

  await browser.close();
})();