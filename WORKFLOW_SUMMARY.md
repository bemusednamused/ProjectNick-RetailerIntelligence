# Project Nick – Edelweiss to Matrixify Workflow

## What this automation does
- Scrapes books from Edelweiss search results.
- Converts titles to Proper Case.
- Forces image URLs to width=800.
- Builds `Products.xlsx` with `Products` sheet for Matrixify/Shopify.
- Uploads/overwrites `Products.xlsx` to Google Drive folder `Edelweiss_Downloads`.
- Filters books by your Google Sheet selections (so only chosen books are exported).

## Main files
- `scrape_to_xlsx_drive.js` – core scraper/export/upload script.
- `run_all.ps1` – one-command PowerShell runner.
- `books.bat` – double-click launcher.
- `credentials.json` – Google OAuth client file (local only, ignored by git).
- `token.json` – Google OAuth token (local only, ignored by git).

## Weekly run (recommended)
1. Open your Google Sheet `Edelweiss_Selections` (tab: `Selections`).
2. Add or update rows in columns A/B:
   - `isbn | 978...`
   - `title | keyword`
3. Save the sheet.
4. Run from project folder:
   - Double-click `books.bat`
   - or run `./books.bat` in PowerShell.

## Google Sheet selection format
- Spreadsheet name: `Edelweiss_Selections`
- Tab name: `Selections`
- Header row:
  - `Type` in A1
  - `Value` in B1
- Data rows:
  - `isbn` + ISBN value in column B
  - `title` + title keyword in column B

Only books matching these rules are exported.

## First-time auth / token reset
If OAuth scopes change or auth breaks:
1. Delete token:
   - `Remove-Item .\token.json -Force`
2. Run:
   - `./books.bat`
3. Open the auth URL shown in terminal.
4. Approve access.
5. Paste the authorization `code=` value back into terminal.

## Common commands
- Run full pipeline:
  - `./books.bat`
- Direct script run:
  - `node scrape_to_xlsx_drive.js`
- Open project folder:
  - `cd C:\Projects\ProjectNick-RetailerIntelligence`

## Troubleshooting
- "No selection entries found":
  - Add rows to `Edelweiss_Selections` tab `Selections`.
- "No books matched selection criteria":
  - Your selected ISBN/title keywords didn’t match current Edelweiss results.
- Google API disabled errors:
  - Enable Drive API and Sheets API in the same Google Cloud project used by `credentials.json`.
- Matrixify unknown columns:
  - Use latest generated file from this script (headers already fixed).

## GitHub backup (version history)
Current repo is initialized locally. To publish:
1. Set git identity (once):
   - `git config --global user.name "Your Name"`
   - `git config --global user.email "you@example.com"`
2. Commit:
   - `git add .`
   - `git commit -m "Initial working scraper and upload pipeline"`
3. Create empty GitHub repo on website.
4. Push:
   - `git branch -M main`
   - `git remote add origin https://github.com/<your-username>/ProjectNick-RetailerIntelligence.git`
   - `git push -u origin main`
