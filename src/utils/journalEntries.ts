import { getCollection, type CollectionEntry } from "astro:content";

export type JournalEntry = CollectionEntry<"journal"> | CollectionEntry<"journalMock">;

export async function getJournalEntries(): Promise<JournalEntry[]> {
    const realEntries = await getCollection("journal");
    const entries = new Map<string, JournalEntry>();
    if (import.meta.env.DEV) {
        for (const entry of await getCollection("journalMock")) entries.set(entry.id, entry);
    }
    for (const entry of realEntries) entries.set(entry.id, entry);
    return [...entries.values()].sort((a, b) => b.id.localeCompare(a.id));
}
