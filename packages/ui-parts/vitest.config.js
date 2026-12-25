import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// round-recap.js が読む safe-storage.js などは、ゲームではほかの部品の写しが隣にある。テストでは本体を読む
const source = (path) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
    resolve: {
        alias: [
            { find: /^\.\/safe-storage\.js$/, replacement: source('../storage/src/safe-storage.js') },
            { find: /^\.\/random\.js$/, replacement: source('../random/src/random.js') },
            { find: /^\.\/motion\/motion\.js$/, replacement: source('../motion/src/motion.js') },
            { find: /^\.\/cpu-levels\.js$/, replacement: source('../cpu-level/src/cpu-levels.js') },
            { find: /^\.\/clock\.js$/, replacement: source('../clock/src/clock.js') },
            // ゲームごとのファイルは、テスト用の代わりを読む
            { find: /^\.\/(netplay\/netplay-lobby|netplay\/user-stats|online-config|music)\.js$/, replacement: source('test/fixtures/game-modules.js') },
            { find: /^\.\/turning-judge\.js$/, replacement: source('test/fixtures/turning-judge.js') }
        ]
    }
});
