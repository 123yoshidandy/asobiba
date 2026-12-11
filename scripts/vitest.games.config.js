import { defineConfig } from 'vitest/config';

// リポジトリ直下から、複数のゲームのテストを1回の vitest で流すための設定（CI の deploy-server.yml が使う）
// 各ゲームの vitest.config.js（vitest.base.js）を、そのままプロジェクトとして読む。流すゲームは --project で絞る
export default defineConfig({
    test: {
        projects: ['games/*/vitest.config.js']
    }
});
