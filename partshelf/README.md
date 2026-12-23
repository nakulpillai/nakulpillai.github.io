# PartShelf

Parts, shelf locations and stock for a food service equipment sales and service company.

- `core.mjs`: all stock rules. Stock is added up from the transaction list and is never stored on its own.
- `app.js`, `style.css`, `index.html`: the screens. No build step and no dependencies.
- `sample.mjs`: made-up parts for trying the app.

Data is kept in the browser's `localStorage`, so each device has its own copy. Use Data > Download backup to move or protect it.

Run the tests with `node --test` in this folder. To run the app, serve the repository root (`python3 -m http.server`) and open `/partshelf/`.
