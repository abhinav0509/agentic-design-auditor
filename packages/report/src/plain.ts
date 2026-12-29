// axe's rules in plain words (FR-17, D-085): what is wrong, and what it means for someone using the
// site. A rule missing here keeps the engine's own words, so a new axe rule still shows.

export type Plain = { title: string; why: string };

/**
 * Rules one broken menu or list sets off together (a wrong parent is also a wrong child). They are
 * one cause with one repair, so the report shows them as one problem.
 */
const LISTS = 'lists';
const CAUSES: Record<string, string> = {
  list: LISTS,
  listitem: LISTS,
  'aria-required-children': LISTS,
  'aria-required-parent': LISTS,
};
export const causeOf = (rule: string): string =>
  (Object.hasOwn(CAUSES, rule) && CAUSES[rule]) || rule;

const NO_NAME =
  'A screen reader can only say what kind of control it is, so people cannot tell what it does.';
const ARIA = 'Screen readers may read this part wrongly, or skip it.';
const LANDMARK =
  'Screen reader users jump between the main parts of a page. When the parts are mixed up, they land in the wrong place.';
const TABLE =
  'Screen readers read a table cell with its heading. Without that link, people hear values with no meaning.';
const LANGUAGE =
  'Screen readers choose a voice from the language. With the wrong one, the words are hard to understand.';

