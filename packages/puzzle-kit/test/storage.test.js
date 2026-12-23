import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

// storage.js が読む game.js はゲームが持つファイルなので、写しと代わりの game.js を一時フォルダに置いて読む
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'puzzle-kit-storage-'));
fs.copyFileSync(fileURLToPath(new URL('../client/js/storage.js', import.meta.url)), path.join(dir, 'storage.js'));
fs.copyFileSync(fileURLToPath(new URL('../../storage/src/safe-storage.js', import.meta.url)), path.join(dir, 'safe-storage.js'));
fs.writeFileSync(path.join(dir, 'game.js'), "export const STORAGE_PREFIX = 'x.';\n");
const { saveResume, resumeFrom } = await import(/* @vite-ignore */ pathToFileURL(path.join(dir, 'storage.js')).href);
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

describe('resumeFrom（「続きから」を始める）', () => {
    const write = (map, k, v) => map.set(k, v);

    it('始められれば、保存を返して残す', () => {
        const map = install(write);
        const start = vi.fn();
        expect(resumeFrom('save', start)).toBe('古い');
        expect(start).toHaveBeenCalledWith('古い');
        expect(map.get('x.save')).toBe('"古い"');
    });

    it('始められなければ、消さずに <鍵>.broken へ移す（1世代だけ）', () => {
        const map = install(write);
        map.set('x.save.broken', '"前の"');
        expect(resumeFrom('save', () => { throw new Error('再生できない'); })).toBeNull();
        expect(map.has('x.save')).toBe(false);
        expect(map.get('x.save.broken')).toBe('"古い"');
    });

    it('保存がなければ、何もしない', () => {
        const map = install(write);
        const start = vi.fn();
        expect(resumeFrom('daily', start)).toBeNull();
        expect(start).not.toHaveBeenCalled();
        expect([...map.keys()]).toEqual(['x.save']);
    });
});
