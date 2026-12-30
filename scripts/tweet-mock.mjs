// Dev-only preview of tweet cards: writes a mock journal day with a photo tweet, a video tweet and a tweet
// that has no snapshot, and saves the two snapshots into the git-ignored .mock folders.
//   node scripts/tweet-mock.mjs [--clear]
// Production builds ignore all of it.
import { execFileSync } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const date = "2099-12-31"; // Far future, so it sorts to the top of the homepage feed.
const entry = new URL(`../src/content/journal/.mock/${date}.md`, import.meta.url);
const mockDirs = ["../src/data/tweets/.mock/", "../public/images/tweets/.mock/"].map((path) => new URL(path, import.meta.url));
const tweets = {
    photo: "https://x.com/BarackObama/status/266031293945503744",
    video: "https://x.com/elonmusk/status/1585341984679469056",
    missing: "https://x.com/thdxr/status/1",
};

if (process.argv[2] === "--clear") {
    await rm(entry, { force: true });
    for (const dir of mockDirs) await rm(dir, { recursive: true, force: true });
    console.log("Removed the mock tweet journal day and mock snapshots.");
    process.exit(0);
}
if (process.argv.length > 2) {
    console.error("Usage: node scripts/tweet-mock.mjs [--clear]");
    process.exit(1);
}

const script = fileURLToPath(new URL("tweet-snapshot.mjs", import.meta.url));
for (const url of [tweets.photo, tweets.video]) execFileSync(process.execPath, [script, url, "--mock"], { stdio: "inherit" });

await mkdir(new URL(".", entry), { recursive: true });
await writeFile(entry, `---
date: "${date}"
title: "Tweet card preview"
sources:
  - type: "tweet"
    title: "Four more years."
    url: "${tweets.photo}"
    creator: "Barack Obama"
    note: "A photo tweet rendered from its saved snapshot."
  - type: "tweet"
    title: "Entering Twitter HQ – let that sink in!"
    url: "${tweets.video}"
    creator: "Elon Musk"
    note: "A video tweet: the poster shows until you choose Load from X."
  - type: "tweet"
    title: "A tweet without a saved snapshot"
    url: "${tweets.missing}"
---
Mock journal day for previewing tweet cards. Remove it with \`node scripts/tweet-mock.mjs --clear\`.
`);
console.log(`Wrote src/content/journal/.mock/${date}.md`);
