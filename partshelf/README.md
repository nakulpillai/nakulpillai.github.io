# PartShelf

Parts, shelf locations and stock for a food service equipment sales and service company.

- `core.mjs`: all stock rules. Stock is added up from the transaction list and is never stored on its own.
- `app.js`, `style.css`, `index.html`: the screens. No build step and no dependencies.
- `sample.mjs`: made-up parts for trying the app.

- `shared.mjs`, `shared/setup.sql`, `config.js`: shared stock, described below.

Until shared stock is set up, data is kept in the browser's `localStorage`, so each device has its own copy. The first visit starts with made-up test parts from `sample.mjs`.

## Set up shared stock

It uses a [Supabase](https://supabase.com) project of your own for the database and sign-in.

1. Create a Supabase project. Choose a region near you.
2. Open SQL Editor, paste all of `shared/setup.sql`, put your email and name in the two marked places near the top, and run it. Do not commit your copy.
3. Open Authentication and turn off new user sign-ups. Leave email confirmation on.
4. In Authentication > Users, add a user with the same email and a password, marked as confirmed.
5. Copy the project URL and the publishable (or `anon`) key into `config.js`. Both are safe to publish. Never use a `secret` or `service_role` key.
6. Publish, open PartShelf and sign in. If this device already has stock, the Parts page offers to share it.

To add someone: Data > People > Add a person, then create their user in Supabase as in step 4. Both are needed. Removing them under People ends their access.

## How sharing works

- Each save says which revision it was based on. If someone saved first, the device gets the newer stock, checks the change again and retries.
- The database refuses any change that would take a shelf below zero, and sets the name and time on each entry itself.
- Tables cannot be read or written directly. Only people on the list can call the functions.
- Devices check for changes every 15 seconds. Without a connection the last known stock can be read, but not changed.

## Develop

Run the tests with `node --test` in this folder. To run the app, serve the repository root (`python3 -m http.server`) and open `/partshelf/`.
