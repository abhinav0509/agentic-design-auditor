---
name: Tenji
description: Finds what stops people using a website, fixes it, and asks before anything reaches the code.
colors:
  night: '#0b0b0a'
  bench: '#141412'
  rule: '#2a2925'
  rule-strong: '#3e3d38'
  bone: '#f3f1ea'
  bone-quiet: '#aca89e'
  studio-white: '#ffffff'
  paper: '#f3f1ea'
  paper-line: '#d8d3c6'
  sheet: '#fffefa'
  sheet-line: '#e2ddd0'
  ink: '#1b1a17'
  ink-quiet: '#55524a'
  tint: '#faf3de'
  tenji-yellow: '#f2b630'
  critical: '#a3321f'
typography:
  display-studio:
    fontFamily: 'Barlow Semi Condensed, Atkinson Hyperlegible Next, system-ui, sans-serif'
    fontSize: 'clamp(2.2rem, 4.6vw, 3.3rem)'
    fontWeight: 600
    lineHeight: 1.02
    letterSpacing: '-0.01em'
  display-report:
    fontFamily: 'Barlow Semi Condensed, Atkinson Hyperlegible Next, system-ui, sans-serif'
    fontSize: 'clamp(2.2rem, 5.4vw, 3.5rem)'
    fontWeight: 600
    lineHeight: 1.04
    letterSpacing: '-0.01em'
  clock:
    fontFamily: 'Barlow Semi Condensed, Atkinson Hyperlegible Next, system-ui, sans-serif'
    fontSize: 'clamp(3.2rem, 6.4vw, 4.8rem)'
    fontWeight: 600
    lineHeight: 1
    fontFeature: 'tnum'
  headline:
    fontFamily: 'Barlow Semi Condensed, Atkinson Hyperlegible Next, system-ui, sans-serif'
    fontSize: '1.8rem'
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: '-0.01em'
  title:
    fontFamily: 'Atkinson Hyperlegible Next, system-ui, sans-serif'
    fontSize: '1.25rem'
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: 'Atkinson Hyperlegible Next, system-ui, sans-serif'
    fontSize: '17px'
    fontWeight: 400
    lineHeight: 1.6
    fontFeature: 'tnum'
  label:
    fontFamily: 'Atkinson Hyperlegible Next, system-ui, sans-serif'
    fontSize: '0.85rem'
    fontWeight: 700
    lineHeight: 1.3
  code:
    fontFamily: 'Atkinson Hyperlegible Mono, ui-monospace, monospace'
    fontSize: '0.9em'
    fontWeight: 400
    lineHeight: 1.5
rounded:
  field: '3px'
  sheet: '4px'
  panel: '6px'
  pill: '99px'
  disc: '50%'
spacing:
  wrap-studio: '32px'
  wrap-report: '24px'
  card: '28px 32px'
  card-with-stop: '28px 32px 28px 96px'
  room-gap: '48px'
  section-report: '72px'
components:
  button-primary-studio:
    backgroundColor: '{colors.tenji-yellow}'
    textColor: '{colors.ink}'
    rounded: '{rounded.pill}'
    padding: '11px 24px'
  button-primary-studio-hover:
    backgroundColor: '#f6c454'
  button-secondary-studio:
    textColor: '{colors.bone}'
    rounded: '{rounded.pill}'
    padding: '11px 24px'
  button-primary-paper:
    backgroundColor: '{colors.ink}'
    textColor: '{colors.sheet}'
    rounded: '{rounded.pill}'
    padding: '9px 20px'
  button-secondary-paper:
    textColor: '{colors.ink}'
    rounded: '{rounded.pill}'
    padding: '9px 20px'
  stop-disc:
    backgroundColor: '{colors.tenji-yellow}'
    textColor: '{colors.ink}'
    rounded: '{rounded.disc}'
    size: '48px'
  studio-pin:
    backgroundColor: '{colors.tenji-yellow}'
    textColor: '{colors.ink}'
    rounded: '{rounded.disc}'
    size: '40px'
  studio-card:
    backgroundColor: '{colors.bench}'
    textColor: '{colors.bone}'
    rounded: '{rounded.panel}'
    padding: '{spacing.card}'
  report-sheet:
    backgroundColor: '{colors.sheet}'
    textColor: '{colors.ink}'
    rounded: '{rounded.sheet}'
    padding: '{spacing.card-with-stop}'
  state-pill:
    textColor: '{colors.bone-quiet}'
    typography: '{typography.label}'
    rounded: '{rounded.pill}'
    padding: '3px 12px'
  field-studio:
    backgroundColor: '{colors.night}'
    textColor: '{colors.bone}'
    rounded: '{rounded.sheet}'
    padding: '10px 12px'
  field-paper:
    backgroundColor: '#ffffff'
    textColor: '{colors.ink}'
    rounded: '{rounded.field}'
    padding: '8px 12px'