const PLAIN: Record<string, Plain> = {
  'keyboard-trap': {
    title: 'The Tab key gets stuck',
    why: 'People who use a keyboard cannot get past this control, so the rest of the page is out of reach.',
  },
  'focus-not-visible': {
    title: 'The focus cannot be seen',
    why: 'People who use a keyboard need to see where they are. Here nothing on the screen changes, so they lose their place.',
  },
  'control-not-reachable': {
    title: 'A control cannot be reached with a keyboard',
    why: 'It says it is a control, but the Tab key never stops on it. People who cannot use a mouse cannot use it.',
  },
  [LISTS]: {
    title: 'Menus and lists are not put together properly',
    why: 'Screen readers announce a menu or list as one set, such as “list, 5 items”. Here the pieces do not fit together, so people can lose track of where they are.',
  },
  'image-alt': {
    title: 'Images need a text alternative',
    why: 'People who cannot see the image get nothing, or hear a file name.',
  },
  label: {
    title: 'Form fields need a label',
    why: 'Screen reader users reach the field without hearing what to type in it.',
  },
  'html-has-lang': { title: 'The page needs to state its language', why: LANGUAGE },
  'color-contrast': {
    title: 'Text needs more contrast with its background',
    why: 'People with low vision, or anyone in bright light, may not be able to read it.',
  },
  'color-contrast-dark': {
    title: 'Text is hard to read in the dark theme',
    why: 'The site changes its colours for people who use a dark theme, and this text does not stand out there.',
  },
  'page-scrolls-sideways': {
    title: 'The page scrolls sideways on a small screen',
    why: 'People on a phone, or who zoom in a lot, have to scroll across to read every line. The whole page does it, or a part of it.',
  },
  'words-cut-off': {
    title: 'Some words are cut off',
    why: 'People on a small screen, or who make the page bigger, cannot read all of it.',
  },
  'target-size': {
    title: 'Buttons or links are too small to tap',
    why: 'People with shaky hands, or on a moving bus, can miss them or hit the one next to them.',
  },
  'link-name': {
    title: 'Links need words that say where they go',
    why: 'A screen reader says only “link”, so people cannot tell where it leads.',
  },
  'button-name': { title: 'Buttons need words that say what they do', why: NO_NAME },
  'heading-order': {
    title: 'Headings skip a level',
    why: 'Many screen reader users move through a page by its headings. A missing level sounds like missing content.',
  },
  'page-has-heading-one': {
    title: 'The page has no main heading',
    why: 'Many screen reader users look for the main heading first, to check they are on the right page.',
  },
  'empty-heading': {
    title: 'A heading has no text',
    why: 'Screen readers announce a heading and then say nothing, which sounds like missing content.',
  },
  region: {
    title: 'Some content sits outside the main parts of the page',
    why: 'Screen reader users jump between parts such as the menu and the main content. Anything outside them is easy to miss.',
  },
  'landmark-one-main': {
    title: 'The page does not mark its main content',
    why: 'Screen reader users cannot jump straight to the main content, so they go through the menu on every page.',
  },
  'landmark-unique': {
    title: 'Several parts of the page share one name',
    why: 'Screen readers list the parts of a page. When two sound the same, people cannot tell which one they want.',
  },
  'landmark-no-duplicate-main': {
    title: 'The page marks more than one main content',
    why: LANDMARK,
  },
  'landmark-no-duplicate-banner': { title: 'The page marks more than one header', why: LANDMARK },
  'landmark-no-duplicate-contentinfo': {
    title: 'The page marks more than one footer',
    why: LANDMARK,
  },
  'landmark-main-is-top-level': {
    title: 'The main content sits inside another part of the page',
    why: LANDMARK,
  },
  'landmark-banner-is-top-level': {
    title: 'The header sits inside another part of the page',
    why: LANDMARK,
  },
  'landmark-contentinfo-is-top-level': {
    title: 'The footer sits inside another part of the page',
    why: LANDMARK,
  },
  'landmark-complementary-is-top-level': {
    title: 'A sidebar sits inside another part of the page',
    why: LANDMARK,
  },
  'link-in-text-block': {
    title: 'Links in text are marked by colour alone',
    why: 'People who do not see the colour difference cannot tell the link from the words around it.',
  },
  tabindex: {
    title: 'The Tab key jumps around the page',
    why: 'People who use a keyboard expect to move in reading order. Here the page sets its own order, so they can lose their place.',
  },
  bypass: {
    title: 'There is no way to skip the menu',
    why: 'People who use a keyboard have to go through every menu link on every page before they reach the content.',
  },
  'skip-link': {
    title: 'The “skip to content” link does not work',
    why: 'People who use a keyboard press it to pass the menu, and nothing happens.',
  },
  'scrollable-region-focusable': {
    title: 'A scrolling area cannot be reached with a keyboard',
    why: 'People who do not use a mouse cannot scroll it, so they miss what is further down.',
  },
  'nested-interactive': {
    title: 'A button or link sits inside another one',
    why: 'Screen readers may not announce the inner one, and it is hard to reach with a keyboard.',
  },
  'frame-focusable-content': {
    title: 'An embedded page cannot be reached with a keyboard',
    why: 'It holds links or buttons, but the Tab key passes over them.',
  },
  'frame-title': {
    title: 'Embedded content needs a name',
    why: 'Screen reader users hear “frame” and cannot tell whether it is a map, a video or an advert.',
  },
  'frame-title-unique': {
    title: 'Several embedded items share one name',
    why: 'Screen reader users cannot tell them apart.',
  },
  'document-title': {
    title: 'The page has no title',
    why: 'The title is the first thing a screen reader says, and it names the browser tab.',
  },
  'html-lang-valid': { title: 'The page states a language that does not exist', why: LANGUAGE },
  'html-xml-lang-mismatch': { title: 'The page states two different languages', why: LANGUAGE },
  'valid-lang': { title: 'Some text is marked with a language that does not exist', why: LANGUAGE },
  'css-orientation-lock': {
    title: 'The page is forced on its side',
    why: 'Some people cannot turn their screen, such as when it is fixed to a wheelchair.',
  },
  'meta-viewport': {
    title: 'The page stops people zooming in',
    why: 'People with low vision zoom in to read. On a phone, this page may not let them.',
  },
  'meta-viewport-large': {
    title: 'The page limits how far people can zoom in',
    why: 'People with low vision may need text several times larger to read it.',
  },
  'meta-refresh': {
    title: 'The page reloads or moves on by itself',
    why: 'People who read slowly, or use a screen reader, lose their place before they finish.',
  },
  'avoid-inline-spacing': {
    title: 'Text spacing is locked',
    why: 'Some people with dyslexia or low vision widen the spacing to read. Here their settings have no effect.',
  },
  'autocomplete-valid': {
    title: 'Form fields do not say correctly what can be filled in for you',
    why: 'Browsers cannot fill in details such as a name or an email, which helps people who find typing or remembering hard.',
  },
  'form-field-multiple-labels': {
    title: 'A form field has more than one label',
    why: 'Screen readers may read only one of them, or the wrong one.',
  },
  'page-title-repeated': {
    title: 'Different pages have the same title',
    why: 'The title is what screen readers say first, and what browser tabs and history show. When it never changes, people cannot tell which page they are on.',
  },
  'hint-as-label': {
    title: 'Form fields lose their only label when someone types',
    why: 'The hint inside the field goes away with the first letter. People who forget easily, or who check the form before they send it, cannot see what each field was for.',
  },
  'label-title-only': {
    title: 'A form field has no label on screen',
    why: 'People cannot see what to type until they point at the field, and touch screens may never show it.',
  },
  'image-redundant-alt': {
    title: 'An image repeats the text beside it',
    why: 'Screen reader users hear the same words twice.',
  },
  'input-button-name': { title: 'Form buttons need words that say what they do', why: NO_NAME },
  'input-image-alt': { title: 'Image buttons need words that say what they do', why: NO_NAME },
  'area-alt': {
    title: 'Links on an image map need words',
    why: 'Screen reader users hear a link, and cannot tell where it leads.',
  },
  'server-side-image-map': {
    title: 'An image map works only with a mouse',
    why: 'People who use a keyboard cannot choose any of its links.',
  },
  'role-img-alt': {
    title: 'Pictures made with code need a text alternative',
    why: 'People who cannot see the picture are told that there is one, but not what it shows.',
  },
  'svg-img-alt': {
    title: 'Drawn icons and pictures need a text alternative',
    why: 'People who cannot see the picture are told that there is one, but not what it shows.',
  },
  'object-alt': {
    title: 'Embedded files need a text alternative',
    why: 'People whose browser or screen reader cannot open the file get nothing.',
  },
  'video-caption': {
    title: 'Videos need captions',
    why: 'Deaf and hard of hearing people cannot follow what is said.',
  },
  'no-autoplay-audio': {
    title: 'Sound plays by itself',
    why: 'It covers the voice of a screen reader, so people cannot hear how to stop it.',
  },
  blink: {
    title: 'Text blinks',
    why: 'Blinking text is hard to read, and it distracts people from the rest of the page.',
  },
  marquee: {
    title: 'Text scrolls by itself',
    why: 'Moving text is hard to read, and hard to click.',
  },
  accesskeys: {
    title: 'Two items share one keyboard shortcut',
    why: 'Pressing the shortcut may open the wrong one.',
  },
  'definition-list': {
    title: 'A list of terms is not put together properly',
    why: 'Screen readers may not say which description belongs to which term.',
  },
  dlitem: {
    title: 'Terms and descriptions sit outside their list',
    why: 'Screen readers may not say which description belongs to which term.',
  },
  'empty-table-header': { title: 'A table heading has no text', why: TABLE },
  'scope-attr-valid': { title: 'Table headings point the wrong way', why: TABLE },
  'td-headers-attr': { title: 'Table cells point to headings that are not there', why: TABLE },
  'th-has-data-cells': { title: 'Table headings do not belong to any cells', why: TABLE },
  'table-duplicate-name': {
    title: 'A table says its title twice',
    why: 'Screen reader users hear the same words twice before the table starts.',
  },
  'summary-name': { title: 'Sections that open and close need a name', why: NO_NAME },
  'aria-command-name': {
    title: 'Custom buttons and links need words that say what they do',
    why: NO_NAME,
  },
  'aria-toggle-field-name': { title: 'Custom checkboxes and switches need a label', why: NO_NAME },
  'aria-input-field-name': { title: 'Custom form fields need a label', why: NO_NAME },
  'aria-tab-name': { title: 'Tabs need a name', why: NO_NAME },
  'aria-treeitem-name': { title: 'Menu tree items need a name', why: NO_NAME },
  'aria-dialog-name': {
    title: 'Pop-up windows need a name',
    why: 'A window opens, and screen reader users are not told what it is for.',
  },
  'aria-tooltip-name': {
    title: 'Pop-up hints have no text',
    why: 'Screen reader users are told there is a hint, and then hear nothing.',
  },
  'aria-meter-name': {
    title: 'Gauges need a name',
    why: 'Screen reader users hear a number, and cannot tell what it measures.',
  },
  'aria-progressbar-name': {
    title: 'Progress bars need a name',
    why: 'Screen reader users hear a number, and cannot tell what is loading.',
  },
  'aria-hidden-body': {
    title: 'The whole page is hidden from screen readers',
    why: 'People who use a screen reader may hear nothing at all.',
  },
  'aria-hidden-focus': {
    title: 'Hidden items can still be reached with a keyboard',
    why: 'Screen reader users land on something that is never announced, and cannot tell where they are.',
  },
  'duplicate-id-aria': {
    title: 'Two items share one ID that a label relies on',
    why: 'A label can end up on the wrong item, so screen readers say the wrong name.',
  },
  'presentation-role-conflict': {
    title: 'An item is marked as decoration but still does something',
    why: ARIA,
  },
  'aria-required-attr': {
    title: 'Custom controls do not say what state they are in',
    why: 'Screen reader users cannot tell, for example, whether a box is ticked or a menu is open.',
  },
  'aria-roles': { title: 'Screen reader code names a kind of item that does not exist', why: ARIA },
  'aria-allowed-role': {
    title: 'An item tells screen readers it is something it is not',
    why: ARIA,
  },
  'aria-deprecated-role': {
    title: 'Screen reader code uses names that are out of date',
    why: ARIA,
  },
  'aria-allowed-attr': { title: 'Screen reader code does not fit the item it is on', why: ARIA },
  'aria-conditional-attr': {
    title: 'Screen reader code disagrees with the item it is on',
    why: ARIA,
  },
  'aria-prohibited-attr': {
    title: 'A name is given to an item that cannot have one',
    why: 'Screen readers may ignore that name. When the words on screen are hidden from them too, people hear nothing here.',
  },
  'label-content-name-mismatch': {
    title: 'The spoken name leaves out the words on screen',
    why: 'People who use voice control say what they see, such as “click Send”. When the name is different, nothing happens.',
  },
  'aria-valid-attr': { title: 'Screen reader code has a spelling mistake', why: ARIA },
  'aria-valid-attr-value': {
    title: 'Screen reader code has a value that does not work',
    why: ARIA,
  },
  'aria-roledescription': {
    title: 'A custom description is on an item that cannot have one',
    why: ARIA,
  },
  'aria-braille-equivalent': {
    title: 'Braille text has no spoken match',
    why: 'People who listen get less than people who read braille.',
  },
  'aria-text': { title: 'A link or button sits inside plain text', why: ARIA },
};

