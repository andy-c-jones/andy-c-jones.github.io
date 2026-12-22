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
    type: z.enum(["youtube", "podcast", "music", "book", "article"]),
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

export const collections = { books, posts, journal, journalMock };
