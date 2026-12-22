import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { cleanUrl, prepareText, htmlToText } from '../clean.mjs';
import { checkCard, checkPage } from '../checks.mjs';
import { jsonSchema } from '../schema.mjs';
import { buildIssue, summarize, mergeCards } from '../summarize.mjs';

const card = (over = {}) => ({
  id: 'superhuman-2026-12-21-1', type: 'takeaways', topic: 'AI & Agents',
  headline: 'A new robot can carry 22 pounds', summary: 'The robot is small and quick.',
  points: ['It runs for 10 hours.'], prompt: null, links: [],
  source: { name: 'Superhuman AI', badge: 'SH' }, date: '2026-12-21', issueTitle: 'Robots',
  originalUrl: 'https://www.superhuman.ai/p/robots', ...over,
});
const ORIGINAL = 'Hyprlabs has unveiled a courier. It carries 22 pounds and keeps going for ten hours on one charge, the company says, and it costs 86K.';

test('links lose tracking or are dropped', () => {
  assert.equal(cleanUrl('https://a.com/x?utm_source=n&v=1'), 'https://a.com/x?v=1');
  assert.equal(cleanUrl('https://mail.google.com/mail/?authuser=me@example.com'), 'https://mail.google.com/mail/');
  for (const bad of ['https://substack.com/redirect/abc?j=xyz', 'https://click.convertkit-mail4.com/abc', 'https://newsletter.myclaw.ai/r/abc?m=1',
    'https://clicks.aweber.com/y/ct/?l=a', 'https://a.com/unsubscribe/me', 'https://a.com/?x=me%40example.com', 'javascript:alert(1)']) {
    assert.equal(cleanUrl(bad), null, bad);
  }
});

test('a tracked link gives up the real address when it holds one', () => {
  const inner = Buffer.from('https://paulgraham.com/writes.html?utm_source=x').toString('base64url');
  assert.equal(cleanUrl(`https://click.convertkit-mail4.com/abc123/xyz/${inner}`), 'https://paulgraham.com/writes.html');
});

test('text sent to Claude has no email address and no raw links', () => {
  const { text, links } = prepareText('Hi me@example.com, read https://a.com/x. And https://a.com/x again.');
  assert.equal(text, 'Hi [email removed], read [link 1] And [link 1] again.');
  assert.deepEqual(links, ['https://a.com/x']);
});

test('HTML becomes plain text with its links', () => {
  assert.equal(htmlToText('<style>p{}</style><p>A &amp; B</p><ul><li><a href="https://a.com">Go</a></li></ul>'), 'A & B\n\n- Go ( https://a.com )');
});

test('a good card passes', () => assert.deepEqual(checkCard(card(), ORIGINAL), []));

test('each rule catches a bad card', () => {
  const cases = [
    [{ summary: 'This one sentence just keeps on going and going with far too many words for a reader to take in at a quick glance.' }, /limit is 20/],
    [{ summary: 'It will leverage AI.' }, /jargon/],
    [{ points: ['It runs for 11 hours.'] }, /number 11 is not in the original/],
    [{ points: ['It keeps going for ten hours on one charge, the company says.'] }, /copied/],
    [{ headline: 'One two three four five six seven eight nine ten eleven twelve thirteen' }, /over 12 words/],
    [{ points: [] }, /at least 1 point/],
    [{ issueTitle: 'For me@example.com' }, /email address/],
    [{ links: [{ label: 'x', url: 'https://substack.com/redirect/abc' }] }, /track or identify/],
    [{ originalUrl: 'https://mail.google.com/mail/#all/abc?authuser=me@example.com' }, /unexpected Gmail/],
    [{ topic: 'Sports' }, /topic/],
  ];
  for (const [over, expected] of cases) assert.match(checkCard(card(over), ORIGINAL).join('\n'), expected);
});

test('86K in the original allows 86,000 in the card', () => {
  assert.deepEqual(checkCard(card({ points: ['It costs 86,000.'] }), ORIGINAL), []);
});

test('an exported email fills in its own details', async () => {
  const eml = ['From: Superhuman <hi@mail.superhuman.ai>', 'To: me@example.com', 'Subject: Robots', 'Message-ID: <abc.1@mail.superhuman.ai>',
    'Date: Mon, 21 Dec 2026 02:00:00 +0000', 'Content-Type: text/plain', '', `${ORIGINAL} `.repeat(3)].join('\r\n');
  const issue = await buildIssue(Buffer.from(eml), 'x.eml', {});
  assert.equal(issue.sourceKey, 'superhuman');
  assert.equal(issue.date, '2026-12-20'); // still Sunday evening in New York
  assert.equal(issue.originalUrl, 'https://mail.google.com/mail/#search/rfc822msgid%3Aabc.1%40mail.superhuman.ai');
  assert.deepEqual(checkCard(card({ originalUrl: issue.originalUrl })), []);
});

