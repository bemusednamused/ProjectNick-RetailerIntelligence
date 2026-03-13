const { chromium } = require('playwright');
(async () => {
  try {
    const browser = await chromium.launch();
    const page = await browser.newPage();
    const url = 'http://www.edelweiss.plus';
    const response = await page.goto(url, { timeout: 30000 });
    console.log('goto status:', response ? response.status() : 'no response');
    console.log('title:', await page.title());
    if (!require('fs').existsSync('outputs')) require('fs').mkdirSync('outputs');
    await page.screenshot({ path: 'outputs/edelweiss.png', fullPage: true });
    console.log('screenshot written: outputs/edelweiss.png');
    await browser.close();
  } catch (e) {
    console.error('error:', e.message);
  }
})();
