// 時間つきの記録と、race-log.js を配る先
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRaceLog } from '../src/race-log.js';
import { LOG_LOCK_FILE, copyProblems, main } from '../scripts/sync.mjs';

describe('時間つきの記録', () => {
    const log = createRaceLog('[LR]');

    it('書いた記録を読め、区切りの位置で分けられる', () => {
        const game = { log: [[2, 'L'], [40, 'R']] };
        const text = log.write(game, 41, (entry) => entry);
        expect(text).toBe('0S2L12R1S');
        expect(log.read(text)).toEqual([[2, 'L'], [40, 'R'], [41, 'S']]);
        expect(log.boundary(text, 2, 6)).toBe(4);
        expect(() => log.read('0S0S')).toThrow();
    });
});

describe('race-log.js の同期', () => {
    let repo;
    const file = () => path.join(repo, 'public/js/race-log.js');
    const setup = (text) => {
        repo = fs.mkdtempSync(path.join(os.tmpdir(), 'solo-race-log-'));
        fs.mkdirSync(path.join(repo, 'public/js'), { recursive: true });
        if (text !== undefined) fs.writeFileSync(file(), text);
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
        expect(main([repo])).toBe(0);
    };

    afterEach(() => {
        fs.rmSync(repo, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    it('置いてあるゲームにだけ配り、直したら見つける', () => {
        setup('');
        expect(fs.readFileSync(file(), 'utf8')).toMatch(/^\/\/ packages\/solo-race-kit .*からコピーしたファイル/);
        expect(copyProblems(repo)).toEqual([]);
        fs.appendFileSync(file(), '// 手で直した\n');
        expect(copyProblems(repo)).toEqual(['直されています: public/js/race-log.js']);
        expect(main([repo])).toBe(1);
    });

    it('持たないゲームと、独自の race-log.js には配らない', () => {
        setup('export const own = 1;\n');
        expect(fs.readFileSync(file(), 'utf8')).toBe('export const own = 1;\n');
        expect(fs.existsSync(path.join(repo, LOG_LOCK_FILE))).toBe(false);
    });
});
