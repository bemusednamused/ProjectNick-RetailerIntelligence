const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { chromium } = require('playwright');
const XLSX = require('xlsx');
const { google } = require('googleapis');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

function ask(question) {
  return new Promise(resolve => rl.question(question, resolve));
}

function properCase(str) {
  return str
    .toLowerCase()
    .split(/\s+/)
    .map(tok => tok.charAt(0).toUpperCase() + tok.slice(1))
    .join(' ');
}

function normalizeImageUrl(rawUrl) {
  if (!rawUrl) return '';

  let imageUrl = rawUrl;
  if (imageUrl.startsWith('//')) imageUrl = `https:${imageUrl}`;

  try {
    const parsed = new URL(imageUrl);
    parsed.searchParams.set('width', '800');
    return parsed.toString();
  } catch {
    if (/([?&])width=\d+/i.test(imageUrl)) {
      return imageUrl.replace(/([?&]width=)\d+/i, '$1800');
    }
    return imageUrl.includes('?') ? `${imageUrl}&width=800` : `${imageUrl}?width=800`;
  }
}

const STORAGE_STATE = 'edelweiss_auth.json';
const SEARCH_URL = 'https://www.edelweiss.plus/?keywords=art';
const OUTPUT_XLSX = 'Products.xlsx';
const SHEET_NAME = 'Products';
const MAX_BOOKS = 50;
const DRIVE_FOLDER_NAME = process.env.DRIVE_FOLDER_NAME || 'Edelweiss_Downloads';
const CREDENTIALS_FILE = 'credentials.json';
const TOKEN_FILE = 'token.json';
const SELECTION_SPREADSHEET_NAME = process.env.SELECTION_SPREADSHEET_NAME || 'Edelweiss_Selections';
const SELECTION_SHEET_TAB = process.env.SELECTION_SHEET_TAB || 'Selections';

if (!fs.existsSync(STORAGE_STATE)) {
  throw new Error(`${STORAGE_STATE} not found. Run playwright_login_pause.js first.`);
}

if (!fs.existsSync('covers')) fs.mkdirSync('covers', { recursive: true });

function quoteCsv(v) {
  const s = `${v || ''}`;
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function parseSelectionRows(lines) {
  const isbnSet = new Set();
  const titleTerms = [];

  for (const line of lines) {
    const normalized = line.toLowerCase();
    if (normalized.startsWith('isbn:')) {
      const value = line.slice(5).trim().replace(/[^0-9xX]/g, '');
      if (value) isbnSet.add(value.toUpperCase());
      continue;
    }
    if (normalized.startsWith('title:')) {
      const value = line.slice(6).trim().toLowerCase();
      if (value) titleTerms.push(value);
      continue;
    }

    const maybeIsbn = line.replace(/[^0-9xX]/g, '');
    if (maybeIsbn.length >= 10 && maybeIsbn.length <= 13) {
      isbnSet.add(maybeIsbn.toUpperCase());
    } else {
      titleTerms.push(line.toLowerCase());
    }
  }

  return { isbnSet, titleTerms };
}

function matchesSelectionCriteria(criteria, title, isbn) {
  const hasCriteria = criteria.isbnSet.size > 0 || criteria.titleTerms.length > 0;
  if (!hasCriteria) return true;

  const normalizedIsbn = (isbn || '').replace(/[^0-9xX]/g, '').toUpperCase();
  const normalizedTitle = (title || '').toLowerCase();

  if (normalizedIsbn && criteria.isbnSet.has(normalizedIsbn)) return true;
  return criteria.titleTerms.some(term => normalizedTitle.includes(term));
}

async function loadDriveClient() {
  if (!fs.existsSync(CREDENTIALS_FILE)) {
    throw new Error('Missing credentials.json for Google API.');
  }
  const creds = JSON.parse(fs.readFileSync(CREDENTIALS_FILE, 'utf8'));
  const { client_secret, client_id, redirect_uris } = creds.installed || creds.web;
  const oAuth2Client = new google.auth.OAuth2(client_id, client_secret, redirect_uris[0]);

  if (fs.existsSync(TOKEN_FILE)) {
    oAuth2Client.setCredentials(JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8')));
  } else {
    const authUrl = oAuth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: [
        'https://www.googleapis.com/auth/drive.file',
        'https://www.googleapis.com/auth/spreadsheets',
      ],
      response_type: 'code',
    });
    console.log('Authorize this app at:', authUrl);
    const code = await ask('Enter the authorization code: ');
    const { tokens } = await oAuth2Client.getToken(code.trim());
    oAuth2Client.setCredentials(tokens);
    fs.writeFileSync(TOKEN_FILE, JSON.stringify(tokens, null, 2));
    console.log('Saved token to', TOKEN_FILE);
  }
  return {
    drive: google.drive({ version: 'v3', auth: oAuth2Client }),
    sheets: google.sheets({ version: 'v4', auth: oAuth2Client }),
  };
}

