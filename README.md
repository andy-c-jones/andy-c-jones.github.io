# Dark Peak Development
My personal site and blog which can be found at [darkpeak.dev](https://darkpeak.dev).

[![Built with Astro](https://astro.badg.es/v2/built-with-astro/tiny.svg)](https://astro.build) 

## 🚀 Development

| Command           | Action                                       |
| :---------------- | :------------------------------------------- |
| `npm install`     | Installs dependencies                        |
| `npm run dev`     | Starts local dev server at `localhost:4321`  |
| `npm run build`   | Build your production site to `./dist/`      |
| `npm run preview` | Preview your build locally, before deploying |

## RSS feed

`/rss.xml` (`src/pages/rss.xml.ts`, built with `@astrojs/rss`) is an RSS 2.0 feed of the same stream as the homepage: the latest 20 blog posts and journal days, newest first, sharing `getFeedItems()` in `src/utils/feed.ts`. Each item has full content made reader-safe: posts include their rendered HTML, and journal days include the reflection and each source with its link, creator and note. Journal, Fun and media embeds become plain links or thumbnails, scripts and iframes are removed, and every URL is absolute against `site` in `astro.config.mjs`. Untitled journal days use their date as the item title. Every page links the feed with `<link rel="alternate">`, and readers can subscribe from the homepage heading or the footer RSS icon. Mock journal days and demo posts are excluded from production builds, so they never appear in the feed.

## Publishing the journal

Export a day from the journal app into your local website checkout as UTF-8 Markdown at `src/content/journal/YYYY-MM-DD.md`. Use the same quoted calendar date in the YAML frontmatter as in the filename. The Markdown body is the reflection; raw HTML is not rendered.

The frontmatter must include a `sources` list in the order you want it displayed, or `sources: []` for a reflection without sources. Each source needs a `type` (`youtube`, `podcast`, `music`, `book`, `article`, or `tweet`), a nonblank `title`, and an absolute HTTPS `url`. An optional `thumbnailUrl` must also use absolute HTTPS. An optional plain-text `creator` credits the channel, podcast, or author on the card; otherwise the source hostname is shown. Add an optional plain-text `note`: a sentence or two about the thought or insight the source sparked. It appears on the card separately from the day's reflection; missing or blank notes are hidden. No embed code or other source fields are accepted.

An optional plain-text day-level `title` names the entry in the homepage feed, journal timelines, entry page, and journal reference cards. The date is always shown as metadata, and URLs stay date-based. When `title` is missing or blank, no heading is shown; timelines link with the date instead.

Use the direct video or episode page to enable an embed: standard YouTube video, Shorts, live and share URLs are supported, as are Spotify episode URLs on `open.spotify.com`. For `music`, use a Spotify track, album or playlist URL on `open.spotify.com` (for example `https://open.spotify.com/track/<id>`); other `music` URLs render as linked cards. Spotify players load lazily as they scroll into view, on entry pages and in the homepage feed; until a player reports it is ready, the card shows the cover art (if `thumbnailUrl` is set) and a link to Spotify, which stays in place if the player can't load. Other podcast links and unrecognized YouTube URLs render as linked cards. For `tweet`, use the post's `x.com` or `twitter.com` status URL, a short text snippet as `title`, and optionally the author as `creator`; the card renders from the saved snapshot for that status ID (see [Tweets](#tweets)), or as a plain link card if there isn't one. For books, supply the purchase URL and, if available, a cover image you can use. Thumbnails load in readers' browsers; the build does not download them.

Review the export locally with `npm run dev` at `/journal/`, then commit the entry and publish through the site's existing Git workflow. Exporting does not publish; anything committed to this public repository is public.

### Previewing the timeline at scale

Run `node scripts/journal-mock.mjs` to generate 400 synthetic days over the last three years. Pass an end date, such as `node scripts/journal-mock.mjs 2026-12-22`, to reproduce a particular preview. Run `node scripts/journal-mock.mjs --clear` to remove only generated files.

The generated files go in the ignored `src/content/journal/.mock/` directory, separate from app exports. They are loaded only by the dev server; production builds exclude them. If a mock date matches a real export, the real entry takes precedence. Mock source links use `example.com` and do not load external players.

The homepage also includes mock days in dev. To preview posts and journal days together in its latest 20 items, generate mocks with an end date close to a recent post's publication date. The homepage timeline lists those same items, newest first, by title (untitled journal days show their date) and jumps to each card; on mobile, open **Jump to entry** above the feed. The feed renders each post and journal day in full, using the same components as their own pages; Fun app embeds in the feed load only when clicked, and YouTube players always load on click. In the timeline, posts are highlighted with a filled marker, a bold title and a **Post** tag. The profile lives on the About Me page (`/about/`).

### Referencing the journal in a blog post

Put either Markdown link on its own line, with a blank line on each side:

```markdown
[Journal](journal:2025-02-03)

[Journal item](<journal:2025-02-03#https://example.com/my-source>)
```

The first creates a card with the date and a reflection preview. The second uses the item's exact exported `url`; it shows the item title and type, and opens the entry at that item. Cards use an available thumbnail or a date tile. Item links stay valid when reordered, but changing a source URL requires updating references to it. When a day repeats the same source URL, the link opens the first occurrence. A missing day or item fails the build with the referring post's name.

### Embedding a Fun project in a blog post

Put each link in its own Markdown paragraph:

```markdown
[Tea Bag Savings](fun:tea-bag-savings)

[Conway's Game of Life](fun:game-of-life#embed)
```

The first renders a thumbnail, title and summary linking to the project. Add `#embed` to put the working app directly in the post; readers can also open its full page. Use the slug from the Fun page's URL. An unknown slug fails the build with the post's name.

## Tweets

Posts on X render as static, site-styled cards from a saved snapshot: author, avatar, text with links, date, photos and GIF or video posters. Pages load nothing from X by default. A tweet with a video or GIF also gets a **Load from X** button that swaps in X's official embed, loading `platform.x.com/widgets.js` only then; if X can't load (for example, a blocker), the static card stays with a message. Every card links to the post with **View on X**. The RSS feed gets the text, images and links, without scripts.

Quote a tweet in a blog post with a link on its own line:

```markdown
[Tweet](<tweet:https://x.com/thdxr/status/2136891712886972585>)
```

Journal days use a source with `type: "tweet"` (see above). Both look up `src/data/tweets/<id>.json` by the status ID; a missing snapshot renders a link card and, in posts, logs a build warning.

### Saving a snapshot

```sh
npm run tweet:snapshot -- https://x.com/<handle>/status/<id>
```

This writes `src/data/tweets/<id>.json` and downloads the avatar and media to `public/images/tweets/<id>/` (`avatar.<ext>`, `1.<ext>`, ...); images are never hotlinked. It tries X's syndication endpoint (`cdn.syndication.twimg.com/tweet-result`, with react-tweet's token), then falls back to X's oEmbed endpoint, which has only the text, author and date, so no avatar or media are saved. If syndication is unavailable and you want the avatar and media, add `--fxtwitter` to also try the third-party FxTwitter API (`api.fxtwitter.com`) before oEmbed. Commit both the JSON and the images. The Daily Journal app writes the same files.

Snapshot format:

```json
{
  "id": "2136891712886972585",
  "url": "https://x.com/thdxr/status/2136891712886972585",
  "authorName": "dax",
  "authorHandle": "thdxr",
  "authorAvatar": "/images/tweets/2136891712886972585/avatar.jpg",
  "text": "Plain text with links expanded; media links removed.",
  "createdAt": "2026-12-26T18:27:40.000Z",
  "media": [
    { "type": "photo", "src": "/images/tweets/<id>/1.jpg", "width": 1200, "height": 800, "alt": "" }
  ],
  "fetchedAt": "2026-12-30T13:38:07.234Z"
}
```

`url` is the canonical `https://x.com/<handle>/status/<id>`, and the file name must match `id`. `authorAvatar` is optional. `media` holds up to four items of type `photo`, `video` or `animated_gif`; for videos and GIFs, `src` is the poster image. `width` and `height` may be `0` when unknown, and `alt` may be empty. `src` and `authorAvatar` must be site paths under `/images/tweets/`.

### Previewing tweet cards

`node scripts/tweet-mock.mjs` adds a dev-only journal day (31 December 2099) with a photo tweet, a video tweet and a tweet without a snapshot. Its snapshots go in the git-ignored `src/data/tweets/.mock/` and `public/images/tweets/.mock/`, which production builds leave out. Remove it all with `node scripts/tweet-mock.mjs --clear`.