---

# Design System: Tenji

## Overview

**Creative North Star: "The Condition Report"**

Tenji looks at a website the way a conservator looks at a painting under a raking lamp, and hands over a condition report with a before and after for every repair (D-087, D-088). There are two rooms and one light.

The studio is where the work happens: the app, the live demo and the site pages. It is a near-black table with warm white text and grey hairline rules. The element Tenji is working on sits on the bench as a picture of itself in its page, with a yellow band of raking light passing across it and its numbered stop at the corner. Beside it, the register keeps a large clock, the three steps, the pages checked and the repairs, newest first. Each tested repair gets a tick. The page streams new frames as the work changes and never reloads (D-086).

The report is what the studio hands over: the report page and the reviewer page. It is warm paper with white sheets and dark ink, read slowly, printed and forwarded. Each finding is a sheet with its numbered yellow stop. The audio guide ideas from the old gallery stay: one number per kind of problem, plain words, and what a screen reader says before and after.

The main reader isn't technical (PRODUCT.md). This system rejects the CI job page, the generic dark AI dashboard, score dials, severity charts, gradient cards, coloured side borders and eyebrow labels in spaced capitals.

**Key Characteristics:**

- Two rooms: a dark studio for the work, warm paper for the report. Each surface belongs to one room.
- One yellow, the same in both rooms, for the light, the stops and what to look at next.
- Numbered stop discs tie every view of one problem together.
- A state is always a word plus a mark, never colour alone.
- Two voices: Barlow for headlines, drawn from road signs and transit, and Atkinson Hyperlegible, made by the Braille Institute for low vision readers, for everything people read closely.

## Colors

Two neutral rooms, night and paper, share one yellow and nothing else.

### Primary

