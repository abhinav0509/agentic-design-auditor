# Plan: from a good checker to an agent that does the work

Written 29 December 2026. Order is by how much work it saves the owner of a site.

| Phase | What                                 | Done when                                                                           |
| ----- | ------------------------------------ | ----------------------------------------------------------------------------------- |
| 1     | Fixes in React and Next.js code      | A fix proven on the page arrives as a one-attribute change in the right source line |
| 2     | Scan again and show what changed     | The report says what is gone, what is left and what is new                          |
| 3     | A report that earns its first minute | A new reader sees one real barrier and its fix before scrolling                     |
| 4     | A fair test                          | Results on pages nobody tuned Tenji on, with misses and false alarms                |
| 5     | AI where code cannot judge           | Descriptions that do not match their picture go to a person, with measured errors   |
| 6     | Keep watching                        | A scheduled scan reports only what is new                                           |

**Where it stands on 30 December 2026:** phases 1 to 4 are built. Phase 5 is connected but switched off, because it adds cost to every scan (D-120). Phase 6 is built and waits for a scheduler (D-118). None of it is live yet.

Learning from owners' answers needs real owners. It starts when they do.

## Phase 1: built sites

**Problem.** The code of a React site is components, not pages. Tenji may never run a customer's code, so it cannot ask the framework which line drew an element.

**Way.** Read the code as a pattern of everything a route could show, and line that up with the page that was scanned. A line is named only when every reading that fits the page gives the same line. Anything an outside package or stored HTML could have drawn is left alone.

**Trial** (throwaway code, 29 December 2026). Each element carried its true line, hidden from the matching.

| Site                                                         | Elements from its code | Right | Wrong | Left alone |
| ------------------------------------------------------------ | ---------------------- | ----- | ----- | ---------- |
| Invented site, five pages, with look-alikes meant to fool it | 150                    | 150   | 0     | 0          |
| Official Next.js blog example, four pages                    | 173                    | 95    | 0     | 78         |

A simpler way, comparing tags and attributes only, was wrong 3 times on the invented site. The 78 had one cause: a page that may show "not found" instead.

**After building it** (30 December 2026), the real mapper named all 173 of the blog example's elements correctly, and all 150 on the invented site.

**Steps**

1. The mapper (FR-46).
2. A fix goes to the source as one attribute, checked by its own guard (FR-47).
3. A fixed text goes only where the code draws one thing. A picture whose address is not fixed in the code, or an element drawn many times, becomes a question.
4. The fix job uses both, behind the same review and pull request as plain HTML.

**Not in this phase:** Vue, Svelte, style changes in components, and text that comes from a content system.
