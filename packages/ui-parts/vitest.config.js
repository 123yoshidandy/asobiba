import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// round-recap.js が読む safe-storage.js は、ゲームでは packages/storage の写しが隣にある。テストでは本体を読む
export default defineConfig({
    resolve: {
        alias: [{ find: /^\.\/safe-storage\.js$/, replacement: fileURLToPath(new URL('../storage/src/safe-storage.js', import.meta.url)) }]
    }
});
