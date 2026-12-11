import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { main } from '../scripts/sync.mjs';

let repo;

beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'random-sync-'));
    fs.mkdirSync(path.join(repo, 'public/js'), { recursive: true });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    fs.rmSync(repo, { recursive: true, force: true });
    vi.restoreAllMocks();
});

// 写しの仕組み（同期・lock・手直し・古い写しの検出・check --all）は、scripts/create-sync.test.mjs で確かめている。ここは、この部品の設定を確かめる
describe('同期', () => {
    it('本体を public/js/random.js にコピーし、lock を置く。写しもそのまま読み込める', async () => {
        expect(main([repo])).toBe(0);
        const lock = JSON.parse(fs.readFileSync(path.join(repo, 'random.lock.json'), 'utf8'));
        expect(lock.dir).toBe('public/js');
        expect(Object.keys(lock.files)).toEqual(['public/js/random.js']);
        const copy = path.join(repo, 'public/js/random.js');
        expect(fs.readFileSync(copy, 'utf8')).toMatch(/^\/\/ packages\/random .*からコピーしたファイル/);
        const { createRandom } = await import(copy);
        expect(createRandom(1)()).toBe(createRandom(1)());
    });
});