async function findOrCreateFolder(drive, folderName) {
  console.log('Checking Drive folder:', folderName);
  const res = await drive.files.list({ q: `mimeType='application/vnd.google-apps.folder' and name='${folderName}' and trashed=false`, fields: 'files(id,name)' });
  if (res.data.files && res.data.files.length) {
    console.log('Using existing Drive folder:', folderName);
    return res.data.files[0].id;
  }
  const folder = await drive.files.create({ requestBody: { name: folderName, mimeType: 'application/vnd.google-apps.folder' }, fields: 'id' });
  console.log('Created Drive folder:', folderName);
  return folder.data.id;
}

async function uploadToDrive(drive, folderId, localPath, fileName) {
  console.log('Uploading to Drive folder id:', folderId);
  const existing = await drive.files.list({ q: `name='${fileName}' and '${folderId}' in parents and trashed=false`, fields: 'files(id,name)' });
  if (existing.data.files.length) {
    await drive.files.update({ fileId: existing.data.files[0].id, media: { body: fs.createReadStream(localPath) } });
    console.log('Overwritten', fileName);
  } else {
    await drive.files.create({ requestBody: { name: fileName, parents: [folderId] }, media: { body: fs.createReadStream(localPath) }, fields: 'id' });
    console.log('Uploaded', fileName);
  }
}

async function ensureSelectionTabAndTemplate(sheets, spreadsheetId) {
  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets(properties(title))',
  });

  const hasTab = (meta.data.sheets || []).some(
    s => s.properties && s.properties.title === SELECTION_SHEET_TAB
  );

  if (!hasTab) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: [{ addSheet: { properties: { title: SELECTION_SHEET_TAB } } }],
      },
    });
    console.log(`Created sheet tab: ${SELECTION_SHEET_TAB}`);
  }

  let hasValues = false;
  try {
    const existing = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${SELECTION_SHEET_TAB}!A1:B2`,
    });
    hasValues = Array.isArray(existing.data.values) && existing.data.values.length > 0;
  } catch {
    hasValues = false;
  }

  if (!hasValues) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `${SELECTION_SHEET_TAB}!A1:B4`,
      valueInputOption: 'RAW',
      requestBody: {
        values: [
          ['Type', 'Value'],
          ['isbn', '9781234567890'],
          ['title', 'your title keyword'],
          ['', ''],
        ],
      },
    });
    console.log(`Seeded template rows in tab: ${SELECTION_SHEET_TAB}`);
  }
}

async function findOrCreateSelectionSpreadsheet(drive, sheets, folderId) {
  const query =
    `mimeType='application/vnd.google-apps.spreadsheet' and name='${SELECTION_SPREADSHEET_NAME}' ` +
    `and '${folderId}' in parents and trashed=false`;
  const found = await drive.files.list({ q: query, fields: 'files(id,name)' });

  if (found.data.files && found.data.files.length) {
    console.log('Using selection sheet:', SELECTION_SPREADSHEET_NAME);
    const spreadsheetId = found.data.files[0].id;
    await ensureSelectionTabAndTemplate(sheets, spreadsheetId);
    return spreadsheetId;
  }

  const created = await drive.files.create({
    requestBody: {
      name: SELECTION_SPREADSHEET_NAME,
      mimeType: 'application/vnd.google-apps.spreadsheet',
      parents: [folderId],
    },
    fields: 'id',
  });

  const spreadsheetId = created.data.id;
  console.log('Created selection sheet:', SELECTION_SPREADSHEET_NAME);
  await ensureSelectionTabAndTemplate(sheets, spreadsheetId);

  console.log(`Add your selections in Google Sheet '${SELECTION_SPREADSHEET_NAME}' tab '${SELECTION_SHEET_TAB}'.`);
  return spreadsheetId;
}

async function loadSelectionCriteriaFromSheet(drive, sheets, folderId) {
  const spreadsheetId = await findOrCreateSelectionSpreadsheet(drive, sheets, folderId);
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${SELECTION_SHEET_TAB}!A2:B`,
  });

  const rows = response.data.values || [];
  const lines = rows
    .map(cols => {
      const type = `${cols[0] || ''}`.trim().toLowerCase();
      const value = `${cols[1] || ''}`.trim();
      if (!type || !value) return '';
      if (type === 'isbn') return `isbn:${value}`;
      if (type === 'title') return `title:${value}`;
      return '';
    })
    .filter(Boolean);

  return parseSelectionRows(lines);
}

