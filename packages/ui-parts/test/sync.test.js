import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyProblems, main } from '../scripts/sync.mjs';

let repo;
const js = (name) => path.join(repo, 'public/js', name);
const lockFiles = () => Object.keys(JSON.parse(fs.readFileSync(path.join(repo, 'ui-parts.lock.json'), 'utf8')).files);

beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-parts-sync-'));
    fs.mkdirSync(path.join(repo, 'public/js'), { recursive: true });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    fs.rmSync(repo, { recursive: true, force: true });
    vi.restoreAllMocks();
});

// 写しの仕組みは scripts/create-sync.test.mjs で確かめている。ここは、持っている部品だけを配ることを確かめる
describe('同期', () => {
    it('もう持っているファイルだけをコピーし、lock に書く', () => {
        fs.writeFileSync(js('round-recap.js'), '');
        expect(main([repo, '--force'])).toBe(0);
        expect(lockFiles()).toEqual(['public/js/round-recap.js']);
        expect(fs.existsSync(js('more-settings.js'))).toBe(false);
        expect(fs.readFileSync(js('round-recap.js'), 'utf8')).toMatch(/^\/\/ packages\/ui-parts .*からコピーしたファイル/);
        expect(main(['check', repo])).toBe(0);
        expect(copyProblems(repo)).toEqual([]);
    });

    it('手で直した写しと、消した写し、lock にない部品を見つける', () => {
        fs.writeFileSync(js('round-recap.js'), '');
        main([repo, '--force']);
        fs.writeFileSync(js('turning-points.js'), '');
        expect(copyProblems(repo)[0]).toContain('turning-points.js');
        fs.rmSync(js('turning-points.js'));
        fs.appendFileSync(js('round-recap.js'), '// 手で直した\n');
        expect(copyProblems(repo)).toEqual(['直されています: public/js/round-recap.js']);
        expect(main([repo])).toBe(1);
        fs.rmSync(js('round-recap.js'));
        expect(copyProblems(repo)).toEqual(['見つかりません: public/js/round-recap.js']);
    });

    it('ゲーム独自の animator.js は、配らず、上書きもしない', () => {
        const own = 'export function playEvents() {}\n';
        fs.writeFileSync(js('animator.js'), own);
        expect(main([repo, '--force'])).toBe(2);
        fs.writeFileSync(js('cpu-thread.js'), '');
        expect(main([repo, '--force'])).toBe(0);
        expect(lockFiles()).toEqual(['public/js/cpu-thread.js']);
        expect(fs.readFileSync(js('animator.js'), 'utf8')).toBe(own);
        expect(copyProblems(repo)).toEqual([]);
    });

    it('本体と同じ中身の animator.js と、空の animator.js は配り、直したら見つける', () => {
        fs.copyFileSync(new URL('../src/animator.js', import.meta.url), js('animator.js'));
        expect(main([repo, '--force'])).toBe(0);
        expect(lockFiles()).toEqual(['public/js/animator.js']);
        fs.writeFileSync(js('animator.js'), 'export function playEvents() {}\n');
        expect(copyProblems(repo)).toEqual(['直されています: public/js/animator.js']);
        fs.rmSync(path.join(repo, 'ui-parts.lock.json'));
        fs.writeFileSync(js('animator.js'), '');
        expect(main([repo, '--force'])).toBe(0);
        expect(lockFiles()).toEqual(['public/js/animator.js']);
    });

    it('どの部品でも、ゲーム独自の同じ名前のファイルは、配らず、上書きもしない', () => {
        const own = 'export const own = true;\n';
        for (const name of ['announce.js', 'vibrate.js', 'more-settings.js']) fs.writeFileSync(js(name), own);
        fs.writeFileSync(js('round-recap.js'), '');
        expect(main([repo, '--force'])).toBe(0);
        expect(lockFiles()).toEqual(['public/js/round-recap.js']);
        for (const name of ['announce.js', 'vibrate.js', 'more-settings.js']) expect(fs.readFileSync(js(name), 'utf8')).toBe(own);
        expect(copyProblems(repo)).toEqual([]);
    });

    it('部品を1つも持たないゲームには、何も置かない', () => {
        expect(main([repo])).toBe(2);
        expect(fs.existsSync(path.join(repo, 'ui-parts.lock.json'))).toBe(false);
    });
});

describe('同じ名前のファイル', () => {
    it('中身の違う record.js と cpu-worker.js は、配らず、上書きもしない', () => {
        const own = 'export default class OwnRecord {}\n';
        fs.writeFileSync(js('record.js'), own);
        fs.writeFileSync(js('cpu-worker.js'), own);
        expect(main([repo, '--force'])).toBe(2);
        fs.writeFileSync(js('blind.js'), '');
        expect(main([repo, '--force'])).toBe(0);
        expect(lockFiles()).toEqual(['public/js/blind.js']);
        expect(fs.readFileSync(js('record.js'), 'utf8')).toBe(own);
        expect(fs.readFileSync(js('cpu-worker.js'), 'utf8')).toBe(own);
    });
});
