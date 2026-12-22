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
  loader: glob({ base: "./src/content/posts", pattern: "**/*.{md,mdx}" }),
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

const journal = defineCollection({
  loader: glob({
    base: "./src/content/journal",
    pattern: "**/*.md",
    deferRender: true,
    generateId: ({ entry, data }) => {
      if (typeof data.date !== "string" || entry !== `${data.date}.md`) {
        throw new Error(`Journal entry ${entry} must be named YYYY-MM-DD.md and match its quoted date.`);
      }
      return data.date;
    },
  }),
  schema: z.strictObject({
    date: journalDate,
    sources: z.array(z.strictObject({
      type: z.enum(["youtube", "podcast", "book", "article"]),
      title: z.string().trim().min(1),
      url: httpsUrl,
      thumbnailUrl: httpsUrl.optional(),
      note: z.string().trim().optional(),
    })),
  }),
});

export const collections = { books, posts, journal };
