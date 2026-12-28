/// <reference lib="dom" />
/** In the page: a selector for one element, by its id when that is unique, else by its place. */
export type PathOf = (el: Element) => string;

/** Runs in the page, before anything there that needs `window.tenjiPathOf`. */
export function installPathOf() {
  const pathOf: PathOf = (el) => {
    if (el.id && document.querySelectorAll(`#${CSS.escape(el.id)}`).length === 1)
      return `#${CSS.escape(el.id)}`;
    const root = el.getRootNode();
    if (root instanceof ShadowRoot) return pathOf(root.host);
    const parts: string[] = [];
    for (let e: Element | null = el; e; e = e.parentElement) {
      const { tagName } = e;
      const same = Array.from(e.parentElement?.children ?? [e]).filter(
        (x) => x.tagName === tagName,
      );
      parts.unshift(
        e.parentElement
          ? `${tagName.toLowerCase()}:nth-of-type(${String(same.indexOf(e) + 1)})`
          : tagName.toLowerCase(),
      );
    }
    return parts.join(' > ');
  };
  (window as unknown as { tenjiPathOf: PathOf }).tenjiPathOf = pathOf;
}
