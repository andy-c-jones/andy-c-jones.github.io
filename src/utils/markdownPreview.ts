import { markdownToHast, type HastNode } from "satteri";

function textContent(node: HastNode): string {
    if (node.type === "element" && node.tagName === "br") return " ";
    return node.type === "text" ? node.value : "children" in node ? node.children.map(textContent).join("") : "";
}

export function markdownPreview(body: string) {
    const text = textContent(markdownToHast(body)).replace(/\s+/g, " ").trim();
    return text.length > 145 ? `${text.slice(0, 144).replace(/\s+\S*$/, "") || text.slice(0, 144)}…` : text;
}
