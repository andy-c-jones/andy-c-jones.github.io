import { defineConfig } from 'astro/config';
import { bloodLanguage } from './src/utils/bloodGrammar.mjs';

// https://astro.build/config
export default defineConfig({
    site: 'https://darkpeak.dev',
    markdown: {
        shikiConfig: {
            langs: [bloodLanguage],
        },
    },
});
