// Google sign-in. Uses the same Google project as FD Dash, which already allows this website.
const CLIENT = '404841731810-l4i8ds6l3p36mhqn4ppk100ehjmdalo8.apps.googleusercontent.com', KEY = 'partshelf:token';
// The owner gives access only to the file PartShelf makes. Someone invited must also allow Google Sheets,
// because that is the only way Google lets an app open a file made by another person.
const OWN = 'https://www.googleapis.com/auth/drive.file', JOIN = OWN + ' https://www.googleapis.com/auth/spreadsheets';
const problem = (message, kind) => Object.assign(new Error(message), { kind });

let library;
/** Load early: a sign-in window opened long after a press is blocked by the browser. */
export function prepare() {
  library ??= new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = ok;
    s.onerror = () => { library = null; s.remove(); no(problem('Google sign-in could not load. Check your connection.', 'offline')); };
    document.head.append(s);
  });
  library.catch(() => {});
  return library;
}

/** A working token. Without `ask`, never opens a window: it fails with kind "expired" instead. */
export async function getToken({ ask, join, hint, not } = {}) {
  let t = null;
  try { t = JSON.parse(sessionStorage.getItem(KEY)); } catch { /* ask again */ }
  if (t && t.token !== not && t.until > Date.now() + 60000 && (!join || t.join)) return t.token;
  if (!ask) throw problem('Your Google sign-in has run out.', 'expired');
  await prepare();
  const { oauth2 } = google.accounts, scope = join ? JOIN : OWN;
  return new Promise((ok, no) => {
    oauth2.initTokenClient({
      client_id: CLIENT, scope, include_granted_scopes: false, ...(hint && { login_hint: hint }),
      callback: (r) => {
        if (r.error) return no(problem(r.error === 'access_denied' ? 'Google did not give access. If it says the app is being tested, this account has to be added as a tester first.' : 'Google sign-in did not finish. Try again.', 'expired'));
        if (!oauth2.hasGrantedAllScopes(r, ...scope.split(' '))) return no(problem('PartShelf needs every box ticked on the Google page. Try again and tick them all.', 'expired'));
        sessionStorage.setItem(KEY, JSON.stringify({ token: r.access_token, until: Date.now() + r.expires_in * 1000, join: !!join }));
        ok(r.access_token);
      },
      error_callback: (e) => no(problem(e.type === 'popup_failed_to_open' ? 'The browser blocked the Google window. Allow pop-ups for this site and try again.' : 'The Google window was closed before sign-in finished.', 'expired')),
    }).requestAccessToken({ prompt: hint ? '' : 'select_account' });
  });
}
export const dropToken = () => sessionStorage.removeItem(KEY);
