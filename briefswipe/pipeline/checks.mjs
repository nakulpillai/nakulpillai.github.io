// Rules every card must pass. The prompt asks for these; this file makes sure.
import { Card, Page } from './schema.mjs';
import { cleanUrl, EMAIL } from './clean.mjs';

export const LIMITS = { headline: 12, sentence: 20, summarySentences: 3, pageSummarySentences: 4, card: 130, prompt: 90, copied: 10 };

// Words that simple English does not need, with what to say instead.
const JARGON = {
  'leverage(s|d)?|leveraging': 'use', 'utiliz(e|es|ed|ing)|utilis(e|es|ed|ing)': 'use', 'paradigms?': 'way of working',
  'synerg(y|ies|istic)': 'working together', 'ecosystems?': 'group of tools', 'holistic(ally)?': 'whole',
  'seamless(ly)?': 'smooth', 'cutting-edge|state-of-the-art|bleeding-edge': 'new', 'game-?chang(er|ing)': 'big change',
  'revolutioni[sz](e|es|ed|ing)': 'change', 'unprecedented': 'first of its kind', 'robust': 'strong',
  'facilitat(e|es|ed|ing)': 'help', 'optimi[sz](e|es|ed|ing|ation)': 'improve', 'streamlin(e|es|ed|ing)': 'make simpler',
  'multimodal': 'works with text, images and sound', 'agentic': 'agent', 'orchestrat(e|es|ed|ing|ion)': 'run together',
  'interpretability': 'seeing how a model thinks', 'neuroplasticity': 'the brain changing',
  'throughput': 'work done', 'latency': 'delay', 'end-to-end': 'from start to finish', 'best-in-class|world-class': 'very good',
  'actionable': 'useful', 'delv(e|es|ed|ing)': 'look into', 'stakeholders?': 'the people involved',
  'mission-critical': 'vital', 'operationali[sz](e|es|ed|ing)': 'put to use', 'go-to-market': 'sales',
};
const JARGON_RULES = Object.entries(JARGON).map(([words, plain]) => [new RegExp(`\\b(${words})\\b`, 'i'), plain]);

