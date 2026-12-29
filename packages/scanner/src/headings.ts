// The headings of a page as a screen reader gets them (FR-40, D-109): from the browser's own
// accessibility tree, so hidden headings are left out and a level set with aria-level counts.
import type { Page } from 'playwright';

export type Heading = { level: number; text: string };

/** Page content is untrusted: a page of endless headings must not fill the report. */
const MAX = 200;

export async function headingsOf(page: Page): Promise<Heading[]> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { nodes } = await cdp.send('Accessibility.getFullAXTree');
    const byId = new Map(nodes.map((n) => [n.nodeId, n]));
    const found: Heading[] = [];
    // Depth first is the order it is read in. A list, not recursion: a page can nest very deeply.
    const next = nodes.slice(0, 1).map((n) => n.nodeId);
    for (let id = next.pop(); id !== undefined && found.length < MAX; id = next.pop()) {
      const node = byId.get(id);
      if (!node) continue;
      if (!node.ignored && node.role?.value === 'heading')
        found.push({
          level: Number(node.properties?.find((p) => p.name === 'level')?.value.value ?? 2),
          text: String(node.name?.value ?? '')
            .trim()
            .slice(0, MAX),
        });
      next.push(...(node.childIds ?? []).toReversed());
    }
    return found;
  } finally {
    await cdp.detach();
  }
}
