import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// 土台はゲームの側のファイルを読み込むので、代わりの小さなファイルと並べて読み込む
const stubs = {
    'stats.js': `export const normalizeStats = (raw) => ({ played: Number(raw?.played) || 0, best: Number(raw?.best) || 0, history: Array.isArray(raw?.history) ? raw.history.slice() : [] });
export function recordGame(stats, state) { stats.played++; stats.history.push(state.score); const best = state.score > stats.best; if (best) stats.best = state.score; return { best }; }
export const bestText = () => ''; export const formatScore = String;`,
    'storage.js': `export const disk = (globalThis.recordDisk ??= new Map()); export const flags = (globalThis.recordFlags ??= { full: false });
export const load = (name) => { try { return JSON.parse(disk.get(name) ?? 'null'); } catch { return null; } };
export function save(name, value) { if (value === null) disk.delete(name); else if (!flags.full) disk.set(name, JSON.stringify(value)); }
export const saveResume = save;`,
    'safe-storage.js': 'export const guardStart = () => {};',
    'random.js': 'export const createSeed = () => 1;',
    'music.js': 'export const music = { play() {} };',
    'send-result.js': 'export const sendResult = () => {};',
    'game.js': 'export const LEVELS = [], LEVEL_LABELS = {}, FPS = 60; export const step = () => {}; export const normalizeLevel = (v) => v;',
};

let dir;
const load = (file) => import(/* @vite-ignore */ pathToFileURL(path.join(dir, file)).href);

beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-kit-record-'));
    fs.writeFileSync(path.join(dir, 'package.json'), '{ "type": "module" }');
    for (const [name, text] of Object.entries(stubs)) fs.writeFileSync(path.join(dir, name), text);
    for (const kind of ['loop', 'drag']) fs.copyFileSync(new URL(`../src/${kind}.js`, import.meta.url), path.join(dir, `${kind}.js`));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe.each(['loop', 'drag'])('成績の記録（%s）', (kind) => {
    let Shell, storage, stats;
    beforeEach(async () => {
        Shell = (await load(`${kind}.js`)).default;
        storage = await load('storage.js');
        stats = await load('stats.js');
        storage.disk.clear();
        storage.flags.full = false;
    });

    // 起動時に読むまでを、画面なしで作る
    const open = () => Object.assign(Object.create(Shell.prototype), {
        stats: stats.normalizeStats(storage.load('stats')), outcome: null, release() {}, releaseDrag() {},
        rules: { outcomeOf: (state) => state },
        recordResult(state) { return stats.recordGame(this.stats, state); },
    });
    const play = (tab, score) => {
        tab.outcome = null;
        tab.state = { score };
        tab.record();
        return tab.outcome;
    };

    it('別のタブが足した分を消さない。最高と並びは、読み直した値に足す', () => {
        const a = open(), b = open();
        play(a, 100);
        expect(play(b, 5)).toEqual({ best: false });
        expect(storage.load('stats')).toEqual({ played: 2, best: 100, history: [100, 5] });
        play(a, 7);
        expect(storage.load('stats').history).toEqual([100, 5, 7]);
    });

    it('書けない端末では、その回までの分を画面に残す', () => {
        const a = open();
        play(a, 10);
        storage.flags.full = true;
        play(a, 20);
        play(a, 30);
        expect(a.stats).toEqual({ played: 3, best: 30, history: [10, 20, 30] });
        storage.flags.full = false;
        play(a, 1);
        expect(storage.load('stats').played).toBe(4);
    });

    it('壊れた値・項目のない古い値でも記録できる', () => {
        const a = open();
        storage.disk.set('stats', '{oops');
        play(a, 3);
        expect(storage.load('stats').played).toBe(1);
        storage.disk.set('stats', '{"played":4}');
        play(a, 3);
        expect(storage.load('stats')).toEqual({ played: 5, best: 3, history: [3] });
    });
});
