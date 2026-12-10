import { defineConfig } from 'vitest/config';

// 全ゲーム共通の vitest の設定。各ゲームの vitest.config.js が import して、そのまま export する
// （vitest.config.js という名前にしないのは、リポジトリ直下で vitest を流したときに、ここだけが自動で読まれないようにするため）
export default defineConfig({
    test: {
        // CPU は先読みするので、CPU 同士の試合を何十も回すテストは、遅い CI で数十秒かかる（既定の5秒では足りない）
        testTimeout: 60000
    }
});
