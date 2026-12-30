import { hastToHtml, htmlToHast, type HastNode } from "satteri";
import { funPages } from "../data/fun-pages";
import { formatJournalDate, getJournalSourceCredit, getJournalThumbnail, journalSourceLabels, parseHttpsUrl } from "./journal";
import { getJournalEntries, journalSourceAnchor } from "./journalEntries";
import { markdownPreview } from "./markdownPreview";
import { getTweetId, getTweetSnapshot, type TweetSnapshot } from "./tweets";

type Card = {
    href: string;
    title?: string;
    label: string;
    credit?: string;
    thumbnail: string | null;
    preview?: string;
    date?: string;
    meta?: string;
};

type Part = { html: string } | { card: Card } | { app: { href: string; title: string } } | { tweet: TweetSnapshot };

function widgetLink(node: HastNode) {
    return node.type === "element" && node.tagName === "a"
        && typeof node.properties?.href === "string" && /^(journal|fun|tweet):/.test(node.properties.href)
        ? node.properties.href
        : undefined;
}

function containsWidgetLink(node: HastNode): boolean {
    return !!widgetLink(node) || ("children" in node && node.children.some(containsWidgetLink));
}

const warnedTweets = new Set<string>();
function warnMissingTweet(post: string, url: string, id: string) {
    const key = `${post}:${id}`;
    if (warnedTweets.has(key)) return;
    warnedTweets.add(key);
    console.warn(`[tweets] Post "${post}" quotes ${url}, but src/data/tweets/${id}.json doesn't exist, so it renders as a link card. Run: npm run tweet:snapshot -- ${url}`);
}

type RenderOptions = { idPrefix?: string; demoteHeadings?: boolean };

function scopeNode(node: HastNode, { idPrefix = "", demoteHeadings }: RenderOptions) {
    if (node.type === "element") {
        const props = node.properties ?? {};
        if (typeof props.id === "string") props.id = idPrefix + props.id;
        if (typeof props.href === "string" && props.href.startsWith("#") && props.href.length > 1) props.href = `#${idPrefix}${props.href.slice(1)}`;
        for (const key of ["ariaDescribedBy", "ariaLabelledBy"]) {
            const value = props[key];
            if (Array.isArray(value)) props[key] = value.map((id) => idPrefix + id);
        }
        const level = /^h([1-5])$/.exec(node.tagName)?.[1];
        if (demoteHeadings && level) node.tagName = `h${Number(level) + 1}`;
    }
    if ("children" in node) node.children.forEach((child) => scopeNode(child, { idPrefix, demoteHeadings }));
}

export async function renderPostReferences(html: string, post: string, options: RenderOptions = {}): Promise<Part[]> {
    const scoped = !!(options.idPrefix || options.demoteHeadings);
    if (!scoped && !/journal:|fun:|tweet:/.test(html)) return [{ html }];
    const root = htmlToHast(html, { fragment: true });
    if (scoped) scopeNode(root, options);
    if (root.type !== "root" || !containsWidgetLink(root)) return [{ html: scoped && root.type === "root" ? hastToHtml(root.children) : html }];

    const entries = html.includes("journal:") ? new Map((await getJournalEntries()).map((entry) => [entry.id, entry])) : undefined;
    const parts: Part[] = [];
    let markup: typeof root.children = [];
    const fail = (details: string): never => {
        throw new Error(`Journal reference in post "${post}": ${details}`);
    };

    for (const node of root.children) {
        const href = node.type === "element" && node.tagName === "p" && node.children.length === 1
            ? widgetLink(node.children[0])
            : undefined;
        if (!href) {
            if (containsWidgetLink(node)) {
                throw new Error(`Widget reference in post "${post}": Put each journal, Fun or tweet link in its own Markdown paragraph.`);
            }
            markup.push(node);
            continue;
        }

        if (href.startsWith("tweet:")) {
            const url = href.slice("tweet:".length);
            const id = getTweetId(url);
            if (!id) throw new Error(`Tweet reference in post "${post}": "${href}" must use tweet:https://x.com/<handle>/status/<id>.`);
            const tweet = await getTweetSnapshot(url);
            parts.push({ html: hastToHtml(markup) });
            markup = [];
            if (tweet) {
                parts.push({ tweet });
            } else {
                warnMissingTweet(post, url, id);
                const handle = parseHttpsUrl(url)?.pathname.split("/")[1];
                parts.push({ card: { href: url, title: "View this post on X", label: "Post on X", credit: handle && !/^i$/.test(handle) ? `@${handle}` : undefined, thumbnail: null } });
            }
            continue;
        }

        if (href.startsWith("fun:")) {
            const parsed = /^fun:([a-z0-9-]+)(#embed)?$/.exec(href);
            if (!parsed) throw new Error(`Fun reference in post "${post}": "${href}" must use fun:page-slug or fun:page-slug#embed.`);
            const [, slug, embed] = parsed;
            const page = funPages.get(slug);
            if (!page) throw new Error(`Fun reference in post "${post}": No Fun page exists for "${slug}".`);

            parts.push({ html: hastToHtml(markup) });
            markup = [];
            const url = `/fun/${slug}/`;
            parts.push(embed
                ? { app: { href: url, title: page.title } }
                : { card: { href: url, title: page.title, label: "Fun project", thumbnail: page.thumbnail, preview: page.summary } });
            continue;
        }

        const parsed = /^journal:(\d{4}-\d{2}-\d{2})(?:#(.+))?$/.exec(href);
        if (!parsed) return fail(`"${href}" must use journal:YYYY-MM-DD or journal:YYYY-MM-DD#https://source.example.`);
        const [, id, url] = parsed;
        const entry = entries?.get(id);
        if (!entry) return fail(`No journal entry exists for ${id}.`);
        if (url && !parseHttpsUrl(url)) return fail(`The item reference for ${id} must use its absolute HTTPS source URL: ${url}`);
        const source = url ? entry.data.sources.find((item) => item.url === url) : undefined;
        if (url && !source) fail(`No source with URL "${url}" exists in journal entry ${id}.`);

        parts.push({ html: hastToHtml(markup) });
        markup = [];
        parts.push(source ? {
            card: {
                href: `/journal/${id}/#${journalSourceAnchor(source.url)}`,
                title: source.title,
                label: journalSourceLabels[source.type],
                credit: getJournalSourceCredit(source),
                thumbnail: getJournalThumbnail(source),
                date: id,
            },
        } : {
            card: {
                href: `/journal/${id}/`,
                title: entry.data.title,
                label: "Journal entry",
                thumbnail: entry.data.sources.map(getJournalThumbnail).find(Boolean) ?? null,
                preview: markdownPreview(entry.body ?? ""),
                date: id,
                meta: formatJournalDate(id),
            },
        });
    }
    parts.push({ html: hastToHtml(markup) });
    return parts;
}
