const { chromium } = require('playwright');
const readline = require('readline');

function waitForEnter(prompt) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(prompt, () => { rl.close(); resolve(); });
  });
}

(async () => {
  const browser = await chromium.launch({ headless: false });
  const page = await browser.newPage();

  try {
    await page.goto('https://www.edelweiss.plus', { timeout: 60000 });

    const loginLocator = page.locator('text=Log in');
    if (await loginLocator.count() > 0) {
      await loginLocator.click();
      await page.waitForSelector('form', { timeout: 30000 });
      console.log('Login form is visible; please enter credentials manually in browser.');
    } else {
      console.log('Login button was not found. Assuming already logged in or already in authenticated session.');
    }

    await waitForEnter('Once you are logged in and ready, press Enter in this terminal to continue... ');

    await page.context().storageState({ path: 'edelweiss_auth.json' });
    console.log('storage state saved: edelweiss_auth.json');

    if (!require('fs').existsSync('outputs')) require('fs').mkdirSync('outputs');
    await page.screenshot({ path: 'outputs/edelweiss_after_manual_login.png', fullPage: true });
    console.log('screenshot written: outputs/edelweiss_after_manual_login.png');
  } catch (e) {
    console.error('error:', e.message);
    process.exit(1);
  } finally {
    await browser.close();
  }
})();