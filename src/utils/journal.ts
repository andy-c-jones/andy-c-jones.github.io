const journalDateFormat = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "long",
    timeZone: "UTC",
});

export function formatJournalDate(date: string) {
    return journalDateFormat.format(new Date(`${date}T00:00:00Z`));
}

export function parseHttpsUrl(value: string) {
    if (!/^https:\/\/[^/\\\s]/i.test(value) || /[\\\s]/.test(value)) return null;

    const url = URL.parse(value);
    return url?.protocol === "https:" && !url.username && !url.password ? url : null;
}

export function getYouTubeVideoId(value: string) {
    const url = parseHttpsUrl(value);
    if (!url || url.port) return null;

    let id: string | null | undefined;
    if (url.hostname === "youtu.be") {
        id = url.pathname.match(/^\/([^/]+)\/?$/)?.[1];
    } else if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname)) {
        id = url.pathname === "/watch"
            ? url.searchParams.get("v")
            : url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)\/?$/)?.[1];
    }

    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

export const journalSourceLabels = {
    youtube: "YouTube",
    podcast: "Podcast",
    music: "Music",
    book: "Book",
    article: "Article",
    tweet: "Post on X",
};

export function getJournalSourceCredit({ creator, url }: { creator?: string; url: string }) {
    return creator || new URL(url).hostname;
}

export function getJournalThumbnail(source: {
    type: keyof typeof journalSourceLabels;
    url: string;
    thumbnailUrl?: string;
}) {
    const videoId = source.type === "youtube" ? getYouTubeVideoId(source.url) : null;
    return source.thumbnailUrl ?? (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : null);
}

export function getSpotifyEpisodeId(value: string) {
    const url = parseHttpsUrl(value);
    if (url?.hostname !== "open.spotify.com" || url.port) return null;

    return url.pathname.match(/^\/(?:intl-[a-zA-Z-]+\/)?episode\/([A-Za-z0-9]{22})\/?$/)?.[1] ?? null;
}

export function getSpotifyMusic(value: string) {
    const url = parseHttpsUrl(value);
    if (url?.hostname !== "open.spotify.com" || url.port) return null;

    const match = url.pathname.match(/^\/(?:intl-[a-zA-Z-]+\/)?(track|album|playlist)\/([A-Za-z0-9]{22})\/?$/);
    return match ? { kind: match[1] as "track" | "album" | "playlist", id: match[2] } : null;
}
