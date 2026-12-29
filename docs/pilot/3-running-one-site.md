# 3. Running one site, step by step

Do one site from start to end before you begin the next. Keep the [record sheet](4-record-sheet.md) open.

## Before the very first pilot

- [ ] The permission note has been checked by someone who knows data protection.
- [ ] The delete command works on the live site, and has been tried there on a site made for that. It must run next to the live pictures, as a one-off Cloud Run job. **On 2026-12-29 that job did not exist.**
- [ ] You have read [what the rehearsal found](rehearsal-2026-12-29.md).

## 1. Get the yes

- [ ] Send [the ask](1-the-ask.md), then [the permission note](2-permission-and-data.md).
- [ ] Wait for the written answers. No scan before that.
- [ ] Put the deletion date in your calendar.

## 2. Agree on the pages

Tenji's app opens the home page and then the first pages in the site's `sitemap.xml`, 10 at most. **You can't pick pages in the app.** So:

- [ ] Open `[address]/sitemap.xml` together and look at the first 9 pages.
- [ ] If a page there must be left out, stop. Don't scan from the app. The command line takes a list of pages instead: `pnpm report --requested-by <email> <page> <page>`. Ask Tenji's builder to set that up.
- [ ] If there is no sitemap, Tenji checks the home page only.
- [ ] Tenji doesn't read `robots.txt`. If the site asks robots to stay out of a page, treat that as "leave it out".

## 3. Check by hand first

Do this **before** you open Tenji's report, so its answers don't shape your list. Take about 30 minutes, on the same pages.

- [ ] **Keyboard:** put the mouse away. Can you reach and use everything with Tab, Shift+Tab, Enter, Space and the arrow keys? Can you always see where you are?
- [ ] **Screen reader:** on a Mac, turn on VoiceOver with Cmd+F5. Listen to the headings, links, pictures and forms. Does each one make sense?
- [ ] **Large text:** zoom to 200%. Is anything cut off?
- [ ] **Small screen:** open it on your phone.
- [ ] Write every problem on the sheet, with its page and place, and the time you finished.

You are not the expert here, and this list will miss things too. That is fine. It only has to be made on its own.

## 4. Scan

**If the owner has a GitHub account** (needed for accepting fixes in Tenji):

1. They open Tenji, sign in with GitHub and add the site.
2. They prove it is theirs, in one of the three ways the page shows.
3. If their code is on GitHub, in plain HTML or in Next.js with the app folder, they connect that one repository.
4. They press **Scan now**. The sample shop's six pages took 5 to 7 minutes and cost about $0.40.
5. They press **Open results**.

They do this themselves, so that the decisions are recorded as theirs.

**If they have no GitHub account:** use the free check on Tenji's site. It lists every problem it finds, but makes fixes for the three most serious kinds only. Write on the sheet that you used it.

If the scan fails or a page can't be opened, write that down too. It is a result.

## 5. Go through it together

- [ ] Let them read each fix first. Ask "What would you do with this one?" and wait.
- [ ] They decide. Don't argue for a fix, and don't explain it before they have answered.
- [ ] If they reject one, ask them to type the reason.
- [ ] If the fixes were made from the address alone, there are no buttons. Write each answer on the sheet.
- [ ] Look at "A person should check these" and at the headings. Is anything there wrong or useless?

Then ask, and write the answers in their own words:

1. What was useful?
2. What was wrong?
3. What was confusing?
4. Would you use it again? Why?

## 6. The pull request

Only when the code is connected and they accepted something.

- [ ] They press the button that opens the pull request.
- [ ] Their developer reviews it and decides. Write down anything they change or question.
- [ ] After it is merged and online, scan again. Write down what is really gone.

## 7. Count

Decisions made in Tenji are counted for you:

```sh
BEACON_DATABASE_URL="$(gcloud secrets versions access latest --secret=tenji-database-url)" pnpm site results <address>
```

It only reads. Copy the numbers to the sheet, then compare your list from step 3 with the report.

## 8. Finish

- [ ] Send the owner their report, your own list, and a thank you.
- [ ] Write one paragraph on what went badly in this kit, and fix the kit.
- [ ] Check that every count is on the sheet. After the delete, `pnpm site results` has nothing left to count.
- [ ] On the agreed date, delete the site's data and the backups that hold it, and tell the owner when it is done.