/** Questions for what the checks could not decide (D-094): asked, never stated as a problem. */
const UNDECIDED: Record<string, Plain> = {
  'keyboard-loop': {
    title: 'Can people leave this part with a keyboard?',
    why: 'The Tab key kept coming back here. An open window or an editor can do this on purpose, if there is another way out, such as Escape.',
  },
  'focus-hard-to-see': {
    title: 'Is it easy to see where the focus is?',
    why: 'Something changes when a keyboard user gets here, but only a little.',
  },
  'control-skipped': {
    title: 'Can people do this another way with a keyboard?',
    why: 'The Tab key does not stop here. That is fine if the arrow keys or another control do the same.',
  },
  'link-name-code': {
    title: 'Would people know where this link goes?',
    why: 'Its name is a long code. A screen reader reads it out letter by letter.',
  },
  'alt-says-little': {
    title: 'Do these descriptions say what the picture shows?',
    why: 'People who cannot see the picture get only these words. For a chart, map or screenshot, they need what it tells everyone else.',
  },
  'label-not-joined': {
    title: 'Are these words the label of the field?',
    why: 'If they are, join them to it with a label. Now, a tap on the words does nothing, and screen readers may not read them.',
  },
  'click-only': {
    title: 'Does this do something only when it is clicked?',
    why: 'It reacts to a mouse, but the Tab key does not stop on it and screen readers do not call it a control.',
  },
  'page-language': {
    title: 'Is the page marked with the right language?',
    why: 'Screen readers choose their voice by this mark. With the wrong one, every word is said wrongly.',
  },
  'focus-order': {
    title: 'Does the order make sense?',
    why: 'The focus jumps when people move through the page with a keyboard.',
  },
  'color-contrast': {
    title: 'Is this text easy to read?',
    why: 'The check could not measure the colours behind it. This is common when text sits on a picture or on blended colours.',
  },
  'color-contrast-dark': {
    title: 'Is this text easy to read in the dark theme?',
    why: 'The check could not measure the colours behind it.',
  },
  'wide-content': {
    title: 'Does this need to be so wide?',
    why: 'It makes the page scroll sideways on a small screen. Some tables, maps and charts need the width. Others can shrink, or scroll in a box of their own.',
  },
  'words-shortened': {
    title: 'Can people still read all of these words?',
    why: 'Some of the words are hidden. That is fine if they can be read in full somewhere else.',
  },
  'target-size': {
    title: 'Is this easy to tap?',
    why: 'The check could not measure its size, or the space around it.',
  },
  'video-caption': {
    title: 'Do these videos have captions?',
    why: 'People who are deaf need them. The check cannot watch a video.',
  },
  'aria-prohibited-attr': {
    title: 'Is this item read out correctly?',
    why: 'It has a name that some screen readers may ignore.',
  },
  'link-in-text-block': {
    title: 'Can people tell this link from the text around it?',
    why: 'Some people do not see the difference in colour.',
  },
  'frame-tested': {
    title: 'Can everyone use what is inside this frame?',
    why: 'It shows another page, which the check did not look into.',
  },
};

export const undecidedOf = (rule: string, help: string): Plain =>
  (Object.hasOwn(UNDECIDED, rule) ? UNDECIDED[rule] : undefined) ?? {
    title: `Check by hand: ${help}`,
    why: 'The check could not decide.',
  };

export const plainOf = (cause: string): Plain | undefined =>
  Object.hasOwn(PLAIN, cause) ? PLAIN[cause] : undefined;