- **Tenji Yellow** (#f2b630): in the studio, the raking light band, stop discs and pins, the current step, primary buttons, ticks on tested repairs, the dots for problems per page, link underlines and focus rings. On paper, stop discs, the dot before "Fix ready", the ring of a found stop, the export button fill and link underlines. Never text on paper.

### Neutral: the studio

- **Night** (#0b0b0a): the page. **Bench** (#141412): cards, the specimen plate and the treatment panel.
- **Rule** (#2a2925) and **Rule Strong** (#3e3d38): hairlines between rows, card edges, field borders and empty rings.
- **Bone** (#f3f1ea): body text. **Bone Quiet** (#aca89e): secondary text, captions and pending states. **Studio White** (#ffffff): headings, the clock, the summary sentence and the after line a screen reader will say.

### Neutral: the paper

- **Paper** (#f3f1ea): the page. **Paper Line** (#d8d3c6): rules on the page.
- **Sheet** (#fffefa): every finding card. **Sheet Line** (#e2ddd0): edges and borders on a sheet.
- **Ink** (#1b1a17) and **Ink Quiet** (#55524a): text, links, buttons, summaries and focus rings on paper.
- **Tint** (#faf3de): the screen reader table and suggestions.
- **Critical** (#a3321f): the critical and serious severity chips, only.

### Named Rules

**The One Light Rule.** Yellow marks where to look next: a stop, the current step, the light on the element, focus in the studio. It never decorates and no second accent joins it.

**The Ink On Paper Rule.** On paper, yellow is a fill, a dot or a ring, and the words next to it are ink. Focus on paper is a 3px ink ring.

**The Word First Rule.** A state is text ("Waiting for you", "Fix ready", "Approved", "Critical") with a dot, a ring or a tick. Colour adds to the word and never replaces it.

## Typography

**Headline font:** Barlow Semi Condensed 600 (D-123), for page titles, section titles on paper, the finished line in the studio and the clock. **Text font:** Atkinson Hyperlegible Next (variable, 200 to 800), for everything else, and always for a site address or the words a screen reader says. **Code font:** Atkinson Hyperlegible Mono, for code, snippets and diffs. All three are inlined as Latin-only WOFF2 data, so a saved, emailed or printed report needs nothing from the network (`packages/report/fonts`, SIL Open Font License). All text uses tabular figures.

### Hierarchy

- **Display, studio** (Barlow 600, clamp 2.2rem to 3.3rem, 1.02, -0.01em, balanced, at most 30ch): the page title in the app. A title that is a site address stays Atkinson 800, clamp 2rem to 3rem, because I, l and 1 must look different.
- **Display, report** (Barlow 600, clamp 2.2rem to 3.5rem, 1.04, -0.01em, balanced): the report title, which counts the problems.
- **Clock** (Barlow 600, clamp 3.2rem to 4.8rem, 1, tabular): the elapsed time in the register; 2.4rem on a phone.
- **Headline** (Barlow 600, 1.8rem, 1.15): section titles on paper. The studio's are smaller, so they stay Atkinson 800 at 1.3rem.
- **Title** (700, 1.25rem, 1.3): a sheet's heading. The treatment heading in the studio is 800 at 1.2rem.
- **Body** (400, 17px, 1.6): everything else, at most about 62 to 68 characters a line.
- **Label** (700, 0.8 to 0.85rem): state pills, step words and small captions. Sentence case, never spaced capitals.

## Layout

- **The studio** is at most 1120px wide with 32px gutters (20px below 640px). The live view is a grid of seven columns for the bench and five for the register, 48px apart. Below 860px it is one column: a compact clock, then the specimen, then the steps and lists.
- **The report** is one column at most 880px wide with 24px gutters. Sections are 72px apart.
- **Cards** have 28px by 32px padding. A report sheet leaves 96px on the left for its stop disc. Sheets stack 20px apart.
- **Below 640px,** a card's stop disc moves above its heading (36px) and card padding drops to 20px by 18px.
- **Registers** are lists with a hairline between each row and no boxes.

## Elevation & Depth

Both rooms are flat with hairline edges. A card's edge is a 1px ring shadow (`0 0 0 1px` in Rule or Sheet Line), not a border.

**Shadow Vocabulary:**

- **Specimen plate** (`0 0 0 1px var(--rule), 0 30px 60px -30px rgba(0,0,0,.9)`): the bench, the only lifted thing in the studio.
- **Picture on the plate** (`0 0 0 1px rgba(0,0,0,.4), 0 14px 30px -14px rgba(0,0,0,.9)`): the element's photo lying on the bench.
- **Pin halo** (`0 0 0 4px var(--night), 0 6px 14px -4px rgba(0,0,0,.6)`): cuts the numbered pin out of the plate's corner.
- **Report sheet** (`0 0 0 1px var(--line), 0 12px 28px -22px rgba(27,26,23,.35)`): a sheet's weight on the paper.

## Shapes

- **Studio panels** (cards, plate, treatment): 6px corners. **Report sheets:** 4px. **Fields:** 3px on paper, 4px in the studio.
- **Buttons and state pills:** fully round ends.
- **Stops:** circles. Filled yellow means done or found with a fix. A ring means still to do, or on paper, found with no fix.
- **Screenshots** on paper sit in a 1px Sheet Line border with 2px corners, like a photograph pasted into a report.

## Components

**Stop disc.** A circle holding a number in bold, ink on yellow: 48px on a report sheet, 40px in the report route and the studio intro, 44px on a studio step card. Each kind of problem keeps one number everywhere it appears.

**Specimen.** The studio's signature. A Bench plate (16 by 10) holding the element's picture, dimmed slightly, under a yellow band of raking light that sweeps across every 4.2s. A 40px yellow pin sits on the top left corner. The caption names the problem and the page.

**Treatment.** A Bench panel: the stop, the heading, Tenji's note, then a two-row table, "Before treatment" and "After treatment", written as speech. The after label is yellow and the after line is white and bold. A verdict line says whether the repair passed its test.

**Register.** The right column of the live view: the clock, then the three steps (the current one has a yellow word and a breathing yellow dot), then pages with one yellow dot per problem, then repairs with a yellow tick once tested.

**First example.** The report's opening (D-117): one Sheet in two halves. On the left, the element's picture on a quiet plate (#e9e4d8), like a photograph laid down. On the right, its stop, what a screen reader says now, and what it says with the fix, set larger and bold. A failed fix is never shown here.

**Route.** Directly under the first example. Each stop is a row: the number, the problem in plain words, the page path, and where it stands. "Fix ready" is ink after a yellow dot.

**Report sheet.** A Sheet card with its stop at the top left. A fix has its picture on the left (220px) and its words on the right; fixes for the same problem join into one sheet with a hairline between them. Inside a fix: the plain reason, the screen reader table in Tint, then "Show the change" folded away.

**Buttons.** Bold, fully round, 1.5px or 2px border.

- **Studio primary:** Tenji Yellow with ink text, lighter yellow (#f6c454) on hover. **Studio secondary:** Bone text, Rule Strong outline that brightens to Bone Quiet on hover.
- **Paper primary:** Ink with Sheet text. **Paper secondary:** ink outline. The export button is the one yellow fill on paper, with ink text.
- **Pressing:** 97% scale.

**State pill.** Label type in a round pill with a ring dot when pending; a filled yellow dot when live or done in the studio.

**Fields.** The label always sits above the field. Studio fields are Night with a 1.5px Rule Strong border; paper fields are white with a 1.5px Ink Quiet border.

**Focus.** A 3px outline, 3px out: Tenji Yellow in the studio, Ink on paper.

## Motion

- **The curve:** one ease-out, `cubic-bezier(.23,1,.32,1)`, for every arrival and press. The raking light uses `cubic-bezier(.45,0,.55,1)` so it sweeps evenly.
- **What moves:**
  - the raking light across the specimen (4.2s, looping);
  - the current step's breathing dot (1.8s);
  - a new item arriving (520ms, 8px rise); a new picture developing out of the dark (1400ms); the pin landing (420ms after 500ms); the after line writing itself in (900ms);
  - a button press (120ms in the studio, 160ms on paper); a route row's hover (160ms);
  - on paper, a sheet reached from the route, where a yellow ring fades over 1100ms.
- **Streamed frames:** each frame starts its animations at the elapsed seconds, so the clock and the light carry on across frames instead of restarting.
- **Reduced motion:** all of it stops. The light stays still in the middle at 60% strength.

## Do's and Don'ts

### Do:

- **Do** put working views in the studio and anything read later, printed or forwarded on paper.
- **Do** give every kind of problem one stop number and use it everywhere that problem appears.
- **Do** write states as words with a mark: "Waiting for you", "Fix ready", "Approved", "Critical". Mark a tested repair with a tick.
- **Do** show the real element and what a screen reader says before and after, then the code.
- **Do** keep mono for code, snippets and diffs.
- **Do** write short, plain sentences in Tenji's voice. Name the page and the thing on it.

### Don't:

- **Don't** set yellow text on paper. Use ink beside a yellow dot or ring.
- **Don't** bring back the green wall or add a second accent colour in either room.
- **Don't** reload a live page; stream a new frame instead.
- **Don't** use score dials, percentages, severity charts, traffic-light colour or a terminal log of agent steps.
- **Don't** use eyebrow labels in spaced capitals, coloured side borders on cards, or an icon in a rounded square above a heading.
- **Don't** use em dashes, or words like "seamless", "powerful" or "elevate" in any copy.
- **Don't** claim a site is compliant, or that a fix makes it compliant.
