# 2. Permission and data note

> **For you, not for the owner of the site:** this is a draft in plain words, not legal advice. Have it checked before the first pilot, above all for a site with visitors in the EU or the UK. The project's own rules (addendum 2.11) also ask for a data processing agreement before pilots. This note does not replace one. The facts were checked against the code and the cloud settings on 2026-12-29.

Send everything below the line. Fill in the [brackets].

---

**Site:** [address]
**Who is asking:** [your name, email]
**Date:** [date]

## What I would like to do

1. Open up to 10 public pages of your site with Tenji, more than once if we fix something and check again.
2. Check the same pages by hand.
3. Go through the results with you.

Tenji opens each page several times, for example wide, narrow and in a dark theme. The visits may show up in your visitor numbers.

## What Tenji keeps

- A copy of each page's code and visible words.
- Pictures of parts of the pages. **They show whatever is on the page,** so please leave out pages that show people's private details.
- The problems it found, the fixes it wrote, and what you decided about each one.
- If you sign in: your name and email address from GitHub.

## Where it goes

| Who          | What they get                                                                         | Where                |
| ------------ | ------------------------------------------------------------------------------------- | -------------------- |
| Google Cloud | Runs Tenji and stores the pictures                                                    | United States (Iowa) |
| Supabase     | Stores everything else in the list above                                              | India (Mumbai)       |
| Anthropic    | Parts of a page's code and words, and pictures from it, so its AI can write the fixes | See its own policy   |
| GitHub       | Only if you connect your code: the pull request with the fixes you accepted           | See its own policy   |

Tenji removes things that look like passwords or keys before it sends text to the AI. That can miss some, so please don't include pages that hold any.

Anthropic says it normally deletes what it receives this way within 30 days, with some exceptions. Its [current policy](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data) is what counts.

## Who sees it

You, me, and anyone you give the report's link to. The link stops working after a set time: a day when it is opened from your account, 14 days when it comes from the free check.

I won't name you or your site to anyone, or show its pages, unless you say yes to that below.

## If you connect your code

You choose which repository. GitHub will ask you to let Tenji read and write its code and open pull requests. Tenji's own rules allow it to write only to new branches that start with `beacon/`, and never to your main one. You can take the access away at any time in your GitHub settings.

## Deleting it

I'll delete everything Tenji keeps about your site on **[date]**, or sooner if you ask. Tenji doesn't do this on its own yet, so I do it by hand. Four things don't go at once, or at all:

- **Pictures** can still be recovered from Google's storage for 7 days after I delete them.
- **Backups** of the database keep a copy until I delete those too. I'll do that by **[date]**.
- **A log** of who decided what and when, with any reason or answer you typed, and what each scan cost. It is made so that nobody can change it, me included. Please don't type private details into those boxes.
- **Pull requests** on your GitHub are yours, and stay there.

Your sign-in account is separate from the site. Tell me if you want that deleted too.

## Your answer

Please reply to this message with your answers. You can change any of them later.

1. I may decide this for the site named above: **yes / no**
2. You may scan its public pages with Tenji, as described here: **yes / no**
3. Pages to leave out: **[list, or none]**
4. You may write about the results without naming me or the site, for example "a small pottery shop": **yes / no**
5. You may name the site when you write about the results: **yes / no**
6. You may show pictures of its pages: **yes / no**
