// Turns a raw newsletter into text that is safe to send and links that are safe
// to publish. Email links often carry a token that identifies the subscriber.
import PostalMime from 'postal-mime';

const TRACKER_HOST = /^(click|clicks|link|links|track|tracking|trk|email|e|magic|list-manage)\.|\.(list-manage|convertkit-mail\d*|sendgrid|aweber)\.|(^|\.)beehiivstatus\.com$/i;
const TRACKER_PATH = /\/(redirect|r|unsubscribe|unsub|ss\/c|ls\/click|track|preferences|manage)(\/|$)/i;
const PRIVATE_PARAM = /^(utm_.*|_bhlid|authuser|email|e|m|j|r|token|jwt_token|subscriber.*|publication_id|post_id|isfreemail|triedredirect|fbclid|gclid|mc_eid|mc_cid|ck_subscriber_id|ref|s)$/i;
export const EMAIL = /[\w.+-]+(@|%40)[\w-]+(\.[\w-]+)+/gi;

/** Some trackers carry the real address inside the link, as base64. */
function unwrap(url) {
  for (const part of url.pathname.split('/')) {
    const inner = Buffer.from(part, 'base64url').toString();
    if (/^https?:\/\/[\x21-\x7e]+$/.test(inner)) return inner;
  }
  return null;
}

/** Returns a link with tracking removed, or null if it cannot be made safe. */
export function cleanUrl(raw, depth = 0) {
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
  if (TRACKER_HOST.test(url.hostname) || TRACKER_PATH.test(url.pathname)) {
    const inner = depth < 3 && unwrap(url);
    return inner ? cleanUrl(inner, depth + 1) : null;
  }
  for (const key of [...url.searchParams.keys()]) {
    if (PRIVATE_PARAM.test(key)) url.searchParams.delete(key);
  }
  // Anything still long and opaque may identify the reader.
  if ([...url.searchParams.values()].some((v) => v.length > 40)) return null;
  if (url.pathname.split('/').some((part) => /^[\w=-]{60,}$/.test(part) && !/-\w+-\w+-/.test(part))) return null;
  url.hash = '';
  return url.href.match(EMAIL) ? null : url.href;
}

export function htmlToText(html) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…' };
  const decode = (s) => s.replace(/&(#x?[\da-f]+|\w+);/gi, (all, code) => {
    if (code[0] !== '#') return entities[code.toLowerCase()] ?? all;
    const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
  return decode(html
    .replace(/<!--[\s\S]*?-->|<(style|script|head|title)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '$2 ( $1 ) ')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<br\b[^>]*>|<\/(p|div|tr|h[1-6]|ul|ol|table|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Replaces each URL with a numbered marker and removes email addresses. */
export function prepareText(raw) {
  const links = [];
  const text = raw
    .replace(/[\u00ad\u034f\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/https?:\/\/[^\s<>"'\])]+/g, (found) => {
      const url = cleanUrl(found.replace(/[.,;:!?]+$/, ''));
      if (!url) return '';
      let i = links.indexOf(url);
      if (i < 0) i = links.push(url) - 1;
      return `[link ${i + 1}]`;
    })
    .replace(EMAIL, '[email removed]')
    .replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  return { text, links };
}

/** Reads .eml, .html or plain text. Email details are filled in when present. */
export async function readNewsletter(buffer, filename = '') {
  if (/\.eml$/i.test(filename)) {
    const mail = await PostalMime.parse(buffer);
    return {
      raw: mail.html ? htmlToText(mail.html) : mail.text ?? '',
      title: mail.subject,
      from: `${mail.from?.name ?? ''} ${mail.from?.address ?? ''}`,
      date: mail.date && new Date(mail.date).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }),
      // Opens this exact email, but only for someone signed in to that mailbox.
      gmailUrl: mail.messageId && `https://mail.google.com/mail/#search/rfc822msgid%3A${encodeURIComponent(mail.messageId.replace(/[<>]/g, ''))}`,
    };
  }
  const body = buffer.toString('utf8');
  return { raw: /\.html?$/i.test(filename) ? htmlToText(body) : body };
}
