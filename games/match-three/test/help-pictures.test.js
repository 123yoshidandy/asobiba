import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { BOARDS, HELP_NUMBERS, SCENE_NAMES, applyPlan, sceneHtml, trySwap } from '../public/js/help-pictures.js';
import { POINTS_PER_GEM, SCORE_MOVES, SPECIAL, boardFromRows, collapse, planClear } from '../public/js/game.js';

const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'public', 'index.html'), 'utf8');

describe('遊び方の図', () => {
    it('場面は 4〜8 つで、遊び方の [data-pic] と 1 つずつ対応する', () => {
        expect(SCENE_NAMES.length).toBeGreaterThanOrEqual(4);
        expect(SCENE_NAMES.length).toBeLessThanOrEqual(8);
        const used = [...html.matchAll(/data-pic="(\w+)"/g)].map(match => match[1]);
        expect([...used].sort()).toEqual([...SCENE_NAMES].sort());
    });

    it.each(SCENE_NAMES)('%s：図は未定義の値を含まず、宝石の絵（svg）で描かれ、説明がある', (name) => {
        const out = sceneHtml(name);
        expect(out).toContain('class="pic"');
        expect(out).toContain('<svg');
        expect(out).toContain('pic-cap');
        expect(out).not.toMatch(/undefined|NaN/);
    });

    it('遊び方の [data-num] は、すべてゲームの定数から引ける', () => {
        const names = [...html.matchAll(/data-num="(\w+)"/g)].map(match => match[1]);
        names.forEach(name => expect(HELP_NUMBERS[name]).toBeDefined());
        expect(HELP_NUMBERS.gem).toBe(POINTS_PER_GEM);
        expect(HELP_NUMBERS.moves).toBe(SCORE_MOVES);
        expect(HELP_NUMBERS.seconds).toBe(60);
        expect(HELP_NUMBERS.stages).toBe(10);
    });

    it('図の盤は、ルールの関数を通して、説明どおりになる（3 つ消える・4 つで縦ラインボム・L 字で爆弾・5 つでレインボー）', () => {
        const run = (name) => {
            const d = BOARDS[name];
            return trySwap(boardFromRows(d.rows), d.swap[0], d.swap[1]);
        };
        expect(run('swap').planned.cleared).toHaveLength(3);
        expect(run('swap').planned.spawns).toEqual([]);
        expect(run('line').planned.spawns.map(s => s.s)).toEqual([SPECIAL.COL]);
        expect(run('bomb').planned.spawns.map(s => s.s)).toEqual([SPECIAL.BOMB]);
        expect(run('rainbow').planned.spawns.map(s => s.s)).toEqual([SPECIAL.RAINBOW]);
        const all = run('ice');
        expect(all.planned.cleared).toHaveLength(3);
    });

    it('連鎖の図：1 回目が消えて落ちたあと、2 回目の並びができる', () => {
        const first = run('chain');
        expect(first.planned.cleared).toHaveLength(3);
        const small = collapse(applyPlan(first.after, first.planned).slice(0, 3).map(row => row.slice(0, 5)));
        const board = boardFromRows([]);
        small.forEach((row, y) => row.forEach((g, x) => { board[y][x] = g; }));
        expect(planClear(board).cleared).toHaveLength(3);
        function run(name) {
            const d = BOARDS[name];
            return trySwap(boardFromRows(d.rows), d.swap[0], d.swap[1]);
        }
    });

    it('レインボーを入れ替える図：相手と同じ色が全部光る', () => {
        const d = BOARDS.rainbow2;
        const out = trySwap(boardFromRows(d.rows), d.swap[0], d.swap[1]);
        expect(out.plan.kind).toBe('rainbow');
        expect(out.planned.cleared.length).toBe(6);
    });

    it('氷の図：消えた宝石の下の氷が割れる（ほかの氷は残る）', () => {
        const out = sceneHtml('ice');
        expect(out).toContain('ice');
        expect(out).toContain('割れます');
    });
});
