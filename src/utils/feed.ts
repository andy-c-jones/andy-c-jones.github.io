import { getCollection, type CollectionEntry } from "astro:content";
import { getEntrySlug } from "./content";
import { formatJournalDate } from "./journal";
import { getJournalEntries, type JournalEntry } from "./journalEntries";

export const FEED_LIMIT = 20;

const postDateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });

export type FeedItem =
    | { id: string; type: "Post"; title: string; date: string; dateLabel: string; href: string; post: CollectionEntry<"posts"> }
    | { id: string; type: "Journal"; title?: string; date: string; dateLabel: string; href: string; entry: JournalEntry };

/** The homepage stream: blog posts and journal days, newest first. Shared by the homepage and the RSS feed. */
export async function getFeedItems(limit = FEED_LIMIT): Promise<FeedItem[]> {
    const [posts, journalEntries] = await Promise.all([getCollection("posts"), getJournalEntries()]);
    const items: FeedItem[] = [
        ...posts.map((post) => {
            const slug = getEntrySlug(post);
            return {
                id: `post-${slug}`,
                type: "Post" as const,
                title: post.data.title,
                date: post.data.date,
                dateLabel: postDateFormat.format(new Date(post.data.date)),
                href: `/posts/${slug}/`,
                post,
            };
        }),
        ...journalEntries.map((entry) => ({
            id: `journal-${entry.id}`,
            type: "Journal" as const,
            title: entry.data.title,
            date: entry.id,
            dateLabel: formatJournalDate(entry.id),
            href: `/journal/${entry.id}/`,
            entry,
        })),
    ];
    return items
        .sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || a.id.localeCompare(b.id))
        .slice(0, limit);
}
