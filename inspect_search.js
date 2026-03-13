const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const p = await browser.newPage();
  await p.goto('https://www.edelweiss.plus/', { waitUntil: 'domcontentloaded' });

  const searchForm = await p.$('#main-site-search');
  const action = searchForm ? await searchForm.evaluate(f => f.action ? f.action : '') : '';
  console.log('search form action', action);

  const searchInput = await p.$('#main-site-search input[type=search], #main-site-search input[name=q]');
  const inputName = searchInput ? await searchInput.evaluate(i => i.name ? i.name : '') : '';
  console.log('search input name', inputName);

  await browser.close();
})();