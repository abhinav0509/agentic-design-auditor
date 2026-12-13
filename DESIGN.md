---
name: Tenji
description: Finds what stops people using a website, fixes it, and asks before anything reaches the code.
colors:
  wall: '#1d3a33'
  wall-line: '#355a50'
  on-wall: '#f6f3ea'
  on-wall-quiet: '#c9d6cf'
  label: '#fbfaf5'
  ink: '#1c1f1d'
  ink-quiet: '#4a524e'
  line: '#ddd8cb'
  tint: '#f4ecd6'
  tenji-yellow: '#f2b630'
  gallery-green: '#1d5446'
  critical: '#a3321f'
typography:
  display:
    fontFamily: 'Atkinson Hyperlegible Next, system-ui, sans-serif'
    fontSize: 'clamp(2rem, 5vw, 3.25rem)'
    fontWeight: 800
    lineHeight: 1.08
    letterSpacing: '-0.02em'
  headline:
    fontFamily: 'Atkinson Hyperlegible Next, system-ui, sans-serif'
    fontSize: '1.6rem'
    fontWeight: 800
    lineHeight: 1.2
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
rounded:
  label: '4px'
  field: '3px'
  pill: '99px'
  stop: '50%'
spacing:
  wrap: '24px'
  card: '28px 32px'
  card-with-stop: '28px 32px 28px 96px'
  section: '72px'
components:
  button-primary:
    backgroundColor: '{colors.gallery-green}'
    textColor: '{colors.label}'
    rounded: '{rounded.pill}'
    padding: '10px 22px'
  button-primary-on-wall:
    backgroundColor: '{colors.tenji-yellow}'
    textColor: '{colors.ink}'
    rounded: '{rounded.pill}'
    padding: '10px 22px'
  button-secondary:
    textColor: '{colors.gallery-green}'
    rounded: '{rounded.pill}'
    padding: '10px 22px'
  label-card:
    backgroundColor: '{colors.label}'
    textColor: '{colors.ink}'
    rounded: '{rounded.label}'
    padding: '{spacing.card-with-stop}'
  stop:
    backgroundColor: '{colors.tenji-yellow}'
    textColor: '{colors.ink}'
    rounded: '{rounded.stop}'
    size: '48px'
  state:
    textColor: '{colors.ink}'
    typography: '{typography.label}'
    rounded: '{rounded.pill}'
    padding: '3px 11px'
  field:
    backgroundColor: '#ffffff'
    textColor: '{colors.ink}'
    rounded: '{rounded.field}'
    padding: '10px 12px'
---

# Design System: Tenji

## Overview

**Creative North Star: "The Audio Guide"**

A Tenji report, and the app that makes it, is set like a museum audio guide. A painted gallery wall in deep green frames the page. Each thing Tenji found is a white label hung on that wall, at a numbered yellow stop. The reader walks the stops in order. At each one Tenji says, in plain words, what's wrong, what a screen reader says now and what it will say with the fix. The code comes last, folded away for developers. The yellow stop disc comes from tenji, the tactile paving that guides blind people through Japanese stations, and it's the only loud thing on the page.

The main reader isn't technical. It's the person who decides whether to fix their site, reached through a link the sender shares (PRODUCT.md). Everything serves that reader: one stop number per kind of problem, used the same way from the first screen through the fixes to the findings; states written as words; short sentences.

This system rejects the usual audit dashboard on purpose: no score dials, no severity bar charts, no gradient cards, no coloured left borders, no eyebrow labels in spaced capitals, no icon in a rounded square above every heading.

**Key Characteristics:**

- Two surfaces only: the wall and the label. Nothing floats in between.
- Numbered yellow stops tie every view of one problem together (D-076, D-079).
- A state is always a word plus a mark, never colour alone.
- One typeface family, made by the Braille Institute for low vision readers.
- Light only. Print turns the wall white.

## Colors

The palette is a gallery: a dark painted wall, warm white labels, black ink and one yellow.

### Primary

