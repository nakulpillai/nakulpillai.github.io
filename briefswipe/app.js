const TYPE_LABEL = { main_idea: 'Main idea', takeaways: 'Key takeaways', action: 'Try this' };
const $ = (id) => document.getElementById(id);
const feed = $('feed');
const smooth = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';

// Saved and read cards are kept on this device only.
function storedSet(key) {
  let ids = [];
  try { ids = JSON.parse(localStorage.getItem(key)) ?? []; } catch { /* blocked or damaged: start empty */ }
  const set = new Set(ids);
  const write = () => { try { localStorage.setItem(key, JSON.stringify([...set])); } catch { /* storage blocked */ } };
  return {
    has: (id) => set.has(id),
    set(id, on) { if (on) set.add(id); else set.delete(id); write(); },
  };
}
const saved = storedSet('briefswipe_saved_v2');
const read = storedSet('briefswipe_read_v2');

let cards = [];
let pages = {};
let shown = [];
let topic = null;
let unreadOnly = false;
let index = 0;

/** el('p', { class: 'x', onclick: fn }, child, ...) — text is always escaped. */
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v != null) node.setAttribute(k, v);
  }
  node.append(...children.filter((c) => c != null));
  return node;
}

const formatDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const external = (url, label) => el('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, label);
const inGmail = (card) => card.originalUrl.startsWith('https://mail.google.com/');

// Card links open a short version of the page, kept in links.json. A link without one opens the website.
function openLink(url) {
  const page = pages[url];
  $('link-page').replaceChildren(...[
    el('p', { class: 'muted' }, page.by),
    el('h2', { id: 'link-title' }, page.title),
    el('p', { class: 'summary' }, page.summary),
    page.points.length ? el('ul', {}, ...page.points.map((p) => el('li', {}, p))) : null,
    el('a', { class: 'site', href: url, target: '_blank', rel: 'noopener noreferrer' }, `Open ${new URL(url).hostname.replace(/^www\./, '')}`),
    page.summarized ? el('p', { class: 'note muted' }, 'This is a short version in simple English, not the full page.') : null,
  ].filter(Boolean));
  $('link-dialog').showModal();
  $('link-dialog').scrollTop = 0;
}
function cardLink({ url, label }) {
  if (!pages[url]) return external(url, label);
  return el('a', { href: url, onclick: (e) => {
    // Let the browser handle "open in a new tab".
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    openLink(url);
  } }, label);
}

function cardView(card) {
  const steps = card.type === 'action' ? 'ol' : 'ul';
  return el('section', { class: 'card', 'data-id': card.id, 'aria-label': card.headline },
    el('article', {},
      el('div', { class: 'content' },
        el('div', { class: 'meta' },
          el('span', { class: 'badge', 'aria-hidden': 'true' }, card.source.badge),
          el('span', {}, el('strong', {}, card.source.name), `${formatDate(card.date)} · ${card.topic}`),
          el('span', { class: 'read-label' })),
        el('p', { class: 'type', style: `color: var(--${card.type})` }, TYPE_LABEL[card.type]),
        el('h2', {}, card.headline),
        el('p', { class: 'summary' }, card.summary),
        card.points.length ? el(steps, {}, ...card.points.map((p) => el('li', {}, p))) : null,
        card.prompt ? el('div', { class: 'prompt' }, card.prompt,
          el('button', { class: 'pill', onclick: () => copy(card.prompt, 'Prompt copied') }, 'Copy prompt')) : null,
        card.links.length ? el('div', { class: 'links' }, ...card.links.map(cardLink)) : null),
      el('div', { class: 'actions' },
        el('button', { class: 'save', onclick: () => toggleSaved(card) }),
        external(card.originalUrl, inGmail(card) ? 'Gmail' : 'Original'))));
}

// Updates buttons and labels in place, so the feed never jumps.
function refresh(card) {
  const view = feed.querySelector(`[data-id="${card.id}"]`);
  if (view) {
    const isSaved = saved.has(card.id);
    const save = view.querySelector('.save');
    save.textContent = isSaved ? '★ Saved' : '☆ Save';
    save.setAttribute('aria-pressed', isSaved);
    view.querySelector('.read-label').textContent = read.has(card.id) ? 'Read' : '';
  }
}
function refreshCounts() {
  const inTopic = cards.filter((c) => !topic || c.topic === topic);
  $('unread-count').textContent = inTopic.filter((c) => !read.has(c.id)).length;
  $('saved-count').textContent = cards.filter((c) => saved.has(c.id)).length || '';
}
function refreshPosition() {
  $('position').textContent = shown.length ? `${index + 1} / ${shown.length}` : '';
  $('progress').style.width = shown.length ? `${((index + 1) / shown.length) * 100}%` : '0';
  $('prev').disabled = index === 0;
  $('next').disabled = index >= shown.length - 1;
  if (shown[index]) history.replaceState(null, '', `#${shown[index].id}`);
}

/** Rebuilds the feed. Stays on the same card when it is still in view. */
function render(keepId) {
  shown = cards.filter((c) => (!topic || c.topic === topic) && (!unreadOnly || !read.has(c.id)));
  if (shown.length) {
    feed.replaceChildren(...shown.map(cardView));
    shown.forEach(refresh);
  } else {
    feed.replaceChildren(el('div', { class: 'empty' },
      el('h2', {}, 'All caught up'),
      el('p', { class: 'muted' }, 'You have read every card here.'),
      el('button', { class: 'pill', onclick: () => setUnreadOnly(false) }, 'Show read cards')));
  }
  for (const b of $('topics').children) b.setAttribute('aria-pressed', b.dataset.topic === (topic ?? ''));
  $('unread-toggle').setAttribute('aria-pressed', unreadOnly);
  index = Math.max(0, shown.findIndex((c) => c.id === keepId));
  feed.scrollTo({ top: index * feed.clientHeight, behavior: 'instant' });
  refreshCounts();
  refreshPosition();
}

function goTo(i, behavior = smooth) {
  const target = Math.min(Math.max(i, 0), shown.length - 1);
  feed.scrollTo({ top: target * feed.clientHeight, behavior });
}
function setUnreadOnly(on) {
  const current = shown[index]?.id;
  unreadOnly = on;
  render(current);
}
function setTopic(next) {
  topic = next;
  render();
}
function toggleSaved(card) {
  const on = !saved.has(card.id);
  saved.set(card.id, on);
  refresh(card);
  refreshCounts();
  toast(on ? 'Saved' : 'Removed from saved');
}
// A card counts as read once you swipe away from it. The last card counts when you reach it.
function markRead(card) {
  if (read.has(card.id)) return;
  read.set(card.id, true);
  refresh(card);
  refreshCounts();
}
async function copy(text, message) {
  try { await navigator.clipboard.writeText(text); toast(message); } catch { toast('Copying is blocked in this browser'); }
}
let toastTimer;
function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 1600);
}

