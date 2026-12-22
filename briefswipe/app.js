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
        card.links.length ? el('div', { class: 'links' }, ...card.links.map((l) => external(l.url, l.label))) : null),
      el('div', { class: 'actions' },
        el('button', { class: 'save', onclick: () => toggleSaved(card) }),
        el('button', { onclick: () => copy(asText(card), 'Card copied') }, 'Copy'),
        external(card.originalUrl, inGmail(card) ? 'Gmail' : 'Original'),
        el('button', { class: 'done', onclick: () => markRead(card) }))));
}

function asText(card) {
  return [card.headline, card.summary, card.points.map((p) => `• ${p}`).join('\n'), card.prompt && `Prompt: ${card.prompt}`,
    card.links.map((l) => `${l.label}: ${l.url}`).join('\n'),
    `${card.source.name}, ${formatDate(card.date)}${inGmail(card) ? '' : `\n${card.originalUrl}`}`].filter(Boolean).join('\n\n');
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
    view.querySelector('.done').textContent = read.has(card.id) ? 'Mark unread' : 'Done, next';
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
function markRead(card) {
  const on = !read.has(card.id);
  read.set(card.id, on);
  refresh(card);
  refreshCounts();
  if (!on) return;
  if (index < shown.length - 1) goTo(index + 1);
  else if (unreadOnly) render();
  else toast('That was the last card');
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

// One panel lists either every card or only the saved ones.
function openList(kind) {
  const list = kind === 'saved' ? cards.filter((c) => saved.has(c.id)) : cards;
  $('list-title').textContent = kind === 'saved' ? 'Saved cards' : 'All cards';
  const rows = [];
  let issue;
  for (const card of list) {
    const key = `${card.source.name} · ${formatDate(card.date)}`;
    if (key !== issue) rows.push(el('h3', {}, issue = key));
    const row = el('div', { class: `row${read.has(card.id) ? ' read' : ''}` },
      el('button', { class: 'go', onclick: () => jumpTo(card) }, card.headline),
      kind === 'saved' ? el('button', { class: 'pill', 'aria-label': `Remove ${card.headline}`, onclick: () => { toggleSaved(card); openList('saved'); } }, 'Remove') : null);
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
  if (i !== index && shown[i]) { index = i; refreshPosition(); }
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
$('open-browse').onclick = () => openList('all');
$('open-saved').onclick = () => openList('saved');
$('close-list').onclick = () => $('list-dialog').close();
$('list-dialog').onclick = (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); };

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || !shown.length && e.key !== 'b') return;
  if ($('list-dialog').open) { if (e.key === 'b') $('list-dialog').close(); return; }
  // Space and Enter belong to a focused button or link.
  if (e.key === ' ' && e.target.closest('button, a')) return;
  const run = {
    ArrowDown: () => goTo(index + 1), j: () => goTo(index + 1), ' ': () => goTo(index + (e.shiftKey ? -1 : 1)),
    ArrowUp: () => goTo(index - 1), k: () => goTo(index - 1),
    s: () => toggleSaved(shown[index]), b: () => openList('saved'),
  }[e.key];
  if (run) { e.preventDefault(); if (!e.repeat) run(); }
});

async function start() {
  try {
    const res = await fetch('cards.json');
    if (!res.ok) throw new Error(res.status);
    cards = (await res.json()).cards;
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