(async () => {
  let browser;
  let context;

  try {
    console.log('Starting scrape:', SEARCH_URL);
    const { drive, sheets } = await loadDriveClient();
    const folderId = await findOrCreateFolder(drive, DRIVE_FOLDER_NAME);
    const selectionCriteria = await loadSelectionCriteriaFromSheet(drive, sheets, folderId);
    const hasSelectionCriteria = selectionCriteria.isbnSet.size > 0 || selectionCriteria.titleTerms.length > 0;
    if (!hasSelectionCriteria) {
      throw new Error(
        `No selection entries found in Google Sheet '${SELECTION_SPREADSHEET_NAME}' tab '${SELECTION_SHEET_TAB}'. Add rows first.`
      );
    }
    console.log(
      `Selection mode ON (${selectionCriteria.isbnSet.size} ISBN, ${selectionCriteria.titleTerms.length} title term)`
    );
    console.log(`Using selection source: Google Sheet '${SELECTION_SPREADSHEET_NAME}'`);

    browser = await chromium.launch({ headless: true });
    context = await browser.newContext({ storageState: STORAGE_STATE });
    const page = await context.newPage();
    await page.goto(SEARCH_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(1500);

    const cardSelector = '.bookCard,.product-card,.book-item,.search-result-item,.result-item,li';
    const cards = await page.$$(cardSelector);
    if (!cards.length) throw new Error('No book cards found; verify user is logged in and selector works.');

    const books = [];
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      let title = (await c.$eval('h1,h2,h3,.title,.book-title,.product-title', el => el.textContent.trim()).catch(() => '')) || '';
      const price = (await c.$eval('.price,.product-price,.sale-price', el => el.textContent.trim()).catch(() => '')) || '';
      const desc = (await c.$eval('.description,.summary,.blurb', el => el.innerHTML.trim()).catch(() => '')) || '';
      let isbn = (await c.$eval('.isbn', el => el.textContent.trim()).catch(() => '')) || '';
      if (!title) {
        const text = (await c.innerText().catch(() => '')).trim();
        title = text ? text.split('\n')[0].trim() : '';
      }
      if (!title) {
        title = `Edelweiss Book ${i + 1}`;
      }
      if (!isbn) {
        const text = await c.innerText();
        const m = text.match(/97[89][\-\s]?[0-9]{1,5}[\-\s]?[0-9]+[\-\s]?[0-9]+[\-\s]?[0-9]/);
        isbn = m ? m[0].replace(/[\s-]/g, '') : '';
      }

      if (!matchesSelectionCriteria(selectionCriteria, title, isbn)) {
        continue;
      }

      let imageUrl = (await c.$eval('img', i => i.getAttribute('data-src') || i.src).catch(() => '')) || '';
      imageUrl = normalizeImageUrl(imageUrl);

      let imageFile = '';
      if (imageUrl) {
        try {
          const imagePath = path.join('covers', `book_${String(i + 1).padStart(2, '0')}${path.extname(new URL(imageUrl).pathname) || '.jpg'}`);
          const resp = await page.request.get(imageUrl);
          fs.writeFileSync(imagePath, await resp.body());
          imageFile = imagePath;
        } catch (err) {
          console.warn('Image download failed', err.message);
        }
      }

      books.push({
        Handle: `edelweiss-${i + 1}`,
        Title: properCase(title),
        'Body HTML': desc,
        Vendor: 'Edelweiss',
        Type: 'Book',
        Tags: 'book',
        Published: 'TRUE',
        'Variant SKU': isbn,
        'Variant Price': price,
        'Variant Barcode': isbn,
        'Image Src': imageUrl,
      });

      if (books.length >= MAX_BOOKS) {
        break;
      }
    }

    if (!books.length && hasSelectionCriteria) {
      throw new Error(
        `No books matched selection criteria in Google Sheet '${SELECTION_SPREADSHEET_NAME}' tab '${SELECTION_SHEET_TAB}'.`
      );
    }

    await context.close();
    await browser.close();

    const ws = XLSX.utils.json_to_sheet(books, { header: ['Handle','Title','Body HTML','Vendor','Type','Tags','Published','Variant SKU','Variant Price','Variant Barcode','Image Src'] });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, SHEET_NAME);
    XLSX.writeFile(wb, OUTPUT_XLSX);
    console.log('Saved', OUTPUT_XLSX);

    await uploadToDrive(drive, folderId, path.resolve(OUTPUT_XLSX), OUTPUT_XLSX);
    console.log('Completed successfully.');
  } catch (err) {
    console.error('Run failed:', err.message);
    process.exitCode = 1;
  } finally {
    if (context) await context.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    rl.close();
  }
})();