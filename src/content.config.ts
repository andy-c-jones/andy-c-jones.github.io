import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";
import { parseHttpsUrl } from "./utils/journal";

const books = defineCollection({
  loader: glob({ base: "./src/content/books", pattern: "**/*.{md,mdx}" }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    image: z.object({
      url: z.string(),
      alt: z.string(),
    }),
    website: z.string().url().optional(),
  }),
});

const posts = defineCollection({
  loader: glob({
    base: "./src/content/posts",
    pattern: import.meta.env.DEV
      ? "**/*.{md,mdx}"
      : ["**/*.{md,mdx}", "!journal-reference-demo.md", "!fun-widget-demo.md"],
  }),
  schema: z.object({
    title: z.string(),
    date: z.string(),
    author: z.string(),
    description: z.string().optional(),
    tags: z.array(z.string()).optional(),
    categories: z.array(z.string()).optional(),
    image: z.object({
      url: z.string(),
      alt: z.string(),
    }),
  }),
});

const journalDate = z.iso.date("Expected a real calendar date in YYYY-MM-DD format.")
  .refine((date) => !date.startsWith("0000"), "The calendar year must be at least 0001.");

const httpsUrl = z.string().refine((value) => parseHttpsUrl(value) !== null, "Expected an absolute HTTPS URL without credentials.");

const journalSchema = z.strictObject({
  date: journalDate,
  title: z.string().trim().optional().transform((title) => title || undefined),
  sources: z.array(z.strictObject({
    type: z.enum(["youtube", "podcast", "music", "book", "article", "tweet"]),
    title: z.string().trim().min(1),
    url: httpsUrl,
    thumbnailUrl: httpsUrl.optional(),
    creator: z.string().trim().optional(),
    note: z.string().trim().optional(),
  })),
});

function journalLoader(base: string) {
  return glob({
    base,
    pattern: "*.md",
    deferRender: true,
    generateId: ({ entry, data }) => {
      if (typeof data.date !== "string" || entry !== `${data.date}.md`) {
        throw new Error(`Journal entry ${entry} must be named YYYY-MM-DD.md and match its quoted date.`);
      }
      return data.date;
    },
  });
}

const journal = defineCollection({
  loader: journalLoader("./src/content/journal"),
  schema: journalSchema,
});

const mockLoader = journalLoader("./src/content/journal/.mock");
const journalMock = defineCollection({
  loader: {
    name: "dev-journal-mock",
    async load(context) {
      if (import.meta.env.DEV) await mockLoader.load(context);
      else context.store.clear();
    },
  },
  schema: journalSchema,
});

// Saved tweet snapshots (src/data/tweets/<id>.json), written by `npm run tweet:snapshot`. Media is local, never hotlinked.
const sitePath = (prefix: string) => z.string().refine((value) => value.startsWith(prefix) && !value.includes(".."), `Expected a site path under ${prefix}`);
const tweetSchema = z.object({
  id: z.string().regex(/^\d{1,20}$/),
  url: z.string().regex(/^https:\/\/x\.com\/[A-Za-z0-9_]{1,15}\/status\/\d{1,20}$/, "Expected a canonical https://x.com/<handle>/status/<id> URL."),
  authorName: z.string().trim().min(1),
  authorHandle: z.string().regex(/^[A-Za-z0-9_]{1,15}$/),
  authorAvatar: sitePath("/images/tweets/").optional(),
  text: z.string(),
  createdAt: z.iso.datetime({ offset: true }),
  media: z.array(z.object({
    type: z.enum(["photo", "video", "animated_gif"]),
    src: sitePath("/images/tweets/"),
    // 0 means the size is unknown.
    width: z.number().int().nonnegative(),
    height: z.number().int().nonnegative(),
    alt: z.string().optional(),
  })).default([]),
  fetchedAt: z.iso.datetime({ offset: true }),
}).refine((tweet) => tweet.url.endsWith(`/status/${tweet.id}`), "The url must end with /status/<id>.");

function tweetLoader(base: string) {
  return glob({
    base,
    pattern: "*.json",
    generateId: ({ entry, data }) => {
      if (typeof data.id !== "string" || entry !== `${data.id}.json`) {
        throw new Error(`Tweet snapshot ${entry} must be named <id>.json and match its "id".`);
      }
      return data.id;
    },
  });
}

const tweets = defineCollection({ loader: tweetLoader("./src/data/tweets"), schema: tweetSchema });

const tweetMockLoader = tweetLoader("./src/data/tweets/.mock");
const tweetsMock = defineCollection({
  loader: {
    name: "dev-tweet-mock",
    async load(context) {
      if (import.meta.env.DEV) await tweetMockLoader.load(context);
      else context.store.clear();
    },
  },
  schema: tweetSchema,
});

export const collections = { books, posts, journal, journalMock, tweets, tweetsMock };