// Lists the saved cards.
function openSaved() {
  const list = cards.filter((c) => saved.has(c.id));
  $('list-title').textContent = 'Saved cards';
  const rows = [];
  let issue;
  for (const card of list) {
    const key = `${card.source.name} · ${formatDate(card.date)}`;
    if (key !== issue) rows.push(el('h3', {}, issue = key));
    const row = el('div', { class: `row${read.has(card.id) ? ' read' : ''}` },
      el('button', { class: 'go', onclick: () => jumpTo(card) }, card.headline),
      el('button', { class: 'pill', 'aria-label': `Remove ${card.headline}`, onclick: () => { toggleSaved(card); openSaved(); } }, 'Remove'));
    rows.push(row);
  }
  $('list').replaceChildren(...(rows.length ? rows : [el('p', {}, 'Nothing saved yet. Tap Save on a card to keep it here.')]));
  if (!$('list-dialog').open) { $('list-dialog').showModal(); $('list-dialog').scrollTop = 0; }
}
function jumpTo(card) {
  $('list-dialog').close();
  if (!shown.includes(card)) { topic = null; unreadOnly = false; }
  render(card.id);
  feed.focus({ preventScroll: true });
}

feed.addEventListener('scroll', () => {
  const i = Math.round(feed.scrollTop / feed.clientHeight);
  if (i === index || !shown[i]) return;
  markRead(shown[index]);
  index = i;
  if (i === shown.length - 1) markRead(shown[i]);
  refreshPosition();
}, { passive: true });
// Turning the phone changes the card height; stay on the same card.
let height = 0;
new ResizeObserver(() => {
  if (height && height !== feed.clientHeight) goTo(index, 'instant');
  height = feed.clientHeight;
}).observe(feed);

$('prev').onclick = () => goTo(index - 1);
$('next').onclick = () => goTo(index + 1);
$('unread-toggle').onclick = () => setUnreadOnly(!unreadOnly);
$('open-saved').onclick = () => openSaved();
$('close-link').onclick = () => $('link-dialog').close();
$('close-list').onclick = () => $('list-dialog').close();
for (const id of ['list-dialog', 'link-dialog']) $(id).onclick = (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); };

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || !shown.length && e.key !== 'b') return;
  if ($('link-dialog').open) return;
  if ($('list-dialog').open) { if (e.key === 'b') $('list-dialog').close(); return; }
  // Space and Enter belong to a focused button or link.
  if (e.key === ' ' && e.target.closest('button, a')) return;
  const run = {
    ArrowDown: () => goTo(index + 1), j: () => goTo(index + 1), ' ': () => goTo(index + (e.shiftKey ? -1 : 1)),
    ArrowUp: () => goTo(index - 1), k: () => goTo(index - 1),
    s: () => toggleSaved(shown[index]), b: () => openSaved(),
  }[e.key];
  if (run) { e.preventDefault(); if (!e.repeat) run(); }
});

async function start() {
  const pagesReady = fetch('links.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  try {
    const res = await fetch('cards.json');
    if (!res.ok) throw new Error(res.status);
    cards = (await res.json()).cards;
    pages = await pagesReady;
  } catch {
    feed.replaceChildren(el('div', { class: 'empty' }, el('h2', {}, 'Cards did not load'),
      el('p', { class: 'muted' }, 'Check your connection and try again.'),
      el('button', { class: 'pill', onclick: () => location.reload() }, 'Try again')));
    return;
  }
  $('topics').append(...[null, ...new Set(cards.map((c) => c.topic))].map((t) =>
    el('button', { class: 'pill', 'data-topic': t ?? '', onclick: () => setTopic(t) }, t ?? 'All topics')));
  render(location.hash.slice(1));
}
start();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
