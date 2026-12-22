// Checks the published cards. Exits with an error if any card breaks a rule.
import { readFileSync } from 'node:fs';
import { CardFile } from './schema.mjs';
import { checkCard } from './checks.mjs';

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
process.exitCode = bad ? 1 : 0;
