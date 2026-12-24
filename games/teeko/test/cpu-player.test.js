import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { decide, think, runCpuStep, normalizeLevel, CPU_LEVELS, LEVELS, positionOf } from '../public/js/cpu-player.js';
import { analyze, generate, apply, undo, evaluate, WIN, PLACE } from '../public/js/engine.js';
import { ptOf, CELLS } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { newGame, setPosition, players, boardOf } from './helpers.js';

describe('強さの名前', () => {
    it('3段階で、古い id と知らない id は読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(Object.keys(LEVELS)).toEqual(CPU_LEVELS);
        ['easy', 'normal', 'strong'].forEach(id => expect(normalizeLevel(id)).toBe(id));
        ['expert', 'hard', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
        [undefined, null, 'practice', 'とてもつよい', 'toString'].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
    });
});

describe('読みの部品', () => {
    it('手を作って戻すと、盤と手持ちがもとに戻る（置く手も動かす手も）', () => {
        const b = Int8Array.from(boardOf({ b3: 1, c3: 1, d4: 1, a1: 2, e3: 2, e5: 2 }));
        const out = new Int32Array(64);
        [[Int8Array.from([0, 0, 0]), 1], [Int8Array.from([0, 2, 2]), 2]].forEach(([h, color]) => {
            const before = [...b, ...h].join();
            const n = generate(b, h, color, out);
            expect(n).toBeGreaterThan(3);
            for (let i = 0; i < n; i++) {
                apply(b, h, color, out[i]);
                undo(b, h, color, out[i]);
            }
            expect([...b, ...h].join()).toBe(before);
        });
    });

    it('置く手は空きのすべて、動かす手は自分の駒の隣の空きだけ', () => {
        const b = Int8Array.from(boardOf({ a5: 1, e1: 2 }));
        const out = new Int32Array(64);
        expect(generate(b, Int8Array.from([0, 2, 2]), 1, out)).toBe(CELLS - 2);
        expect(out[0] >> 5).toBe(PLACE);
        const m = generate(b, Int8Array.from([0, 0, 0]), 1, out);
        expect(m).toBe(3);
        expect([...out.subarray(0, m)].every(code => (code >> 5) === ptOf('a5'))).toBe(true);
    });

    it('点は、相手に邪魔されていない並びの駒の数で決まり、手番で符号が変わる。勝ちは WIN の大きさ', () => {
        const b = Int8Array.from(boardOf({ b3: 1, c3: 1, d3: 1, a1: 2, e1: 2 }));
        const h = Int8Array.from([0, 0, 0]);
        expect(evaluate(b, h, 1)).toBeGreaterThan(0);
        expect(evaluate(b, h, 2)).toBeLessThan(0);
        expect(WIN).toBeGreaterThan(10000);
    });
});

describe('勝てる手・負けない手', () => {
    it('1手で勝てるなら、ふつう・つよいは勝つ手を指す（やさしいは、ときどき見逃す）', () => {
        const game = setPosition(newGame([true, false]), { a5: 1, b5: 1, c5: 1, d4: 1, a1: 2, e1: 2, c1: 2, e3: 2 });
        const view = createGameView(game, 0);
        ['normal', 'strong'].forEach(level => {
            for (let ply = 0; ply < 6; ply++) {
                const v = { ...view, ply: ply * 5 };
                expect(decide(v, level), `${level} ${ply}`).toEqual({ type: 'move', from: ptOf('d4'), to: ptOf('d5') });
            }
        });
    });

    it('置く段階でも、勝てる手があれば置く', () => {
        const game = setPosition(newGame([true, false]), { c3: 1, d3: 1, c2: 1, a1: 2, e1: 2, e5: 2 }, { hand: [1, 1] });
        const view = createGameView(game, 0);
        ['normal', 'strong'].forEach(level => expect(decide(view, level)).toEqual({ type: 'place', pt: ptOf('d2') }));
    });

    it('相手の勝ちを止める手を指す（ふつう・つよい）', () => {
        const game = setPosition(newGame([true, false]), { a5: 2, b5: 2, c5: 2, a1: 1, e1: 1, c1: 1 }, { hand: [1, 1] });
        const view = createGameView(game, 0);
        ['normal', 'strong'].forEach(level => expect(decide(view, level)).toEqual({ type: 'place', pt: ptOf('d5') }));
    });

    it('勝つ手の点は、負けを避ける手より高い', () => {
        const game = setPosition(newGame([true, false]), { a5: 1, b5: 1, c5: 1, d4: 1, a1: 2, e1: 2, c1: 2, e3: 2 });
        const { scored } = think(createGameView(game, 0), 'normal');
        const best = scored.reduce((x, y) => (y.score > x.score ? y : x));
        expect(best.score).toBeGreaterThan(WIN / 2);
    });
});

describe('どの局面でも合法手を返す', () => {
    it('どの強さの組み合わせでも、最後まで止まらずに終わる（引き分けを含む）', () => {
        const pairs = [
            ...Array.from({ length: 4 }, (_, i) => [['easy', 'easy'], i]),
            ...Array.from({ length: 3 }, (_, i) => [['normal', 'normal'], i]),
            [['strong', 'easy'], 1], [['easy', 'strong'], 2], [['strong', 'strong'], 3]
        ];
        pairs.forEach(([levels, seed]) => {
            const { game } = playMatch({ levels, seed });
            expect(game.isOver(), `${levels} ${seed}`).toBe(true);
        });
    });

    it('runCpuStep は合法手を打つ。人の番や終局では打たない', () => {
        const game = new Game(players([true, true], 'strong'));
        expect(runCpuStep(game)).toBe(true);
        expect(game.commands).toHaveLength(1);
        const human = newGame([false, true]);
        expect(runCpuStep(human)).toBe(false);
        const over = setPosition(newGame([true, true]), { a5: 1, b5: 1, c5: 1, d4: 1, a1: 2, e1: 2, c1: 2, e3: 2 });
        runCpuStep(over);
        expect(over.isOver()).toBe(true);
        expect(over.winner).toBe(0);
        expect(runCpuStep(over)).toBe(false);
    });

    it('同じ局面なら同じ手を打つ（乱数はビューから作る）', () => {
        const game = newGame([true, true]);
        const a = decide(createGameView(game, 0), 'easy');
        const b = decide(createGameView(game, 0), 'easy');
        expect(a).toEqual(b);
        expect(positionOf(createGameView(game, 0))).toMatchObject({ hand: [4, 4], color: 1 });
    });

    it('読む局面の数を、強さごとに上限で打ち切る（時間は使わない）', () => {
        const view = createGameView(setPosition(newGame([true, true]), { a5: 1, d4: 2, e1: 1, b4: 2 }, { hand: [2, 2] }), 0);
        const r = analyze(positionOf(view), { depth: 2, maxDepth: 6, nodeLimit: 3000 });
        expect(r.depth).toBeGreaterThanOrEqual(2);
        expect(r.depth).toBeLessThanOrEqual(6);
        expect(r.scored.length).toBeGreaterThan(0);
    });
});

describe('強さの差', () => {
    it('ふつうは、やさしいに勝ち越す（小さな試合数・シード固定）', () => {
        const r = runMatches({ games: 8, a: 'normal', b: 'easy' });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThan(r.winsB);
    });

    it('つよいは、ふつうに勝ち越す（小さな試合数・シード固定）', () => {
        const r = runMatches({ games: 8, a: 'strong', b: 'normal' });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThan(r.winsB);
    });
});
