// 判定のためにファイルを探して読む道具（走査の下請け）
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// 調べないフォルダ（netplay/ は netplay-kit の写し。サーバー・テスト・道具は公開しない）
export const SKIP_DIRS = new Set(['node_modules', 'netplay', 'server', 'test', 'tests', 'scripts', 'tools']);

export const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
export const listFiles = (dir, pattern, skip = SKIP_DIRS) => (!existsSync(dir) ? [] : readdirSync(dir, { withFileTypes: true })
    .sort(byName)
    .flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return skip.has(entry.name) ? [] : listFiles(path, pattern, skip);
        return pattern.test(entry.name) ? [path] : [];
    }));

export const readText = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '');

// sw.js と、sw.js が importScripts で読むファイル（packages/pwa の js/sw-core.js など）をつないだ中身
export const readServiceWorker = (pub) => {
    const sw = readText(join(pub, 'sw.js'));
    const imported = [...sw.matchAll(/importScripts\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => readText(join(pub, m[1])));
    return [sw, ...imported].join('\n');
};

export const readJson = (path) => {
    try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; }
};
