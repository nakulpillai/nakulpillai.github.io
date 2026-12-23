# PartShelf

Parts, shelf locations and stock for a food service equipment sales and service company.

- `core.mjs`: all stock rules. Stock is added up from the transaction list and is never stored on its own.
- `app.js`, `style.css`, `index.html`: the screens. No build step and no dependencies.
- `sample.mjs`: made-up parts for trying the app.

- `shared.mjs`, `sheet/Code.gs`, `config.js`: shared stock, described below.

Until shared stock is set up, data is kept in the browser's `localStorage`, so each device has its own copy. The first visit starts with made-up test parts from `sample.mjs`.

## Connect a Google Sheet

1. Make a new, blank Google Sheet and name it.
2. In that sheet, open Extensions > Apps Script. Delete what is there, paste all of `sheet/Code.gs`, and save.
3. Choose `setup` in the bar at the top and press Run. Google asks for permission. As it is your own script, Google may say it is not verified: choose Advanced to continue.
4. Press Deploy > New deployment, and choose the type Web app. Set "Execute as" to **Me** and "Who has access" to **Anyone**. Deploy, and copy the web app link that ends in `/exec`.
5. Reload the sheet. Use PartShelf > Add a person to make an access code for yourself and each member of staff.
6. In PartShelf, press the gear at the top right, paste the link and your access code, and press Connect.

The same steps, with a button that copies the script, are in the app under the gear. Each device is connected this way. To skip the link on every device, put it in `config.js` and publish: then people enter only their code.

"Anyone" lets staff devices reach the script. Without an access code from the People tab, the script answers nothing.

- Anyone who can open the sheet can see the access codes, so share the sheet itself only with people you trust to manage it. Staff do not need it.
- To end someone's access, delete their row on the People tab.
- After changing `Code.gs`, use Deploy > Manage deployments > Edit > New version. The link stays the same.

## How sharing works

- The app is where stock is changed. The Stock, Parts, Shelves and History tabs are written by the script for reading, and edits to them are overwritten or ignored. For bulk edits, use Import CSV in the app.
- The hidden `_data` tab is the real record. Do not edit or delete it.
- Each save says which revision it was based on, and saves take turns. If someone saved first, the device gets the newer stock, checks the change again and retries.
- The script refuses any change that would take a shelf below zero, and sets the name and time on each entry itself.
- Devices check for changes every 30 seconds. Without a connection the last known stock can be read, but not changed.
- Every save reads the whole record, so saving slows down as history grows.

## Develop

Run the tests with `node --test` in this folder. To run the app, serve the repository root (`python3 -m http.server`) and open `/partshelf/`.