test('pasted text asks for what is missing', async () => {
  await assert.rejects(buildIssue(Buffer.from(ORIGINAL.repeat(3)), '-', { source: 'myclaw' }), /--date, --title, --url/);
});

test('new cards replace the same issue, newest first', () => {
  const old = [card({ headline: 'old' }), card({ id: 'myclaw-2026-12-22-1', date: '2026-12-22' })];
  const merged = mergeCards(old, [card({ headline: 'new' })]);
  assert.deepEqual(merged.map((c) => c.headline), [card().headline, 'new']);
});

// A local stand-in for the Claude API: checks what we send and plays back replies.
async function withFakeClaude(replies, run) {
  const seen = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    seen.push({ body: JSON.parse(body), beta: req.headers['anthropic-beta'] });
    const { cards, stop = 'end_turn' } = replies.shift();
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'test', stop_reason: stop, stop_sequence: null,
      content: [{ type: 'text', text: JSON.stringify({ cards }) }], usage: { input_tokens: 1, output_tokens: 1 } }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const client = new Anthropic({ apiKey: 'test', baseURL: `http://127.0.0.1:${server.address().port}`, maxRetries: 0 });
    return await run(client, seen);
  } finally { server.close(); }
}
const issue = { sourceKey: 'superhuman', title: 'Robots', date: '2026-12-21', originalUrl: 'https://www.superhuman.ai/p/robots', text: ORIGINAL, links: ['https://a.com/x'] };
const draft = (over = {}) => ({ type: 'takeaways', topic: 'AI & Agents', headline: 'A robot carries 22 pounds', summary: 'It is a small courier.', points: ['It runs for 10 hours.'], prompt: null, links: [{ label: 'More', link: 1 }, { label: 'Made up', link: 9 }], ...over });

test('a clean reply becomes cards, and invented links are dropped', () =>
  withFakeClaude([{ cards: [draft()] }], async (client, seen) => {
    const { good, rejected } = await summarize(client, issue);
    assert.equal(rejected.length, 0);
    assert.equal(good[0].id, 'superhuman-2026-12-21-1');
    assert.deepEqual(good[0].links, [{ label: 'More', url: 'https://a.com/x' }]);
    assert.equal(seen.length, 1);
    assert.match(seen[0].body.system, /All text must be summarized from the original newsletter text into simple English\./);
    assert.equal(seen[0].body.output_config.format.type, 'json_schema');
    assert.equal(seen[0].body.fallbacks, 'default');
    assert.match(seen[0].beta, /server-side-fallback/);
  }));

test('a bad card gets one repair, then is left out', () =>
  withFakeClaude([{ cards: [draft({ points: ['It runs for 11 hours.'] }), draft({ summary: 'It is robust.' })] }, { cards: [draft(), draft({ summary: 'It is robust.' })] }], async (client, seen) => {
    const { good, rejected } = await summarize(client, issue);
    assert.equal(good.length, 1);
    assert.match(rejected[0].problems.join(), /jargon/);
    assert.match(seen[1].body.messages[0].content, /card 1, point 1: number 11 is not in the original/);
  }));

test('a cut-off or refused reply saves nothing', () =>
  withFakeClaude([{ cards: [draft()], stop: 'max_tokens' }], (client) => assert.rejects(summarize(client, issue), /max_tokens/)));

test('link pages follow the same rules as cards', () => {
  const page = (over = {}) => ({ title: 'Robots', by: 'a.com', summary: 'It is a small courier.', points: ['It runs for 10 hours.'], summarized: true, ...over });
  assert.deepEqual(checkPage('https://a.com/x', page(), 'The robot runs for 10 hours.'), []);
  assert.match(checkPage('https://a.com/x', page(), 'The robot runs all day.').join(), /number 10 is not in the original/);
  assert.match(checkPage('https://a.com/x', page({ summary: 'It is robust.' })).join(), /jargon/);
  assert.match(checkPage('https://a.com/x', page({ points: [] })).join(), /at least 1 point/);
  assert.match(checkPage('https://a.com/x?utm_source=me', page()).join(), /track/);
});

test('card.schema.json matches schema.mjs', () => {
  assert.equal(readFileSync(new URL('../../card.schema.json', import.meta.url), 'utf8'), jsonSchema(), 'run: npm run schema');
});
