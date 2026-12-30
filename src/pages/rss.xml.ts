import rss from "@astrojs/rss";
import type { APIContext } from "astro";
import { micromark } from "micromark";
import { hastToHtml, htmlToHast, type HastNode } from "satteri";
import { getEntrySlug } from "../utils/content";
import { getFeedItems, type FeedItem } from "../utils/feed";
import { getJournalSourceCredit, getJournalThumbnail, journalSourceLabels } from "../utils/journal";
import { renderPostReferences } from "../utils/postReferences";
import { formatTweetDate, getTweetSnapshot, getTweetTextParts, type TweetSnapshot } from "../utils/tweets";

const escape = (text: string) =>
    text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Feed readers drop scripts, iframes and interactive widgets and can't resolve relative URLs,
// so keep only static markup and make every link and image absolute.
const droppedElements = new Set(["script", "style", "iframe", "button", "form", "input", "template", "noscript"]);

function readerSafe(html: string, site: URL) {
    const root = htmlToHast(html, { fragment: true });
    const clean = (node: HastNode) => {
        if (!("children" in node)) return;
        node.children = node.children.filter((child) => child.type !== "element" || !droppedElements.has(child.tagName));
        for (const child of node.children) {
            if (child.type === "element" && child.properties) {
                for (const key of ["href", "src", "poster"]) {
                    const value = child.properties[key];
                    if (typeof value === "string") child.properties[key] = new URL(value, site).href;
                }
                delete child.properties.srcSet;
                for (const key of Object.keys(child.properties)) if (/^on/i.test(key)) delete child.properties[key];
            }
            clean(child);
        }
    };
    clean(root);
    return root.type === "root" ? hastToHtml(root.children) : "";
}

async function postContent(item: Extract<FeedItem, { type: "Post" }>) {
    const { post } = item;
    const { image } = post.data;
    const parts = await renderPostReferences(post.rendered?.html ?? "", getEntrySlug(post));
    const body = parts.map((part) => {
        if ("html" in part) return part.html;
        if ("tweet" in part) return tweetHtml(part.tweet);
        if ("app" in part) {
            return `<p><a href="${escape(part.app.href)}">Open ${escape(part.app.title)}</a> (interactive project on darkpeak.dev)</p>`;
        }
        const { href, title, label, thumbnail, credit, meta, preview } = part.card;
        const details = [credit, meta, preview].filter(Boolean).map((text) => escape(text!)).join("<br>");
        return `<p>${thumbnail ? `<a href="${escape(href)}"><img src="${escape(thumbnail)}" alt="" width="96" height="72"></a><br>` : ""}`
            + `<a href="${escape(href)}"><strong>${escape(label)}${title ? `: ${escape(title)}` : ""}</strong></a>`
            + `${details ? `<br>${details}` : ""}</p>`;
    });
    return `<p><img src="${escape(image.url)}" alt="${escape(image.alt)}"></p>${body.join("")}`;
}

// Static tweet for readers: quoted text with links, photos or video posters linked to the post, and a link to X.
function tweetHtml(tweet: TweetSnapshot) {
    const text = getTweetTextParts(tweet.text)
        .map((part) => "href" in part ? `<a href="${escape(part.href)}">${escape(part.text)}</a>` : escape(part.text).replace(/\n/g, "<br>"))
        .join("");
    const media = tweet.media.slice(0, 4).map((item) => {
        const alt = item.alt || (item.type === "photo" ? "" : "Video poster");
        const image = `<a href="${escape(tweet.url)}"><img src="${escape(item.src)}" alt="${escape(alt)}"${item.width > 0 && item.height > 0 ? ` width="${item.width}" height="${item.height}"` : ""}></a>`;
        return item.type === "photo" ? `<p>${image}</p>` : `<p>${image}<br><a href="${escape(tweet.url)}">&#9654; Watch the ${item.type === "animated_gif" ? "GIF" : "video"} on X</a></p>`;
    }).join("");
    return `<blockquote>${text ? `<p>${text}</p>` : ""}${media}`
        + `<p>&mdash; ${escape(tweet.authorName)} (@${escape(tweet.authorHandle)}), `
        + `<a href="${escape(tweet.url)}">${escape(formatTweetDate(tweet.createdAt))} &middot; View on X</a></p></blockquote>`;
}

function noteParagraphs(note: string) {
    return note.split(/\n\s*\n/).map((paragraph) => `<p>${escape(paragraph.trim()).replace(/\n/g, "<br>")}</p>`).join("");
}

async function journalContent(item: Extract<FeedItem, { type: "Journal" }>) {
    const { entry } = item;
    const reflection = micromark(entry.body ?? "", { allowDangerousHtml: false, allowDangerousProtocol: false });
    const tweets = await Promise.all(entry.data.sources.map((source) => source.type === "tweet" ? getTweetSnapshot(source.url) : undefined));
    const sources = entry.data.sources.map((source, index) => {
        const thumbnail = getJournalThumbnail(source);
        const url = escape(source.url);
        return `<li>`
            + (thumbnail ? `<p><a href="${url}"><img src="${escape(thumbnail)}" alt="" width="160"></a></p>` : "")
            + `<p><strong>${escape(journalSourceLabels[source.type])}:</strong> <a href="${url}">${escape(source.title)}</a>`
            + ` &middot; ${escape(getJournalSourceCredit(source))}</p>`
            + (source.note ? `<blockquote><p><em>What it sparked:</em></p>${noteParagraphs(source.note)}</blockquote>` : "")
            + (tweets[index] ? tweetHtml(tweets[index]) : "")
            + `</li>`;
    });
    return reflection
        + (sources.length ? `<h3>Reading, watching and listening</h3><ul>${sources.join("")}</ul>` : "");
}

export async function GET(context: APIContext) {
    const site = context.site ?? new URL("https://darkpeak.dev");
    const items = await getFeedItems();
    const feedUrl = new URL("/rss.xml", site).href;

    return rss({
        title: "Dark Peak Development",
        description: "Blog posts and journal entries from Andrew 'AJ' Jones on software engineering, newest first.",
        site,
        xmlns: { atom: "http://www.w3.org/2005/Atom" },
        customData: `<language>en-gb</language><atom:link href="${feedUrl}" rel="self" type="application/rss+xml"/>`,
        items: await Promise.all(items.map(async (item) => {
            const link = new URL(item.href, site).href;
            const content = item.type === "Post" ? await postContent(item) : await journalContent(item);
            return {
                title: item.title ?? item.dateLabel,
                link,
                pubDate: new Date(`${item.date}T00:00:00Z`),
                description: item.type === "Post" ? item.post.data.description : undefined,
                categories: [item.type],
                content: readerSafe(content, site),
            };
        })),
    });
}
