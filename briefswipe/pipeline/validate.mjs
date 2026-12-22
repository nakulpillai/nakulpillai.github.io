// Checks the published cards. Exits with an error if any card breaks a rule.
import { readFileSync } from 'node:fs';
import { CardFile } from './schema.mjs';
import { checkCard, checkPage } from './checks.mjs';

const path = process.argv[2] ?? new URL('../cards.json', import.meta.url);
const { cards } = CardFile.parse(JSON.parse(readFileSync(path, 'utf8')));
let bad = 0;
const seen = new Set();
for (const card of cards) {
  const problems = checkCard(card);
  if (seen.has(card.id)) problems.push('id is used twice');
  seen.add(card.id);
  if (problems.length) { bad++; console.error(`${card.id} "${card.headline}"\n${problems.map((p) => `  - ${p}`).join('\n')}`); }
}
console.log(`${cards.length} cards, ${bad} with problems.`);

// Pages are only checked with the published cards, because they belong to those links.
if (!process.argv[2]) {
  const pages = JSON.parse(readFileSync(new URL('../links.json', import.meta.url), 'utf8'));
  const linked = new Set(cards.flatMap((c) => c.links.map((l) => l.url)));
  let badPages = 0;
  for (const [url, page] of Object.entries(pages)) {
    const problems = checkPage(url, page);
    if (!linked.has(url)) problems.push('no card links to this page');
    if (problems.length) { badPages++; console.error(`${url}\n${problems.map((p) => `  - ${p}`).join('\n')}`); }
  }
  console.log(`${Object.keys(pages).length} link pages, ${badPages} with problems.`);
  bad += badPages;
}
process.exitCode = bad ? 1 : 0;
