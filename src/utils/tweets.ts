import { getCollection, type CollectionEntry } from "astro:content";
import { parseHttpsUrl } from "./journal";

export type TweetSnapshot = CollectionEntry<"tweets">["data"];

const tweetHosts = new Set(["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"]);

/** Returns the status ID from an x.com or twitter.com tweet URL, or null for anything else. */
export function getTweetId(value: string) {
    const url = parseHttpsUrl(value);
    if (!url || url.port || !tweetHosts.has(url.hostname.toLowerCase())) return null;
    return url.pathname.match(/^\/(?:[A-Za-z0-9_]{1,15}|i\/web|i)\/status(?:es)?\/(\d{1,20})(?:\/.*)?$/)?.[1] ?? null;
}

/** Looks up the saved snapshot for a tweet URL; dev builds also see the ignored mock snapshots. */
export async function getTweetSnapshot(value: string): Promise<TweetSnapshot | undefined> {
    const id = getTweetId(value);
    if (!id) return undefined;
    // getCollection, unlike getEntry, doesn't log a warning for each tweet that has no snapshot yet.
    const find = async (collection: "tweets" | "tweetsMock") => (await getCollection(collection, (entry) => entry.id === id))[0]?.data;
    return await find("tweets") ?? (import.meta.env.DEV ? await find("tweetsMock") : undefined);
}

export type TweetTextPart =
    | { text: string }
    | { text: string; href: string };

const tokenPattern = /(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'])|(^|[^\w@])@([A-Za-z0-9_]{1,15})\b|(^|[^\w&#])#([\p{L}\p{N}_]+)/gu;

function displayUrl(href: string) {
    const display = href.replace(/^https?:\/\/(www\.)?/, "");
    return display.length > 32 ? `${display.slice(0, 31)}\u2026` : display;
}

/** Splits tweet text into plain runs and links for URLs, @mentions and #hashtags. */
export function getTweetTextParts(text: string): TweetTextPart[] {
    const parts: TweetTextPart[] = [];
    let last = 0;
    for (const match of text.matchAll(tokenPattern)) {
        const [whole, url, mentionLead, handle, tagLead, tag] = match;
        const lead = mentionLead ?? tagLead ?? "";
        const start = match.index + lead.length;
        if (start > last) parts.push({ text: text.slice(last, start) });
        if (url) {
            parts.push({ text: displayUrl(url), href: url });
        } else if (handle) {
            parts.push({ text: `@${handle}`, href: `https://x.com/${handle}` });
        } else {
            parts.push({ text: `#${tag}`, href: `https://x.com/hashtag/${encodeURIComponent(tag)}` });
        }
        last = match.index + whole.length;
    }
    if (last < text.length) parts.push({ text: text.slice(last) });
    return parts;
}

const tweetDateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });

export function formatTweetDate(createdAt: string) {
    return tweetDateFormat.format(new Date(createdAt));
}

/** A short single-line snippet of the tweet text, for titles and previews. */
export function getTweetSnippet(text: string, length = 80) {
    const line = text.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
    return line.length > length ? `${line.slice(0, length - 1).trimEnd()}\u2026` : line;
}
