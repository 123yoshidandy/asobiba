import { describe, it, expect } from 'vitest';
import {
    createGame, applyCommand, replay, undo, makeMines, countNumbers, neighborsOf, minesLeft, randomCell, totalMines,
    isFlag, flagValue, LEVELS, LEVEL_IDS, MARK_FLAG, MARK_FLAG2, MARK_FLAG3
} from '../public/js/game.js';
import { deduce, viewOf, pickLayout } from '../public/js/solver.js';
import { suggest, hintText } from '../public/js/hint.js';
import { normalizeStats, recordGame, emptyStats, statsRow } from '../public/js/stats.js';
import adapter from '../public/js/race-adapter.js';

const RULES = [{ torus: true, multi: false }, { torus: false, multi: true }, { torus: true, multi: true }, { hex: true, multi: false }, { hex: true, multi: true }];

describe('端がつながる盤', () => {
    it('どのマスも、となりは8マス。左上は右下ともとなり', () => {
        const nb = neighborsOf(9, 9, true);
        expect(nb.every(list => new Set(list).size === 8)).toBe(true);
        expect(nb[0]).toContain(80);
        expect(neighborsOf(9, 9)[0]).toHaveLength(3);
    });
});

describe('六角の盤', () => {
    it('となりは最大6マスで、おたがいにとなり。端がつながる盤とは一緒にならない', () => {
        const nb = neighborsOf(9, 9, false, true);
        expect(nb[40]).toEqual([30, 31, 39, 41, 48, 49]); // 4行目（偶数の行）
        expect(nb[31]).toEqual([22, 23, 30, 32, 40, 41]); // 奇数の行
        expect(nb.every((list, i) => list.length <= 6 && list.every(j => nb[j].includes(i)))).toBe(true);
        const game = createGame({ seed: 1, start: 40, hex: true, torus: true });
        expect([game.hex, game.torus]).toEqual([true, false]);
    });

    it('記録は分け、部屋の設定は端がつながる盤と一緒に選べない', () => {
        const stats = emptyStats();
        recordGame(stats, 'beginner', { won: true, ms: 1000, variant: 'hex' });
        expect(statsRow(normalizeStats(stats), 'beginner', 'hex').bestMs).toBe(1000);
        expect(statsRow(stats, 'beginner').played).toBe(0);
        const settings = { level: 'beginner', minutes: 3, hex: 'on' };
        expect(adapter.create({ seed: 9, settings }).hex).toBe(true);
        expect(() => adapter.settings.validate({ ...settings, torus: 'on' })).toThrow();
    });
});

describe('1マスに地雷が複数', () => {
    it.each(LEVEL_IDS)('地雷の合計は決まった数で、1マスは最大3個。数字はまわりの合計（%s）', (level) => {
        const { cols, rows } = LEVELS[level];
        const mines = makeMines(level, 5, 0, { multi: true });
        expect(mines.reduce((sum, m) => sum + m, 0)).toBe(totalMines(level, true));
        expect(Math.max(...mines)).toBeLessThanOrEqual(3);
        const nb = neighborsOf(cols, rows);
        expect(countNumbers(cols, rows, mines)[0]).toBe(nb[0].reduce((sum, j) => sum + mines[j], 0));
    });

    it('旗の個数は残りの地雷から引く。今までの盤では 2・3 の旗は立てられない', () => {
        const game = createGame({ seed: 1, multi: true });
        expect(applyCommand(game, { type: 'mark', i: 0, mark: MARK_FLAG3 }).ok).toBe(true);
        expect(applyCommand(game, { type: 'mark', i: 1, mark: MARK_FLAG2 }).ok).toBe(true);
        expect(minesLeft(game)).toBe(totalMines('beginner', true) - 5);
        expect(applyCommand(game, { type: 'open', i: 0 }).ok).toBe(false);
        expect(applyCommand(createGame({ seed: 1 }), { type: 'mark', i: 0, mark: MARK_FLAG2 }).ok).toBe(false);
    });
});

describe('変わった盤のソルバー・ヒント・再現', () => {
    it.each(RULES)('決めたマスは本当の盤と合い、解ける盤は最後まで進み、記録から同じ局面になる（%o）', (rules) => {
        for (const level of ['beginner', 'intermediate']) {
            const start = randomCell(level, 3);
            const picked = pickLayout(11, level, start, rules);
            expect(picked.solved).toBe(true);
            const game = createGame({ seed: 11, level, start, layout: picked.layout, ...rules });
            for (let n = 0; n < 600 && game.status === 'playing'; n++) {
                const { safe, mines } = deduce(viewOf(game));
                for (const i of safe.keys()) expect(game.mines[i]).toBe(0);
                for (const [i, { value }] of mines) expect(game.mines[i]).toBe(value);
                const hint = suggest(game);
                expect(hint.kind).toBe('safe');
                expect(hintText(game, hint)).not.toMatch(/undefined|NaN/);
                expect(applyCommand(game, { type: 'open', i: hint.cell }).ok).toBe(true);
            }
            expect(game.status).toBe('won');
            expect(replay({ seed: 11, level, start, layout: picked.layout, ...rules, commands: game.commands })).toEqual(game);
            expect(undo(game).status).toBe('playing');
        }
    });

    it('個数のちがう旗は、まちがいと伝える', () => {
        const game = createGame({ seed: 11, start: 40, multi: true });
        const [i] = [...deduce(viewOf(game)).mines].find(([, r]) => r.value === 1) ?? [...deduce(viewOf(game)).safe][0];
        const value = game.mines[i];
        applyCommand(game, { type: 'mark', i, mark: value === 3 ? MARK_FLAG : MARK_FLAG3 });
        expect(isFlag(game.marks[i]) && flagValue(game.marks[i]) !== value).toBe(true);
        expect(suggest(game).kind).toBe('wrongFlag');
    });
});

describe('記録と部屋の互換', () => {
    it('変わった盤の記録は、今までの記録と分ける。古い保存もそのまま読む', () => {
        const stats = normalizeStats({ free: { beginner: { played: 2, won: 1, bestMs: 5000 } } });
        recordGame(stats, 'beginner', { won: true, ms: 1000, variant: 'torus' });
        expect(stats.free.beginner).toEqual({ played: 2, won: 1, bestMs: 5000 });
        expect(statsRow(normalizeStats(stats), 'beginner', 'torus').bestMs).toBe(1000);
        expect(statsRow(emptyStats(), 'beginner', 'multi').played).toBe(0);
    });

    it('盤の設定がない古い部屋は、今までの盤。自動の対戦は、変わった盤でも終わる', () => {
        const old = adapter.create({ seed: 9, settings: { level: 'beginner', minutes: 3 } });
        expect([old.torus, old.multi]).toEqual([false, false]);
        const settings = { level: 'beginner', minutes: 3, torus: 'on', multi: 'on' };
        const game = adapter.create({ seed: 9, settings });
        let s = 9;
        const random = () => ((s = (s * 48271) % 2147483647) / 2147483647);
        for (let n = 0; n < 100 && game.status === 'playing'; n++) adapter.cpu.step(game, { level: 'strong', random });
        expect(['won', 'lost']).toContain(game.status);
        expect(adapter.replay({ seed: 9, settings, log: adapter.logOf(game) }).openedCount).toBe(game.openedCount);
        expect(adapter.measure(game).total).toBe(game.mines.filter(m => !m).length);
        expect(() => adapter.replay({ seed: 9, settings: { level: 'beginner' }, log: `m0.${MARK_FLAG2};` })).toThrow();
    });
});
