import { hastToHtml, htmlToHast, markdownToHast, type HastNode } from "satteri";
import { formatJournalDate, getJournalSourceCredit, getJournalThumbnail, journalSourceLabels, parseHttpsUrl } from "./journal";
import { getJournalEntries, journalSourceAnchor } from "./journalEntries";

type Card = {
    href: string;
    title: string;
    label: string;
    credit?: string;
    thumbnail: string | null;
    preview?: string;
    date: string;
};

type Part = { html: string } | { card: Card };

function isJournalLink(node: HastNode) {
    return node.type === "element" && node.tagName === "a"
        && typeof node.properties?.href === "string" && node.properties.href.startsWith("journal:")
        ? node.properties.href
        : undefined;
}

function containsJournalLink(node: HastNode): boolean {
    return !!isJournalLink(node) || ("children" in node && node.children.some(containsJournalLink));
}

function textContent(node: HastNode): string {
    if (node.type === "element" && node.tagName === "br") return " ";
    return node.type === "text" ? node.value : "children" in node ? node.children.map(textContent).join("") : "";
}

function previewReflection(body: string) {
    const text = textContent(markdownToHast(body)).replace(/\s+/g, " ").trim();
    return text.length > 145 ? `${text.slice(0, 144).replace(/\s+\S*$/, "") || text.slice(0, 144)}…` : text;
}

export async function renderJournalReferences(html: string, post: string): Promise<Part[]> {
    if (!html.includes("journal:")) return [{ html }];
    const root = htmlToHast(html, { fragment: true });
    if (root.type !== "root" || !containsJournalLink(root)) return [{ html }];

    const entries = new Map((await getJournalEntries()).map((entry) => [entry.id, entry]));
    const parts: Part[] = [];
    let markup: typeof root.children = [];
    const fail = (details: string): never => {
        throw new Error(`Journal reference in post "${post}": ${details}`);
    };

    for (const node of root.children) {
        const href = node.type === "element" && node.tagName === "p" && node.children.length === 1
            ? isJournalLink(node.children[0])
            : undefined;
        if (!href) {
            if (containsJournalLink(node)) fail("Put each journal link in its own Markdown paragraph.");
            markup.push(node);
            continue;
        }

        const parsed = /^journal:(\d{4}-\d{2}-\d{2})(?:#(.+))?$/.exec(href);
        if (!parsed) return fail(`"${href}" must use journal:YYYY-MM-DD or journal:YYYY-MM-DD#https://source.example.`);
        const [, id, url] = parsed;
        const entry = entries.get(id);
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
                title: formatJournalDate(id),
                label: "Journal entry",
                thumbnail: entry.data.sources.map(getJournalThumbnail).find(Boolean) ?? null,
                preview: previewReflection(entry.body ?? ""),
                date: id,
            },
        });
    }
    parts.push({ html: hastToHtml(markup) });
    return parts;
}
