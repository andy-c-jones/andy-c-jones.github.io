import { defineConfig } from 'astro/config';
import { rm } from 'node:fs/promises';

// Dev-only tweet snapshot media (git-ignored, see scripts/tweet-mock.mjs) must never ship in a build.
const dropMockTweetMedia = {
    name: 'drop-mock-tweet-media',
    hooks: {
        'astro:build:done': async ({ dir }) => {
            await rm(new URL('images/tweets/.mock/', dir), { recursive: true, force: true });
        },
    },
};

// https://astro.build/config
export default defineConfig({
    site: 'https://darkpeak.dev',
    integrations: [dropMockTweetMedia],
});
