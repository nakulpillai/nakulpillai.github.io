---
name: briefswipe-design
description: The BriefSwipe design system, for building or restyling screens in its look. It is a calm, dark, phone-first style with near-black surfaces, thin borders, Inter, pill buttons, big rounded cards and three soft accent colors. Use this skill whenever the user mentions BriefSwipe, "my design system", "our style", "same look as the newsletter app", or asks for a new page, app, card, panel, form or component for BriefSwipe or in its style, even if they only say "make it match". Also use it to check whether a screen follows the style. Do not use it when the user names a different brand or visual style.
---

# BriefSwipe design

A quiet dark reading style. The content is the brightest thing on the screen, and everything else steps back.

## How to use it

1. Copy `assets/briefswipe.css` into the project and build from its classes. It holds every token and component below. For a single-file page, paste it into a `<style>` tag.
2. Look at `assets/example.html` for the markup of each component.
3. Need something new? Make it from the tokens. Do not add a color, font or shadow.
4. Run the checks at the end before you call it done.

When editing BriefSwipe itself (`briefswipe/style.css`), use the names already there: `--main_idea` is `--amber`, `--takeaways` is `--sky`, and `--action` is `--green`. The app sets most styles by element or id, so match that file and do not paste this stylesheet over it.

## Principles

- **One thing at a time.** A screen has one main idea. Extra detail goes in a panel.
- **Depth comes from surface and border.** Each layer is slightly lighter than the one below. There are no shadows, because they barely show on near-black.
- **Color carries meaning.** Most of a screen is gray. An accent says what kind of thing this is, or that something is on. An accent used as decoration stops meaning anything.
- **White is the strongest signal.** A selected or primary control is light with dark text. Use it for one control per group.

## Color

| Token | Value | Use |
| --- | --- | --- |
| `--bg` | `#0d0d0f` | Page, panels, and boxes set into a card |
| `--surface` | `#141417` | Cards, pills, fields |
| `--raised` | `#1f1f23` | Buttons and badges on a card |
| `--line` | `#27272a` | Borders and dividers, 1px |
| `--field-line` | `#71717a` | Field borders only, so people can see where to type |
| `--text` | `#f4f4f5` | Headings, main text, selected fill |
| `--body` | `#d4d4d8` | Lists and longer text |
| `--muted` | `#a1a1aa` | Dates, labels, read items |
| `--amber` | `#fbbf24` | Main idea, saved, needs attention |
| `--sky` | `#7dd3fc` | Links, focus ring, key facts |
| `--green` | `#86efac` | Something to do, done, success |
| `--red` | `#fca5a5` | Errors and deleting only |

Accents color text, not large fills. Pair each with a word, since some people cannot tell the colors apart. All text colors pass WCAG AA on all three surfaces.

`--red`, `--field-line`, form fields and the light main button are not in the BriefSwipe app. They were added in the same style, because most other apps need them.

The style is dark only. If the user wants a light version, agree on its colors with them first.

## Type

Inter, with `system-ui, sans-serif` behind it. Load weights 400, 500, 600 and 700.

| Role | Size | Weight | Notes |
| --- | --- | --- | --- |
| Headline | `clamp(1.4rem, 5.6vw, 1.85rem)` | 700 | line height 1.18, spacing -.025em, balanced wrap |
| Panel title | 1.15rem | 700 | |
| App name | 1.05rem | 700 | spacing -.02em |
| Lead text | 1.06rem | 400 | line height 1.5 |
| Body | 1rem | 400 | line height 1.5 |
| Button on a card | .84rem | 500 | |
| Label, pill, date | .8rem | 500 | the type label above a headline is 600 |

Use sentence case. Avoid all caps, letter-spaced labels and gradient text. Use `tabular-nums` for counts and money, so digits do not jump.

## Shape and space

- **Corners:** card 1.25rem, buttons, fields and inset boxes .75 to .8rem, badge .6rem, pills and toast fully round. Inner corners are smaller than outer ones.
- **Width:** text column 40rem at most, side panel 44rem at most.
- **Space:** .4 to .5rem between controls, .9 to 1.1rem between blocks, 1.4rem inside a card (1.1rem on phones).
- **Touch:** main buttons are at least 2.75rem tall, pills 2.25rem, list rows 3rem.
- **Phones:** design at 390px first, then check 320px. Add `env(safe-area-inset-*)` at the top and bottom edges. Use `100dvh`, not `100vh`.

## Components

| Component | Class | Rule |
| --- | --- | --- |
| Top bar | `.bar` | App name left, one to three pills right |
| Pill | `.pill` | Filters and small actions. `aria-pressed="true"` turns it light |
| Pill row | `.pills` | Scrolls sideways, never wraps |
| Progress | `.track` | 2px line. Set `--value` from 0% to 100% |
| Card | `.card` | Meta row, type label, headline, lead, points, then actions |
| Type label | `.type .amber` | Two or three words in the accent for that kind of card |
| Actions | `.actions` | One to three equal buttons at the card's bottom edge |
| Main button | `.button.primary` | Light fill. One per view |
| Inset box | `.inset` | Text to copy, code, quotes |
| Field | `.field` | Label above, hint or error below |
| Side panel | `dialog.panel` | Full screen on phones, right side on desktop. Sticky head |
| List row | `.row` | Divider lines, no boxes. `.done` fades it |
| Empty state | `.empty` | Short headline, one line, one button |
| Toast | `.toast` | One to four words, gone after 1.6 seconds |

For a full-screen swipe feed, add `.feed` to the scroller and `.slide` to each item. Only use it when each item stands alone, as a card does. Lists people scan or compare should stay as rows.

A dialog opened with `showModal()` covers anything outside it. Show feedback inside the dialog, for example by changing the button to "Copied".

## Motion

Only fades and progress move: .15s for the toast, .2s for progress. Scrolling may be smooth. Turn all of it off for `prefers-reduced-motion`.

## Words

The writing is part of the look. Long or clever text breaks it.

- Use simple English, with sentences of 20 words or fewer and headlines of 12 or fewer.
- A headline states the point: "Three bills are due this week", not "Upcoming payments overview".
- Buttons say what happens: "Save", "Open website", "Copy prompt".
- Explain errors plainly, then say what to do: "Cards did not load. Check your connection and try again."
- Do not use jargon, filler or exclamation marks.

## Checks

- [ ] No colors, fonts or shadows from outside the tokens
- [ ] At most one light primary button in view, besides selected pills
- [ ] Each accent means something, and a word says the same thing
- [ ] No sideways scroll or cut-off text at 320px and 390px
- [ ] Every control works by keyboard and shows the sky focus ring
- [ ] Icon-only buttons have an `aria-label`
- [ ] Empty, loading and error states exist, not only the full one
- [ ] The text is short enough to read in seconds
