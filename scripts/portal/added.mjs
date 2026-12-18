// ゲームの追加日（scripts/portal/added.json。ゲーム名 → YYYY-MM-DD）を読む。build-site.mjs が使う
// ビルドでは git を呼ばない（CI の Pages は浅い clone のおそれがあるため）。ファイルがない・壊れている・日付の形が違うものは、ないものとして扱う
// 作り方・更新のしかたは update-added.mjs（docs/architecture.md の「新しいゲームを足す手順」）
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ADDED_FILE = join(dirname(fileURLToPath(import.meta.url)), 'added.json');
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const loadAdded = (file = ADDED_FILE) => {
    try {
        const data = JSON.parse(readFileSync(file, 'utf8'));
        if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
        return Object.fromEntries(Object.entries(data).filter(([, date]) => typeof date === 'string' && DATE_PATTERN.test(date)));
    } catch {
        return {};
    }
};
