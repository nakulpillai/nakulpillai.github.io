// The one definition of a BriefSwipe card. `npm run schema` writes it out as
// ../card.schema.json for anything that is not JavaScript.
import { writeFileSync } from 'node:fs';
import { z } from 'zod';

export const TOPICS = [
  'AI & Agents',
  'Robotics & Hardware',
  'Science & Bio',
  'Business & Markets',
  'Ideas & Planning',
  'Tutorials & Prompts',
];
export const TYPES = ['main_idea', 'takeaways', 'action'];

const type = z.enum(TYPES).describe(
  'main_idea: the biggest story of the issue. takeaways: key facts from one other story. action: something the reader can do, try or open.');
const topic = z.enum(TOPICS);

export const Card = z.strictObject({
  id: z.string().regex(/^[a-z]+-\d{4}-\d{2}-\d{2}-\d+$/).describe('<source key>-<date>-<position in issue>'),
  type,
  topic,
  headline: z.string().min(1).describe('One plain claim, 12 words or fewer.'),
  summary: z.string().min(1).describe('1 to 3 short sentences in simple English.'),
  points: z.array(z.string().min(1)).max(5).describe('Key facts, or steps in order on an action card.'),
  prompt: z.string().min(1).nullable().describe('A prompt the reader can copy into an AI tool, or null.'),
  links: z.array(z.strictObject({ label: z.string().min(1), url: z.url({ protocol: /^https?$/ }) })).max(3),
  source: z.strictObject({ name: z.string().min(1), badge: z.string().length(2) }),
  date: z.iso.date().describe('Day the issue was sent, US Eastern time.'),
  issueTitle: z.string().min(1),
  originalUrl: z.url({ protocol: /^https$/ }).describe('Public web version, or a Gmail link that opens only for its owner.'),
}).meta({ title: 'BriefSwipe card' });

export const CardFile = z.strictObject({ schemaVersion: z.literal(1), cards: z.array(Card) })
  .meta({ title: 'BriefSwipe cards.json' });

// One entry in links.json: a short version of a page that a card links to.
export const Page = z.strictObject({
  title: z.string().min(1),
  by: z.string().min(1),
  summary: z.string().min(1),
  points: z.array(z.string().min(1)).max(9),
  // false when the page could not be read; the summary then says why.
  summarized: z.boolean(),
});

// What the model writes. Code fills in id, source, date and URLs, so the model
// cannot invent them. Links are picked by number from the email's own list.
export const Draft = z.object({
  cards: z.array(z.object({
    type,
    topic,
    headline: z.string(),
    summary: z.string(),
    points: z.array(z.string()),
    prompt: z.string().nullable(),
    links: z.array(z.object({ label: z.string(), link: z.number().int() })),
  })),
});

export const jsonSchema = () => JSON.stringify(z.toJSONSchema(CardFile), null, 2) + '\n';

if (process.argv[1] === import.meta.filename && process.argv.includes('--write')) {
  writeFileSync(new URL('../card.schema.json', import.meta.url), jsonSchema());
}
