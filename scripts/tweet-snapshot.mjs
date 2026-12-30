// Saves a tweet as a local snapshot the site can render without loading anything from X:
//   npm run tweet:snapshot -- https://x.com/<handle>/status/<id> [--no-third-party] [--mock]
// Writes src/data/tweets/<id>.json and downloads the avatar and media to public/images/tweets/<id>/.
// Sources, in order: X's syndication endpoint (as used by react-tweet), the public FxTwitter API
// (skipped with --no-third-party), then X's oEmbed endpoint, which only has text, author and date.
// --mock writes to the git-ignored src/data/tweets/.mock/ and public/images/tweets/.mock/ for dev previews.
import { mkdir, rm, writeFile } from "node:fs/promises";

const args = process.argv.slice(2);
const flags = new Set(["--no-third-party", "--mock"]);
const noThirdParty = args.includes("--no-third-party");
const mock = args.includes("--mock");
const input = args.find((arg) => !arg.startsWith("--"));
const parsed = input && parseTweetUrl(input);
if (!parsed || args.filter((arg) => !arg.startsWith("--")).length !== 1 || args.some((arg) => arg.startsWith("--") && !flags.has(arg))) {
    console.error("Usage: npm run tweet:snapshot -- https://x.com/<handle>/status/<id> [--no-third-party] [--mock]");
    process.exit(1);
}

const { id, handle: urlHandle } = parsed;
const mockDir = mock ? ".mock/" : "";
const dataDir = new URL(`../src/data/tweets/${mockDir}`, import.meta.url);
const imagePath = `/images/tweets/${mockDir}${id}/`;
const imageDir = new URL(`../public${imagePath}`, import.meta.url);
const userAgent = "darkpeak.dev tweet snapshot (+https://darkpeak.dev)";

function parseTweetUrl(value) {
    let url;
    try { url = new URL(value); } catch { return null; }
    if (url.protocol !== "https:" || !/^(www\.|mobile\.)?(x|twitter)\.com$/i.test(url.hostname)) return null;
    const match = url.pathname.match(/^\/([A-Za-z0-9_]{1,15}|i\/web|i)\/status(?:es)?\/(\d{1,20})(?:\/.*)?$/);
    return match ? { id: match[2], handle: /^i(\/web)?$/.test(match[1]) ? undefined : match[1] } : null;
}

function decodeEntities(text) {
    return text
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
        .replace(/&(lt|gt|quot|apos|amp);/g, (_, name) => ({ lt: "<", gt: ">", quot: "\"", apos: "'", amp: "&" })[name]);
}

const tidy = (text) => text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

// Snowflake IDs encode the creation time, which oEmbed only gives to the day.
const snowflakeDate = (tweetId) => new Date(Number((BigInt(tweetId) >> 22n) + 1288834974657n)).toISOString();

async function getJson(url, headers = {}) {
    const response = await fetch(url, { headers: { "user-agent": userAgent, ...headers } });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText} from ${new URL(url).hostname}`);
    return response.json();
}

async function fromSyndication() {
    const token = ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");
    const url = new URL("https://cdn.syndication.twimg.com/tweet-result");
    url.search = new URLSearchParams({ id, lang: "en", token }).toString();
    const data = await getJson(url);
    if (data?.__typename !== "Tweet" || !data.user) throw new Error(`syndication returned ${data?.__typename ?? "no tweet"}`);
    let text = data.text ?? "";
    for (const link of data.entities?.urls ?? []) text = text.replaceAll(link.url, link.expanded_url);
    for (const media of data.entities?.media ?? []) text = text.replaceAll(media.url, "");
    return {
        authorName: data.user.name,
        authorHandle: data.user.screen_name,
        avatarUrl: data.user.profile_image_url_https?.replace("_normal.", "_200x200."),
        text: decodeEntities(text),
        createdAt: new Date(data.created_at).toISOString(),
        media: (data.mediaDetails ?? []).map((media) => ({
            type: media.type,
            url: media.media_url_https,
            width: media.original_info?.width,
            height: media.original_info?.height,
            alt: media.ext_alt_text ?? undefined,
        })),
    };
}

async function fromFxTwitter() {
    const { tweet } = await getJson(`https://api.fxtwitter.com/${urlHandle ?? "i"}/status/${id}`);
    if (!tweet?.author) throw new Error("FxTwitter returned no tweet");
    const raw = tweet.raw_text ?? { text: tweet.text ?? "", facets: [] };
    // Facet indices count code points; rewrite from the end so earlier indices stay valid.
    const chars = Array.from(raw.text);
    for (const facet of [...(raw.facets ?? [])].sort((a, b) => b.indices[0] - a.indices[0])) {
        const replacement = facet.type === "media" ? "" : facet.type === "url" ? facet.replacement : null;
        if (replacement !== null) chars.splice(facet.indices[0], facet.indices[1] - facet.indices[0], replacement);
    }
    return {
        authorName: tweet.author.name,
        authorHandle: tweet.author.screen_name,
        avatarUrl: tweet.author.avatar_url,
        text: decodeEntities(chars.join("")),
        createdAt: new Date(tweet.created_timestamp * 1000).toISOString(),
        media: (tweet.media?.all ?? []).map((media) => ({
            type: media.type === "gif" ? "animated_gif" : media.type,
            url: media.type === "photo" ? media.url : media.thumbnail_url,
            width: media.width,
            height: media.height,
            alt: media.altText ?? undefined,
        })),
    };
}

