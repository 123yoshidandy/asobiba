import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyProblems, main } from '../scripts/sync.mjs';

let repo;

beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'controller-kit-sync-'));
    fs.mkdirSync(path.join(repo, 'public/js'), { recursive: true });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    fs.rmSync(repo, { recursive: true, force: true });
    vi.restoreAllMocks();
});

const choose = (value) => fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify(value));
const copied = () => fs.readdirSync(path.join(repo, 'public/js')).sort();

describe('同期', () => {
    it('package.json の controllerKit に書いたものだけを写し、lock を置く', () => {
        choose({ controllerKit: ['duel-game-controller.js'] });
        expect(main([repo])).toBe(0);
        expect(copied()).toEqual(['duel-game-controller.js']);
        expect(main(['check', repo])).toBe(0);
        expect(copyProblems(repo)).toEqual([]);
    });

    it('写したゲームは、どれも本体と同じ（check-games が見ないので、ここで見る）', () => {
        expect(main(['check', '--all'])).toBe(0);
    });

    it('写しが手で直されていれば、check は 1 を返し、同期も止まる', () => {
        choose({ controllerKit: ['table-game-controller.js'] });
        main([repo]);
        fs.appendFileSync(path.join(repo, 'public/js', copied()[0]), '\n// 手で直した\n');
        expect(main(['check', repo])).toBe(1);
        expect(copyProblems(repo).length).toBe(1);
        expect(main([repo])).toBe(1);
        expect(main([repo, '--force'])).toBe(0);
    });
});