- **Tenji Yellow** (#f2b630): stop discs, the focus ring on the wall, the link underline, the primary button on the wall, and the outline drawn around a problem in screenshots. Nothing else.
- **Gallery Green** (#1d5446): primary buttons and links on a label, the "done" mark in a state pill.

### Neutral

- **Wall** (#1d3a33): the page background. **Wall Line** (#355a50) divides rows on the wall.
- **On Wall** (#f6f3ea) and **On Wall Quiet** (#c9d6cf): text on the wall, and secondary text and borders there.
- **Label** (#fbfaf5): every card. **Ink** (#1c1f1d) and **Ink Quiet** (#4a524e): text on a label.
- **Line** (#ddd8cb): rules and borders inside a label. **Tint** (#f4ecd6): the screen reader table.
- **Critical** (#a3321f): the critical severity word and its mark, only.

### Named Rules

**The One Yellow Rule.** Yellow marks where to look next: a stop, focus, a problem in a screenshot. It never decorates.

**The Word First Rule.** A state is text ("Waiting for you", "Approved", "Critical") with a filled dot or a ring. Colour adds to the word and never replaces it.

## Typography

**Text font:** Atkinson Hyperlegible Next (variable, 200 to 800). **Code font:** Atkinson Hyperlegible Mono. Both are inlined as Latin-only WOFF2 data, so a saved, emailed or printed report needs nothing from the network. Both are under the SIL Open Font License (`packages/report/fonts`).

### Hierarchy

- **Display** (800, clamp 2rem to 3.25rem, 1.08, -0.02em, balanced): the report title, which counts the problems: "3 things on example.com that can stop people using it". The app uses clamp 1.9rem to 2.9rem.
- **Headline** (800, 1.6rem, 1.2): section titles on the wall.
- **Title** (700, 1.25rem, 1.3): a label's heading.
- **Body** (400, 17px, 1.6, tabular figures): everything else, at most about 68 characters a line.
- **Label** (700, 0.85rem): state pills and small captions. Sentence case, never spaced capitals.

## Layout

- **One column:** at most 880px wide, with 24px gutters. Nothing sits side by side except a row of buttons.
- **The page opens 56 to 64px below the header.** Sections are 72px apart in the report.
- **Label cards** have 28px by 32px padding. They leave 96px on the left when they carry a stop disc, and stack with 20px between them.
- **Below 640px,** a card's stop disc moves above its heading (36px) and the card padding drops to 20px by 18px.

## Elevation & Depth

Labels are hung, not floating. There's one shadow, under labels only: `0 18px 40px -24px rgba(0,0,0,.55)`. It reads as a label's weight against the wall. Nothing else casts a shadow, and nothing is layered on a label.

## Shapes

- **Labels:** 4px corners.
- **Fields:** 3px corners.
- **Buttons and state pills:** fully round ends.
- **Stops:** circles. A filled yellow circle means done or found. A ring means still to do.
- **Screenshots:** sit in a thin Line border with no rounding, as a photograph would on a label.

## Components

**Stop disc.** A 48px circle holding a number, in bold 1.3rem. It's filled yellow when the step is done, and a 2.5px Ink Quiet ring when it's still to do. Each kind of problem gets one number, used by the first-screen route, the fix and the finding. A question from Tenji shows "?".

**Route.** The report's first screen. Each stop is a row: the number, the problem in plain words, the page path, and where it stands ("Fix ready", "Waiting for you", "Approved", "Found"). Each row links to the fix, or to the finding when there's no fix.

**Label card.** The Label surface with its stop at the top left. Inside a fix, the order is: the plain reason, what a screen reader says before and after, then "Show the change" folded away.

**Screen reader table.** A Tint panel with Before and After rows, written as speech: “A potter shaping a bowl on the wheel”, image. The raw accessibility tree sits under "for developers".

**Buttons.** Fully round, bold, with a 2px border.

- **Primary:** Gallery Green on a label, Tenji Yellow on the wall.
- **Secondary:** an outline in the same colours.
- **Pressing:** a button presses to 97% scale in 120ms.

**State pill.** Label type in a round pill. It has a filled dot when done and a ring when pending.

**Scan stages.** A vertical line of three stops: checking pages (with a live count), making fixes, checking the fixes. The current stage is marked `aria-current="step"`, with a soft pulse.

**Fields.** White, with a 1.5px Ink Quiet border and 3px corners. The label always sits above the field and is always visible.

**Focus.** A 3px Tenji Yellow outline, 3px out from the element, on the wall. On a label it's 3px Ink.

## Motion

- **The curve:** everything uses one ease-out curve, `cubic-bezier(.23,1,.32,1)`, and moves only transform and opacity.
- **What moves:**
  - a button press (120ms);
  - a list row's background (160ms);
  - arriving at a stop from the route, where a yellow ring fades out over 1100ms;
  - the current scan stage's pulse (1600ms).
- **Reduced motion:** all of it stops.

## Do's and Don'ts

### Do:

- **Do** give every kind of problem one stop number and use it everywhere that problem appears.
- **Do** write states as words with a mark: "Waiting for you", "Approved", "Critical".
- **Do** lead with what changes for a person, then what a screen reader says, then the code.
- **Do** keep yellow for stops, focus and the outline around a problem.
- **Do** write short, plain sentences in Tenji's voice. Name the page and the thing on it.

### Don't:

- **Don't** use score dials, percentages, severity charts or traffic-light colour.
- **Don't** use eyebrow labels in spaced capitals, coloured side borders on cards, or decorative icons.
- **Don't** use em dashes, or phrases like "seamless", "powerful" or "elevate" in any copy.
- **Don't** claim a site is compliant, or that a fix makes it compliant.
- **Don't** add a dark mode or a second accent colour. The wall is already the dark surface.
