import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

// storage.js が読む game.js はゲームが持つファイルなので、写しと代わりの game.js を一時フォルダに置いて読む
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puzzle-kit-storage-'));
fs.copyFileSync(fileURLToPath(new URL('../client/js/storage.js', import.meta.url)), path.join(dir, 'storage.js'));
fs.writeFileSync(path.join(dir, 'game.js'), "export const STORAGE_PREFIX = 'x.';\n");
const { saveResume } = await import(/* @vite-ignore */ pathToFileURL(path.join(dir, 'storage.js')).href);
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const install = (setItem) => {
    const map = new Map([['x.save', '"古い"']]);
    vi.stubGlobal('localStorage', {
        getItem: (k) => map.get(k) ?? null,
        setItem: (k, v) => setItem(map, k, v),
        removeItem: (k) => map.delete(k)
    });
    return map;
};
const full = () => { throw new DOMException('いっぱい', 'QuotaExceededError'); };
afterEach(() => vi.unstubAllGlobals());

describe('saveResume（「続きから」の保存）', () => {
    it('書けなければ、鍵を空けてからもう一度書く', () => {
        const map = install((m, k, v) => (m.has(k) ? full() : m.set(k, v)));
        saveResume('save', '新しい');
        expect(map.get('x.save')).toBe('"新しい"');
    });

    it('それでも書けなければ、古い保存を残さない', () => {
        const map = install(full);
        saveResume('save', '新しい');
        expect(map.has('x.save')).toBe(false);
    });
});
