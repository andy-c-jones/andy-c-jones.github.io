---
title: "Building a Daily Journal with the GitHub Copilot App"
date: '2026-12-22'
author: "Andrew 'AJ' Jones"

tags: ['AI', 'Agentic AI', 'GitHub Copilot', '.NET', 'WinUI 3', 'Astro']
categories: ['AI Engineering']

image:
    url: '/images/daily-journal-app.webp'
    alt: 'The Daily Journal Windows app showing Monday 21 December 2026: a calendar and saved days on the left, and a YouTube source card for Bertha (Intro Theme) with its note on the right'

---

I watch, read and listen to a lot of things that spark ideas, and most of those ideas evaporate by the evening. I wanted a low-friction way to catch them as I go and turn them into something I could publish here. This afternoon I built that: a small Windows app called Daily Journal, and a new [Journal](/journal/) section on this site that turns its output into a timeline.

I built both with the GitHub Copilot app, using a Project and Copilot Fusion. This post is a technical breakdown of how the pieces fit together, how quickly it came together, and what the trade-offs are. The Daily Journal app lives in a private repo, and the website changes are in a public pull request:

- [andy-c-jones/andy-c-jones.github.io#117](https://github.com/andy-c-jones/andy-c-jones.github.io/pull/117): the journal collection, timeline and post embeds on this site

## The shape of the solution

There are two independent codebases and one shared contract between them:

1. **Daily Journal** is a .NET 11 desktop app with a WinUI 3 interface. It captures links and my thoughts about them, keeps private drafts on my PC, and exports one Markdown file per day.
2. **This website** is an Astro static site. It reads those Markdown files as a content collection, validates them at build time, and renders a timeline, a page per day, and cards I can drop into blog posts.
3. **The contract** is a dated Markdown file at `src/content/journal/YYYY-MM-DD.md` with a small, strict YAML frontmatter.

Nothing talks to anything else at runtime. The app writes a file into my local Git checkout of the website; Git and the static build do the rest. That was deliberate: there is no API, no database and no server to keep running.

## How it came together

I started by describing what I wanted to the Copilot app at about 15:53 UTC. Inside one Project, the work was split into two sessions, one for the app repository and one for the website, each on its own isolated branch. Both worked in parallel from the same Markdown contract, which is what kept them from drifting apart.

At roughly 16:09, about 17 minutes of elapsed time later, I had a working desktop app exporting Markdown and a local preview of the site rendering it. That is wall-clock time from my first request, not a measure of how long any agent spent running.

The next hour was iteration, and that's where my time went. I used the app, looked at the previews and asked for changes:

- backdating, so I could pick a past date from a calendar and journal it;
- a per-item "What did this spark?" note, separate from the day's reflection;
- a native Fluent look, with Mica, the system accent colour and proper cards;
- automatic link details, so I don't type titles or thumbnails;
- a shared optional `creator` field, added to both sides of the contract together;
- an app icon and calendar polish;
- checking a genuine export from the app against the Astro site rather than only hand-written fixtures.

The site pull request, including my first real entry, merged at 17:01 UTC. The app pull request was opened at 17:09 and merged a few minutes later.

The division of labour matters here. I set the direction, made the product decisions, used the thing, reviewed the changes and chose what to merge. Copilot wrote the code, the tests and the documentation, ran the builds, and drove the app and site previews to check its own work. That isn't me handing over judgement; it's me spending my time on judgement instead of typing.

## Inside the Windows app

### Technology

The solution has three projects:

- `Journal.Core` targets `net11.0`. It holds the entry model, Markdown parsing and rendering, draft storage, link lookups and the export logic. It uses YamlDotNet for the frontmatter.
- `Journal.Windows` targets `net11.0-windows10.0.19041.0` and uses WinUI 3 through the Windows App SDK. It's an unpackaged x64 app that bundles its Windows App SDK runtime, so I can run it straight from a build with `dotnet run`.
- `Journal.Core.Tests` is an MSTest project covering the capture workflow and link lookups, using temporary checkouts and fake HTTP responses rather than the network.

Keeping the logic in a plain class library means the interesting behaviour is testable without the UI.

### A day in the app

The window has a calendar and a **Saved days** list on the left, and the selected day on the right.

![The Daily Journal Windows app showing Monday 21 December 2026: a calendar and saved days on the left, and a YouTube source card for Bertha (Intro Theme) with its note on the right](/images/daily-journal-app.webp)

1. **Pick a day.** I can pick any date in the calendar or open one from the saved list. A past date without an entry becomes a new backdated entry as soon as I edit it. Saved days are labelled by whether they have a private draft, an exported Markdown file, or both.
2. **Paste a link.** A YouTube video, a podcast episode, an article, a book link or a bare ISBN. A card appears immediately and the cursor jumps into its note box. That detail is the whole point: the only thing I have to type is the thought.
3. **Let it look things up.** While I type, the card fills in its title, creator and thumbnail. If a lookup fails, the card opens its editable fields instead. I can change the type, title, link or cover at any time.
4. **Write the insight for each source.** Each card has its own "What did this spark?" note. That becomes the item's `note`.
5. **Reflect on the day.** Separately, there's one box for the day as a whole: what stuck, what connected across the sources. That becomes the body of the Markdown file. Notes are optional; the app lists sources that still have no note, but it doesn't nag.
6. **Export.** When I'm happy, **Export Markdown…** writes the day into my website checkout after I confirm the exact destination.

In practice this means I can paste a link when I finish a video, type a sentence, and get on with my day. In the evening, or the next morning, I can come back, tidy the notes, add a reflection and export.

### Link lookups without API keys

I didn't want to manage API keys for a personal tool, so `LinkMetadataClient` only uses free public sources:

- YouTube and Spotify oEmbed for titles, channels and thumbnails;
- the iTunes lookup API for Apple Podcasts episodes;
- Open Library for ISBNs and book links (an ISBN becomes a link to its Open Library page);
- Open Graph and HTML meta tags for everything else.

Requests time out after ten seconds and at most 1 MB of HTML is read from a page. Any failure returns "nothing found" rather than an error, and the card simply becomes editable. Only HTTPS thumbnails are accepted.

### Private drafts versus Markdown history

There are two kinds of storage, and the distinction is important:

- **Private drafts** are JSON files under `%LOCALAPPDATA%\DailyJournal`, outside both Git repositories. They're saved on every edit, so I never lose a half-written thought. You can point the app at a different folder with `DAILYJOURNAL_DATA_DIR`, which is handy for testing.
- **Exported Markdown** in the website checkout is the source of truth for any day that's been exported. When the app starts, it reads those files back, so I can open an old entry, edit it and export again.

Writes go to a temporary file first and are then moved into place, so a crash mid-save doesn't leave a half-written file.

### Export safety and round-tripping

Because the app writes into a Git repository that ends up public, the export is deliberately cautious:

- I choose the website checkout myself. It must be a local Git checkout (not a network drive) with a `src` folder and Astro in `package.json`, and the journal path can't go through links or junctions.
- Export always asks me to confirm the destination. Replacing an existing day needs its own confirmation.
- If the file changed on disk since I opened it, for example after a `git pull`, the app refuses to overwrite it and my draft stays private.
- Frontmatter it doesn't recognise is reported, not silently overwritten.
- Frontmatter is written by a YAML serialiser with every string double-quoted. The reflection is escaped so it stays plain prose rather than accidentally becoming Markdown syntax or HTML.
- Parsing an exported file and exporting it again produces identical bytes, and editing only the sources leaves the reflection exactly as it was. That keeps Git diffs honest.

The app never commits, pushes or publishes anything. Exporting is not publishing.

## The shared Markdown contract

This is a complete, synthetic example of what the app exports:

```markdown
---
date: "2026-01-15"
sources:
- type: "article"
  title: "An example article about habits"
  url: "https://example.com/articles/habits"
  creator: "Example Magazine"
  note: "Small, boring routines beat big plans I never start."
- type: "book"
  title: "ISBN 9780000000000"
  url: "https://openlibrary.org/isbn/9780000000000"
---

A quiet day. Both sources pushed me towards doing one small thing every morning.
```

The rules are short:

- `date` is a quoted calendar date and must match the filename.
- `sources` is an ordered list, and can be empty for a reflection-only day.
- Each source has a `type` of `youtube`, `podcast`, `book` or `article`, a non-blank `title` and an absolute HTTPS `url`.
- `thumbnailUrl`, `creator` and `note` are optional. Empty ones are left out.
- The body is the day's reflection, as plain Markdown prose.

Both sides enforce the same rules. The app validates before it writes and when it reads; the site uses a strict Zod schema, so a misspelt or extra field fails the build instead of quietly disappearing. Adding `creator` meant changing both sides together, which is exactly the friction I want for a contract.

## Inside the website

### A content collection per journal

The site uses Astro's content layer. The `journal` collection loads `src/content/journal/*.md` and derives each entry's ID from its date, throwing a clear error if the filename and the date disagree. HTTPS URLs are checked by the same helper used elsewhere on the site, which also rejects URLs with embedded credentials.

To see how the timeline behaves with years of entries, there's a script, `node scripts/journal-mock.mjs`, that generates 400 synthetic days into an ignored folder. Those mock entries only load in the dev server and are excluded from production builds, and a real entry always wins over a mock on the same date.

### Timeline, day pages and source cards

The [Journal](/journal/) page groups entries into a timeline by year and month, with jump links to each year. Each day gets its own page with the reflection, then a "Reading, watching and listening" list of source cards, with the timeline alongside.

Each source card shows its type, title, creator (or the site's hostname if there isn't one), thumbnail and note. Media is embedded where it's safe and supported:

- YouTube videos show a thumbnail first and only load the privacy-enhanced `youtube-nocookie.com` player when clicked.
- Spotify episode links get a lazy-loaded Spotify player.
- Everything else renders as a linked card.

Thumbnails load in the reader's browser; the build doesn't download them. The reflection is rendered with raw HTML disabled.

### Deep links into a day

Each source card has a stable anchor derived from a hash of its URL rather than its position. If I reorder the sources on a day, links into it keep working. Changing a source's URL does break references to it, and if the same URL appears twice on one day, links go to the first one.

## Embedding a journal day in a post

The part I'm most pleased with is that I can now reference my journal from a blog post with one line of Markdown. Here is my real entry from 21 December, embedded in this post:

[Journal](journal:2026-12-21)

That card is all it took. Here's how I made it:

1. In Daily Journal, I selected 21 December and exported it. That created `src/content/journal/2026-12-21.md` in my website checkout.
2. I reviewed and committed that file, and it was published to the site with the journal pull request. Once the entry exists in the content collection, Astro knows about that day.
3. In this post, I typed a single Markdown link on its own line, with a blank line before and after it:

```markdown
[Journal](journal:2026-12-21)
```

When the site builds, it spots any paragraph that is only a `journal:` link, looks up that day, and replaces the link with a card. The card shows the date and a short preview of the day's reflection, with the first available source thumbnail, or a date tile if there isn't one, and it links to the full day. 21 December was a sofa-bound flu day spent rewatching *Bertha*, and all my thoughts went into the per-video notes rather than a day reflection, so the card shows the date and the first video's thumbnail without a preview.

It's important to say what this is not: it's a preview card linking to the entry, not the whole entry pasted into the post. The notes and videos stay on the day page.

There's also a form that points at a single item on a day, using the exact source URL from the export:

```markdown
[Journal item](<journal:2026-01-15#https://example.com/articles/habits>)
```

That card shows the item's title and type and opens the day page at that item. Both forms are checked at build time: if the day or item doesn't exist, the build fails and names the post that referenced it. A link mixed into a sentence also fails, because a card can't sit in the middle of a paragraph.

## Publishing

Publishing is the same as the rest of the site:

1. Export a day from Daily Journal into the local checkout.
2. Run `npm run dev` and check it at `/journal/`.
3. Commit and push to `main`, or merge a pull request.
4. A GitHub Actions workflow builds the static site and deploys it to GitHub Pages.

There's no draft or private mode on the site. Anything I commit to the repository is public, which is why the private drafts live outside it.

## What I can do today

- Capture YouTube, podcast, article and book links (or ISBNs) as I go, with details filled in automatically.
- Write a note for each item and a reflection for the day, and backdate entries.
- Keep unfinished days private on my PC, and re-open and edit exported days.
- Export a day as Markdown, review it with Git, and publish it to the [Journal](/journal/).
- Drop a day or a single item into any post with one line of Markdown.

## Limitations and trade-offs

It's a personal tool, built in an afternoon, and it has the edges you'd expect:

- **Windows only.** It's a WinUI 3 app for x64 Windows. I can't capture from my phone yet, which is where a lot of my reading happens.
- **Unsigned builds.** I run it from source. PCs that enforce Smart App Control may block an unsigned local build.
- **Lookups are best-effort.** Free public metadata is patchy. Some sites return poor titles or no image, and I fix those by hand.
- **Publishing is manual on purpose.** Export, review, commit and push are separate steps. That's slower than one button, but it means nothing reaches a public repository without me looking at it.
- **A strict contract has a cost.** Every new field needs a change in both repositories. I think that's the right trade, because silent drift would be worse.
- **Third-party media.** Thumbnails and players come from YouTube, Spotify and the other source sites, so readers' browsers do contact them when they view a journal page.
- **There is no search or tagging** yet. The timeline and links are the only ways in.
- **It's new.** The tests cover the core workflow and the site validates everything at build time, but it hasn't had months of daily use yet.

## What I took away from it

The speed is the obvious headline: a working app and site preview in about 17 minutes, and both pull requests merged roughly an hour and twenty minutes after I started. But the speed wasn't the most interesting part.

What made it work was a small, explicit contract that two pieces of work could build against in parallel, plus fast feedback: I could use the app, look at the site, and ask for the next change straight away. Most of my contribution was product judgement and review, and the time I saved on implementation went into the details I actually care about, like the cursor landing in the note box and the export refusing to overwrite my changes.

Now I have a tool I'll actually use every day, and a place on this site where those small thoughts can accumulate instead of evaporating.
