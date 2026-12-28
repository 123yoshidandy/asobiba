import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { FRUITS, H, LINE, TOP, TOP_BONUS, W, applyCommand, createGame, fruitAt, landingY, radiusOf, restore, step } from '../public/js/game.js';
import { autoPlay, setFruits, settle } from './helpers.js';

describe('落とす', () => {
    it('落とすと床で止まり、静まると何も進まない', () => {
        const game = createGame(1);
        expect(applyCommand(game, { type: 'drop', x: 100 })).toBe(true);
        expect(applyCommand(game, { type: 'drop', x: 200 })).toBe(false);
        settle(game);
        expect(game.still).toBe(true);
        expect(game.fruits[0].y).toBeCloseTo(H - FRUITS[0].r, 0);
        const before = JSON.stringify(game);
        step(game);
        expect(JSON.stringify(game)).toBe(before);
    });

    it('位置は箱の内側にそろえる', () => {
        const game = createGame(1);
        applyCommand(game, { type: 'drop', x: -50 });
        expect(game.log[0][1]).toBe(FRUITS[0].r);
    });

    it('次の果物はシードで決まり、はじめは小さい', () => {
        expect(fruitAt(7, 3)).toBe(fruitAt(7, 3));
        for (let seed = 0; seed < 50; seed++) {
            expect(fruitAt(seed, 0)).toBe(0);
            expect(fruitAt(seed, 20)).toBeLessThan(5);
        }
    });

    it('影は、下の果物に当たる高さ', () => {
        const game = createGame(1);
        setFruits(game, [[4, 100, H - 33]]);
        expect(landingY(game, 100, 0)).toBe(H - 33 - 33 - 13);
        expect(landingY(game, 300, 0)).toBe(H - 13);
    });
});

describe('くっつく', () => {
    it('同じ果物は1つ大きい果物になって点が入る', () => {
        const game = createGame(1);
        setFruits(game, [[2, 100, H - 22], [2, 143, H - 22]]);
        const events = settle(game);
        expect(game.fruits.map(f => f.level)).toEqual([3]);
        expect(game.score).toBe(FRUITS[3].points);
        expect(events.some(e => e.type === 'merge')).toBe(true);
    });

    it('すいか同士は消える', () => {
        const game = createGame(1);
        setFruits(game, [[TOP, 92, H - 92], [TOP, 268, H - 92]]);
        settle(game);
        expect(game.fruits.length).toBe(0);
        expect(game.score).toBe(TOP_BONUS);
    });

    it('違う果物はくっつかず、重ならずに、箱の中に収まる', () => {
        const game = autoPlay(3, 60);
        for (const [i, a] of game.fruits.entries()) {
            expect(a.x - radiusOf(a)).toBeGreaterThanOrEqual(-0.01);
            expect(a.x + radiusOf(a)).toBeLessThanOrEqual(W + 0.01);
            expect(a.y + radiusOf(a)).toBeLessThanOrEqual(H + 0.01);
            for (const b of game.fruits.slice(i + 1)) {
                expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan((radiusOf(a) + radiusOf(b)) * 0.85);
            }
        }
    });
});

describe('終わり', () => {
    it('線の上にとどまると、数えて終わる', () => {
        const game = createGame(1);
        // 大きい果物を積んで、いちばん上を線より上にする
        setFruits(game, [[10, 180, H - 92], [9, 180, H - 184 - 78], [8, 180, H - 340 - 66]]);
        const events = settle(game);
        expect(game.fruits.some(f => f.y - radiusOf(f) < LINE)).toBe(true);
        expect(events.map(e => e.type)).toContain('warn');
        expect(game.phase).toBe('over');
    });

    it('でたらめに落とし続けると、いつかあふれる', () => {
        expect(autoPlay(5, 2000).phase).toBe('over');
    });
});

describe('途中の保存', () => {
    it('保存して読み戻すと、同じように続く', () => {
        const game = autoPlay(9, 20);
        applyCommand(game, { type: 'drop', x: 120 });
        for (let i = 0; i < 20; i++) step(game);
        const back = restore(JSON.parse(JSON.stringify(game)));
        settle(game);
        settle(back);
        expect(back).toEqual(game);
    });

    it('壊れた保存は読まない', () => {
        for (const raw of [null, {}, { v: 1 }, { ...createGame(1), fruits: [{ level: 99 }] }]) expect(restore(raw)).toBeNull();
    });
});

describe('結果の窓', () => {
    it('閉じさせない（閉じると「もう一度」に戻れない）', () => {
        const read = (file) => fs.readFileSync(path.join(import.meta.dirname, '..', 'public', file), 'utf8');
        expect(read('index.html')).toContain('<dialog id="result" closedby="none"');
        expect(read('js/ui.js')).toContain("$('result').addEventListener('cancel'");
    });
});
