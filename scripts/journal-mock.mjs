import { mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";

const directory = new URL("../src/content/journal/.mock/", import.meta.url);
const marker = "<!-- Generated journal preview entry -->";
const args = process.argv.slice(2);
const today = new Date().toISOString().slice(0, 10);
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const dayMs = 86_400_000;
const clear = args[0] === "--clear";
const endDate = args[0] ?? today;
const end = new Date(`${endDate}T00:00:00Z`);
if (args.length > 1 || (!clear && (!datePattern.test(endDate) || !Number.isFinite(+end) || end.toISOString().slice(0, 10) !== endDate))) {
    console.error("Usage: node scripts/journal-mock.mjs [YYYY-MM-DD | --clear]");
    process.exit(1);
}

await mkdir(directory, { recursive: true });
let removed = 0;
const existing = new Set();
const generated = new Map();
for (const file of await readdir(directory, { withFileTypes: true })) {
    if (!/^\d{4}-\d{2}-\d{2}\.md$/.test(file.name)) continue;
    existing.add(file.name.slice(0, -3));
    if (file.isFile()) {
        const path = new URL(file.name, directory);
        const text = await readFile(path, "utf8");
        if (text.trimEnd().endsWith(marker)) generated.set(file.name.slice(0, -3), path);
    }
}

if (clear) {
    for (const path of generated.values()) {
        await unlink(path);
        removed++;
    }
    console.log(`Removed ${removed} generated preview entries.`);
    process.exit(0);
}

const subjects = [
    ["memory", "how a place can make an old memory feel new"],
    ["recipes", "why a good recipe leaves room for improvisation"],
    ["gardens", "how much planning hides behind a garden that feels wild"],
    ["sound", "what silence does to the sound that follows it"],
    ["maps", "how a map can make a short walk feel like an expedition"],
    ["routines", "what a routine makes easier to notice"],
    ["comedy", "why the pause can be funnier than the line"],
    ["repair", "the difference between fixing a thing and understanding it"],
    ["trains", "how a slower journey changes what I notice"],
    ["games", "why a small rule can change the whole mood of a game"],
    ["sketching", "what I see differently after trying to draw it"],
    ["night skies", "how quickly patience turns into curiosity"],
];
const media = [
    ["youtube", "Watching for", "A brief odd moment on screen got me thinking about"],
    ["podcast", "A conversation about", "The host's passing question stayed with me more than the answer:"],
    ["book", "Notes on", "I want to sit longer with this idea:"],
    ["article", "A closer look at", "The smallest detail made me notice"],
];
const openings = [
    "I only meant to skim a few things today, but I kept circling back to",
    "A couple of unrelated things left me thinking about",
    "I didn't take many notes. What stayed with me was",
    "I had a quiet hour to myself and ended up thinking about",
    "The thing I didn't expect to think about today was",
];
const endings = [
    "I'd like to see if I notice it again tomorrow.",
    "I wrote it down before I talked myself out of it.",
    "It was a small thought, but it changed how the rest of the day felt.",
    "I'm not sure what to do with that yet. That's fine.",
    "That was enough to make this worth coming back to.",
];

// Fixed seed keeps the editorial rhythm repeatable for the same end date.
let seed = 92401;
function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
}
const pick = (items) => items[Math.floor(random() * items.length)];
const start = new Date(end);
start.setUTCFullYear(end.getUTCFullYear() - 3);
const dayCount = Math.round((end - start) / dayMs);
const realFiles = new Set(await readdir(new URL("../", directory)));
const candidates = [];
let activity = 0.6;
for (let offset = 0; offset <= dayCount; offset++) {
    if (offset % 7 === 0) activity = pick([0.03, 0.1, 0.25, 0.55, 1, 2, 4]);
    const date = new Date(+end - offset * dayMs);
    const id = date.toISOString().slice(0, 10);
    const weekend = [0, 6].includes(date.getUTCDay());
    const score = -Math.log(1 - random()) / (activity * (weekend ? 1.6 : 1));
    if (!realFiles.has(`${id}.md`)) candidates.push({ id, score });
}
const dates = candidates.sort((a, b) => a.score - b.score).slice(0, 400).map(({ id }) => id).sort();

if (dates.length !== 400) throw new Error("Not enough unused dates in the preview period.");
if (dates.some((date) => existing.has(date) && !generated.has(date))) {
    throw new Error("A preview date would overwrite a non-generated file in the mock directory. No files were replaced.");
}
for (const path of generated.values()) await unlink(path);

for (const date of dates) {
    const [subject, thought] = pick(subjects);
    const reflection = `${pick(openings)} ${thought}. ${pick(endings)}`;
    const sources = [...media];
    const sourceCount = pick([1, 1, 2, 2, 3, 4]);
    const lines = ["---", `date: ${JSON.stringify(date)}`, "sources:"];
    for (let index = 0; index < sourceCount; index++) {
        const [type, title, note] = sources.splice(Math.floor(random() * sources.length), 1)[0];
        const [topic, insight] = index === 0 ? [subject, thought] : pick(subjects);
        lines.push(
            `  - type: ${type}`,
            `    title: ${JSON.stringify(`${title} ${topic}`)}`,
            `    url: https://example.com/journal/${type}/${topic.replaceAll(" ", "-")}`,
            `    note: ${JSON.stringify(`${note} ${insight}.`)}`,
        );
    }
    lines.push("---", "", reflection, "", marker, "");
    await writeFile(new URL(`${date}.md`, directory), lines.join("\n"), { flag: "wx" });
}
console.log(`Generated ${dates.length} preview entries from ${dates[0]} to ${dates.at(-1)}.`);
