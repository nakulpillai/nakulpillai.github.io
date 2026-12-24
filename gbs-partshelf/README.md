# GBS PartShelf

Parts, shelf locations and stock for a food service equipment sales and service company.

- `core.mjs`: all stock rules. Stock is added up from the transaction list and is never stored on its own.
- `app.js`, `style.css`, `index.html`: the screens. No build step and no dependencies.
- `sample.mjs`: made-up parts for trying the app.

- `shared.mjs`, `google.mjs`: shared stock in Google Drive, described below.

Until shared stock is set up, data is kept in the browser's `localStorage`, so each device has its own copy. The first visit starts with made-up test parts from `sample.mjs`.

## Keep stock in a Google Sheet

1. Press the gear, then Connect Google Drive, and sign in.
2. Choose an existing Google Sheet. The app never makes a new file.
3. To add someone, share that sheet with them as an Editor. They connect the same way and choose the same sheet.

The app adds two tabs to the sheet and leaves its other tabs alone:

- **PartShelf**: the parts list, for reading. It is written again after every change, so edits made there are lost.
- **PartShelf log** (hidden): the real record. Do not change it. If it breaks, restore an earlier version of the sheet.

Sign-in uses the Google Cloud project of FD Dash (`google.mjs`). It needs the Drive and Sheets APIs turned on. While that project is in "Testing", every person must be on its list of test users. The app asks for `spreadsheets`, and `drive.metadata.readonly` to list the sheets to choose from.

## Import a spreadsheet

Press the gear, then choose a file under Import spreadsheet. It reads `.xlsx` and `.csv` files (`xlsx.mjs`). It uses the first tab with a "Part number" heading and a "Name" or "Quantity" heading.

- Parts are matched by part number. New ones are added, and blank cells change nothing.
- Quantities replace what is on that shelf. Parts not in the file stay as they are.
- If any row has a problem, nothing is imported.

## How sharing works

- The record is a list of changes that only grows. A row counts only if it was worked out from every row that counts before it, so two people cannot sell the same last part. The second device checks its change again and retries.
- Devices check for changes every 30 seconds. Google sign-ins last about an hour. After that the last known stock stays visible, and the next save or a press on Continue signs in again.
- Without a connection stock can be read, but not changed.

## Develop

Run the tests with `node --test` in this folder. To run the app, serve the repository root (`python3 -m http.server`) and open `/gbs-partshelf/`.