async function fromOEmbed() {
    const url = `https://publish.twitter.com/oembed?omit_script=1&dnt=true&url=${encodeURIComponent(`https://x.com/${urlHandle ?? "i"}/status/${id}`)}`;
    const data = await getJson(url);
    const html = data.html?.match(/<p[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? "";
    const paragraph = html
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<a [^>]*>pic\.(?:twitter|x)\.com\/[^<]*<\/a>/gi, "")
        .replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/gi, (_, href, label) => /^[@#]/.test(label) ? label : decodeEntities(href));
    // Strip remaining tags until none are left, so nested input like "<<b>script>" can't leave a tag behind.
    let text = paragraph;
    for (let previous; previous !== text;) {
        previous = text;
        text = text.replace(/<[^>]*>/g, "");
    }
    return {
        authorName: data.author_name,
        authorHandle: data.author_url?.match(/\/([A-Za-z0-9_]{1,15})\/?$/)?.[1] ?? urlHandle,
        avatarUrl: undefined,
        text: decodeEntities(text),
        createdAt: snowflakeDate(id),
        media: [],
    };
}

async function download(url, name) {
    const response = await fetch(url, { headers: { "user-agent": userAgent } });
    if (!response.ok) throw new Error(`${response.status} downloading ${url}`);
    const type = response.headers.get("content-type") ?? "";
    const extension = type.includes("png") ? "png" : type.includes("webp") ? "webp" : type.includes("gif") ? "gif" : "jpg";
    const file = `${name}.${extension}`;
    await writeFile(new URL(file, imageDir), Buffer.from(await response.arrayBuffer()));
    return `${imagePath}${file}`;
}

const sources = [["X syndication", fromSyndication], ...(noThirdParty ? [] : [["FxTwitter", fromFxTwitter]]), ["X oEmbed", fromOEmbed]];
let tweet;
for (const [name, fetcher] of sources) {
    try {
        tweet = await fetcher();
        console.log(`Fetched ${id} from ${name}.`);
        break;
    } catch (error) {
        console.warn(`${name} failed: ${error.message}`);
    }
}
if (!tweet?.authorHandle) {
    console.error(`Couldn't fetch ${input}. Check the URL, or that the post is public.`);
    process.exit(1);
}
if (!tweet.media.length && tweet.avatarUrl === undefined) console.warn("Only oEmbed data was available: no avatar or media were saved.");

await rm(imageDir, { recursive: true, force: true });
await mkdir(imageDir, { recursive: true });
await mkdir(dataDir, { recursive: true });

const media = [];
for (const [index, item] of tweet.media.slice(0, 4).entries()) {
    if (!["photo", "video", "animated_gif"].includes(item.type) || !item.url || !item.width || !item.height) continue;
    const imageUrl = /^https:\/\/pbs\.twimg\.com\/media\//.test(item.url) && !item.url.includes("?") ? `${item.url}?name=large` : item.url;
    media.push({ type: item.type, src: await download(imageUrl, String(index + 1)), width: item.width, height: item.height, ...(item.alt ? { alt: item.alt } : {}) });
}
const authorAvatar = tweet.avatarUrl ? await download(tweet.avatarUrl, "avatar").catch((error) => console.warn(`Avatar skipped: ${error.message}`)) : undefined;

const snapshot = {
    id,
    url: `https://x.com/${tweet.authorHandle}/status/${id}`,
    authorName: tweet.authorName,
    authorHandle: tweet.authorHandle,
    ...(authorAvatar ? { authorAvatar } : {}),
    text: tidy(tweet.text),
    createdAt: tweet.createdAt,
    media,
    fetchedAt: new Date().toISOString(),
};
await writeFile(new URL(`${id}.json`, dataDir), `${JSON.stringify(snapshot, null, 2)}\n`);
console.log(`Saved src/data/tweets/${mockDir}${id}.json with ${media.length} media file(s)${authorAvatar ? " and an avatar" : ""}.`);
console.log(`Embed it in a post with: [Tweet](<tweet:${snapshot.url}>)`);
