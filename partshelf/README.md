# PartShelf

Parts, shelf locations and stock for a food service equipment sales and service company.

- `core.mjs`: all stock rules. Stock is added up from the transaction list and is never stored on its own.
- `app.js`, `style.css`, `index.html`: the screens. No build step and no dependencies.
- `sample.mjs`: made-up parts for trying the app.

- `shared.mjs`, `google.mjs`: shared stock in Google Drive, described below.

Until shared stock is set up, data is kept in the browser's `localStorage`, so each device has its own copy. The first visit starts with made-up test parts from `sample.mjs`.

## Share stock with Google Drive

1. Press the gear, then Connect Google Drive, and choose your Google account. PartShelf makes one file in your Drive, "PartShelf stock (do not edit)".
2. Under People, enter a Google email and press Invite. Google sends that person an email with a link.
3. They open the link in the email and sign in with the same account.

Your other devices need only step 1: they find the same file.

Sign-in uses the Google Cloud project of FD Dash (`google.mjs`). It needs the Drive and Sheets APIs turned on. While that project is in "Testing", every person must be on its list of test users.

## How sharing works

- The file is a list of changes that only grows. A row counts only if it was worked out from every row that counts before it, so two people cannot sell the same last part. The second device checks its change again and retries.
- The owner gives PartShelf access only to the file it makes. Invited people also allow Google Sheets, because Google has no narrower permission for opening a file someone else made.
- Everyone invited can change the file, so invite only people you trust. Editing it by hand can break it. Drive keeps earlier versions.
- Devices check for changes every 30 seconds. Google sign-ins last about an hour. After that the last known stock stays visible, and the next save or a press on Continue signs in again.
- Without a connection stock can be read, but not changed.

## Develop

Run the tests with `node --test` in this folder. To run the app, serve the repository root (`python3 -m http.server`) and open `/partshelf/`.