const words = (s) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
export const sentences = (s) => s
  .replace(/\b(U\.S|U\.K|D\.C|Dr|Mr|Ms|Mrs|St|vs|No)\.(?=\s)/g, '$1')
  .split(/(?<=[.!?]["”’)]?)\s+/).filter(Boolean);
const numbers = (s) => (s.replace(/(\d)[,\s](?=\d{3}\b)/g, '$1').match(/\d+(\.\d+)?/g) ?? []).map((n) => String(Number(n)));
// An original may say 86K where the card says 86,000.
const thousands = (s) => [...s.matchAll(/(\d+(?:\.\d+)?)K\b/gi)].map((m) => String(Math.round(Number(m[1]) * 1000)));
const plainWords = (s) => s.toLowerCase().replace(/[’']/g, '').match(/[\p{L}\p{N}]+/gu) ?? [];

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

/** Longest run of words found in both texts, up to the limit. */
function copiedRun(text, sourceJoined) {
  const w = plainWords(text);
  for (let i = 0; i + LIMITS.copied <= w.length; i++) {
    const run = w.slice(i, i + LIMITS.copied).join(' ');
    if (sourceJoined.includes(` ${run} `)) return run;
  }
  return null;
}

/** Simple-English rules for each piece of text. */
function styleProblems(text) {
  const problems = [];
  for (const [where, value] of Object.entries(text)) {
    for (const s of sentences(value)) {
      const n = words(s).length;
      if (n > LIMITS.sentence) problems.push(`${where}: sentence has ${n} words, limit is ${LIMITS.sentence}: "${s}"`);
    }
    for (const [rule, plain] of JARGON_RULES) {
      const hit = value.match(rule);
      if (hit) problems.push(`${where}: "${hit[0]}" is jargon; try "${plain}"`);
    }
    if (/https?:|www\./i.test(value)) problems.push(`${where}: put links in "links"`);
  }
  return problems;
}

/** Finds numbers that are not in the original, and copied wording. */
function sourceProblems(text, sourceText) {
  const problems = [];
  const known = new Set([...numbers(sourceText), ...thousands(sourceText)]);
  const lower = ` ${plainWords(sourceText).join(' ')} `;
  for (const [where, value] of Object.entries(text)) {
    for (const n of numbers(value)) {
      const spelled = NUMBER_WORDS[n];
      if (!known.has(n) && !(spelled && lower.includes(` ${spelled} `))) problems.push(`${where}: number ${n} is not in the original`);
    }
    const run = copiedRun(value, lower);
    if (run) problems.push(`${where}: copied from the original, say it in new words: "${run}"`);
  }
  return problems;
}

/**
 * Returns a list of problems, empty when the card is good.
 * Pass the original text to also check numbers and copying.
 */
export function checkCard(card, sourceText) {
  const parsed = Card.safeParse(card);
  if (!parsed.success) return parsed.error.issues.map((i) => `${i.path.join('.') || 'card'}: ${i.message}`);

  const problems = [];
  const text = { headline: card.headline, summary: card.summary };
  card.points.forEach((p, i) => { text[`point ${i + 1}`] = p; });
  if (card.prompt) text.prompt = card.prompt;

  if (words(card.headline).length > LIMITS.headline) problems.push(`headline: over ${LIMITS.headline} words`);
  if (sentences(card.summary).length > LIMITS.summarySentences) problems.push(`summary: over ${LIMITS.summarySentences} sentences`);
  problems.push(...styleProblems(text));
  const total = words([card.headline, card.summary, ...card.points].join(' ')).length;
  if (total > LIMITS.card) problems.push(`card: ${total} words, limit is ${LIMITS.card}`);
  if (card.prompt && words(card.prompt).length > LIMITS.prompt) problems.push(`prompt: over ${LIMITS.prompt} words`);
  if (card.type === 'takeaways' && !card.points.length) problems.push('takeaways card needs at least 1 point');
  if (card.type === 'action' && !card.points.length && !card.prompt && !card.links.length) problems.push('action card needs steps, a prompt or a link');

  // Privacy. Titles and labels count too, because all of it is published.
  const gmail = card.originalUrl.startsWith('https://mail.google.com/mail/#');
  if ([...Object.values(text), card.issueTitle, ...card.links.map((l) => l.label)].join('\n').match(EMAIL)) problems.push('card: contains an email address');
  for (const url of [...card.links.map((l) => l.url), ...(gmail ? [] : [card.originalUrl])]) {
    const clean = cleanUrl(url);
    if (clean !== new URL(url).href) problems.push(`link may track or identify the reader: ${url}`);
  }
  if (gmail && !/^https:\/\/mail\.google\.com\/mail\/#(all\/[0-9a-f]+|search\/rfc822msgid%3A[\w.%+=-]+)$/i.test(card.originalUrl)) problems.push('originalUrl: unexpected Gmail link');

  if (sourceText) problems.push(...sourceProblems(text, sourceText));
  return problems;
}

/** The same for one entry in links.json. The title is the page's own, so only its text is checked. */
export function checkPage(url, page, sourceText) {
  const parsed = Page.safeParse(page);
  if (!parsed.success) return parsed.error.issues.map((i) => `${i.path.join('.') || 'page'}: ${i.message}`);
  const text = { summary: page.summary };
  page.points.forEach((p, i) => { text[`point ${i + 1}`] = p; });
  const problems = styleProblems(text);
  if (sentences(page.summary).length > LIMITS.pageSummarySentences) problems.push(`summary: over ${LIMITS.pageSummarySentences} sentences`);
  if (page.summarized && !page.points.length) problems.push('a short version needs at least 1 point');
  if ([page.title, page.by, ...Object.values(text)].join('\n').match(EMAIL)) problems.push('page: contains an email address');
  if (cleanUrl(url) !== new URL(url).href) problems.push(`link may track or identify the reader: ${url}`);
  if (sourceText && page.summarized) problems.push(...sourceProblems(text, sourceText));
  return problems;
}
