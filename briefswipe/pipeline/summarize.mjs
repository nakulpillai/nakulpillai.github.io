// Newsletter in, cards out. See README.md for how to run it.
import { readFile, writeFile, rename } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { CardFile, Draft } from './schema.mjs';
import { SOURCES } from './sources.mjs';
import { prepareText, readNewsletter } from './clean.mjs';
import { checkCard } from './checks.mjs';
import { SYSTEM, userMessage, repairMessage } from './prompt.mjs';

const MODEL = 'claude-opus-5-6';

async function askClaude(client, content) {
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    system: SYSTEM,
    messages: [{ role: 'user', content }],
    output_config: { effort: 'medium', format: betaZodOutputFormat(Draft) },
    // If a safety filter wrongly declines a story, another model answers instead.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
  });
  if (response.stop_reason !== 'end_turn') {
    throw new Error(`Claude did not finish the cards (stop reason: ${response.stop_reason}). Nothing was saved.`);
  }
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return Draft.parse(JSON.parse(text)).cards;
}

/** Adds the fields the model is not trusted with. */
export function finishCards(drafts, issue) {
  const { sourceKey, title, date, originalUrl, links } = issue;
  const { name, badge } = SOURCES[sourceKey];
  return drafts.map((d, i) => ({
    id: `${sourceKey}-${date}-${i + 1}`,
    type: d.type,
    topic: d.topic,
    headline: d.headline.trim(),
    summary: d.summary.trim(),
    points: d.points.map((p) => p.trim()),
    prompt: d.prompt?.trim() || null,
    links: d.links.filter((l) => links[l.link - 1]).map((l) => ({ label: l.label.trim(), url: links[l.link - 1] })),
    source: { name, badge },
    date,
    issueTitle: title,
    originalUrl,
  }));
}

const checkAll = (cards, text) => cards.map((c) => checkCard(c, text));

/** Writes cards, checks them, and gives the model one chance to fix problems. */
export async function summarize(client, issue) {
  const first = userMessage({ ...issue, source: SOURCES[issue.sourceKey] });
  // The title is original text too, so its numbers count as known.
  const original = `${issue.title}\n${issue.text}`;
  let draft = await askClaude(client, first);
  let cards = finishCards(draft, issue);
  let results = checkAll(cards, original);
  const problems = results.flatMap((list, i) => list.map((p) => `card ${i + 1}, ${p}`));
  if (problems.length) {
    draft = await askClaude(client, repairMessage(first, draft, problems));
    cards = finishCards(draft, issue);
    results = checkAll(cards, original);
  }
  return {
    good: cards.filter((_, i) => !results[i].length),
    rejected: cards.flatMap((card, i) => (results[i].length ? [{ card, problems: results[i] }] : [])),
  };
}

/** Replaces any earlier cards for the same issue. Newest issue first. */
export function mergeCards(existing, added) {
  const issueOf = (c) => c.id.replace(/-\d+$/, '');
  const issues = new Set(added.map(issueOf));
  return [...added, ...existing.filter((c) => !issues.has(issueOf(c)))]
    .sort((a, b) => b.date.localeCompare(a.date)); // stable: keeps order within a day
}

export async function buildIssue(buffer, filename, opts) {
  const mail = await readNewsletter(buffer, filename);
  const { text, links } = prepareText(mail.raw);
  if (text.length < 200) throw new Error('Found almost no text in that file.');
  const sourceKey = opts.source ?? Object.keys(SOURCES).find((k) => mail.from && SOURCES[k].from.test(mail.from));
  if (!Object.hasOwn(SOURCES, sourceKey ?? '')) throw new Error(`Say which newsletter this is: --source ${Object.keys(SOURCES).join(' | ')}`);
  const date = opts.date ?? mail.date;
  const title = opts.title ?? mail.title;
  const originalUrl = opts.url ?? links.find((l) => SOURCES[sourceKey].web?.test(l)) ?? mail.gmailUrl;
  const missing = Object.entries({ date, title, url: originalUrl }).filter(([, v]) => !v).map(([k]) => `--${k}`);
  if (missing.length) throw new Error(`Could not find these in the file, please add them: ${missing.join(', ')}`);
  return { sourceKey, title, date, originalUrl, text, links };
}

async function readInput(path) {
  if (path !== '-') return readFile(path);
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  return Buffer.concat(chunks);
}

async function main() {
  const { values: opts, positionals: [path] } = parseArgs({
    allowPositionals: true,
    options: {
      source: { type: 'string' }, date: { type: 'string' }, title: { type: 'string' }, url: { type: 'string' },
      out: { type: 'string' }, 'dry-run': { type: 'boolean' },
    },
  });
  if (!path) throw new Error('Usage: npm run summarize -- <file.eml | file.html | file.txt | -> [--source --date --title --url] [--dry-run]');

  const issue = await buildIssue(await readInput(path), path, opts);
  if (opts['dry-run']) {
    console.log(userMessage({ ...issue, source: SOURCES[issue.sourceKey] }));
    console.log(`\nOriginal: ${issue.originalUrl}\nLinks:\n${issue.links.map((l, i) => `${i + 1}. ${l}`).join('\n')}`);
    return;
  }

  const out = opts.out ?? new URL('../cards.json', import.meta.url);
  const file = CardFile.parse(JSON.parse(await readFile(out, 'utf8')));
  const { good, rejected } = await summarize(new Anthropic(), issue);
  for (const { card, problems } of rejected) {
    console.error(`LEFT OUT "${card.headline}"\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  }
  if (!good.length) throw new Error('No card passed the checks. Nothing was saved.');
  file.cards = mergeCards(file.cards, good);
  const target = out instanceof URL ? out.pathname : out;
  await writeFile(`${target}.tmp`, JSON.stringify(file, null, 1) + '\n');
  await rename(`${target}.tmp`, target);
  console.log(`Saved ${good.length} cards from "${issue.title}"${rejected.length ? `, left out ${rejected.length}` : ''}.`);
}

if (process.argv[1] === import.meta.filename) {
  main().catch((err) => {
    if (err instanceof Anthropic.AuthenticationError) console.error('Claude rejected the sign-in. See "Set up" in README.md.');
    else if (err instanceof Anthropic.RateLimitError) console.error('Rate limited. Wait a minute and run it again.');
    else if (err instanceof Anthropic.APIError) console.error(`Claude API error ${err.status ?? ''}: ${err.message}`);
    else console.error(err.message);
    process.exitCode = 1;
  });
}
