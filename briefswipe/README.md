# BriefSwipe

Turns long email newsletters into short cards in simple English that you can swipe.

- `index.html`, `app.js`, `style.css`: the reader. It loads `cards.json`.
- `cards.json`: the cards. `card.schema.json` describes the format.
- `links.json`: a short version of each page that the cards link to, by URL. The app shows it when you tap a link. A link that is not in this file opens the website.
- `pipeline/`: turns a newsletter into cards.

## What a card holds

| Field | Meaning |
| --- | --- |
| `id` | Source, date and position, such as `superhuman-2026-12-21-1` |
| `type` | `main_idea`, `takeaways` or `action` |
| `topic` | One of six topics, listed in `pipeline/schema.mjs` |
| `headline` | One plain claim, 12 words or fewer |
| `summary` | 1 to 3 sentences, each 20 words or fewer |
| `points` | Up to 5 facts, or steps in order on an `action` card |
| `prompt` | A prompt to copy into an AI tool, or `null` |
| `links` | Up to 3 links, each with a `label` and `url` |
| `source` | Newsletter `name` and two-letter `badge` |
| `date` | Day it was sent, US Eastern time |
| `issueTitle` | Subject line of the email |
| `originalUrl` | Public web version. If there is none, a Gmail link that opens only for the mailbox owner |

To change the format, edit `pipeline/schema.mjs`, then run `npm run schema`.

## Add a newsletter

Set up once (needs Node 22 or later):

```bash
cd briefswipe/pipeline
npm install
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

In Gmail, open the email, choose **⋮ > Download message**, then:

```bash
npm run summarize -- ~/Downloads/newsletter.eml
```

For pasted text, say where it came from:

```bash
npm run summarize -- pasted.txt --source myclaw --date 2026-12-22 --title "Subject line" --url https://...
```

Add `--dry-run` to see exactly what would be sent, without sending it. Then commit `cards.json`. The pipeline does not write `links.json`; add new link pages by hand.

Known newsletters are listed in `pipeline/sources.mjs`. Add a line there for a new one.

## How the simple-English rule is kept

1. `clean.mjs` removes email addresses and tracking from the text and links.
2. `prompt.mjs` gives Claude the content rule.
3. `checks.mjs` tests every card: sentence length, jargon, numbers that are not in the original, copied wording, and links that could identify the reader.
4. Cards that fail get one rewrite. Any that still fail are left out and listed on screen.

The checks cannot tell whether a sentence is true, so skim new cards before you publish them.

This site is public. `npm run validate` checks `cards.json` and `links.json` for rule breaks and private links.

```bash
npm test
npm run validate
```
