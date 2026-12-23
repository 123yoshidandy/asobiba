import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { decide, think, runCpuStep, normalizeLevel, CPU_LEVELS, LEVELS, positionOf } from '../public/js/cpu-player.js';
import { analyze, generate, apply, undo, evaluate, removables, WIN } from '../public/js/engine.js';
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
    it('手を作って戻すと、盤と手持ちがもとに戻る（駒を取る手も）', () => {
        const b = Int8Array.from(boardOf({ b3: 1, c3: 1, d4: 1, a1: 2, f3: 2, e5: 2 }));
        const h = Int8Array.from([0, 0, 0]);
        const before = [...b, ...h].join();
        const out = new Int32Array(2048);
        const n = generate(b, h, 1, out);
        // d4→d3 は3つ並びで、取れる駒（相手の3つ）の数だけ手が増える。動かせる手は b3・c3・d4 から
        expect(n).toBeGreaterThan(3);
        for (let i = 0; i < n; i++) {
            apply(b, h, 1, out[i]);
            undo(b, h, 1, out[i]);
        }
        expect([...b, ...h].join()).toBe(before);
        // 取る手が先頭に並ぶ
        expect(out[0] % (CELLS + 1)).toBeLessThan(CELLS);
    });

    it('置く手は、4つ以上の並びができる点を除く', () => {
        const b = Int8Array.from(boardOf({ b3: 1, c3: 1, d3: 1 }));
        const h = Int8Array.from([0, 5, 5]);
        const out = new Int32Array(2048);
        const n = generate(b, h, 1, out);
        expect(n).toBe(CELLS - 3 - 2); // a3 と e3 を除く
        const g = Int8Array.from(boardOf({ b3: 1, c3: 1, d3: 1 }));
        const m = generate(g, Int8Array.from([0, 5, 5]), 2, out);
        expect(m).toBe(CELLS - 3); // 黒には制限がない
    });

    it('取れる駒は、相手の駒のすべて', () => {
        const b = Int8Array.from(boardOf({ a1: 2, d1: 2, f1: 2, b4: 2, a5: 1 }));
        expect(removables(b, 2)).toHaveLength(4);
    });

    it('駒の数の差が点になり、勝ちは WIN の大きさ', () => {
        const b = Int8Array.from(boardOf({ a5: 1, d4: 1, f3: 1, a1: 2, f1: 2 }));
        expect(evaluate(b, Int8Array.from([0, 0, 0]), 1)).toBeGreaterThan(0);
        expect(evaluate(b, Int8Array.from([0, 0, 0]), 2)).toBeLessThan(0);
        expect(WIN).toBeGreaterThan(10000);
    });
});

describe('3つ並びを作る・取る', () => {
    const capturePosition = () => setPosition(newGame([true, false]), { b3: 1, c3: 1, d4: 1, a1: 2, e5: 2, f3: 2, a5: 2 });

    // 取れる手があれば、取る（つよいは、もっとよい手を読むことがあるので、ここでは数えない）
    it('やさしい・ふつうは、取れる手があれば取る', () => {
        ['easy', 'normal'].forEach(level => {
            for (let ply = 1; ply <= 6; ply++) {
                const game = capturePosition();
                game.players[0].cpuLevel = level;
                game.ply = ply * 7;
                const command = decide(createGameView(game, 0), level);
                expect(command, `${level} ${ply}`).toEqual({ type: 'move', from: ptOf('d4'), to: ptOf('d3') });
            }
        });
    });

    it('3つ並びができたら、取る駒を1つ選ぶ（相手の駒のどれか）', () => {
        const game = capturePosition();
        game.applyCommand(0, { type: 'move', from: ptOf('d4'), to: ptOf('d3') });
        CPU_LEVELS.forEach(level => {
            game.players[0].cpuLevel = level;
            const command = decide(createGameView(game, 0), level);
            expect(command.type).toBe('remove');
            expect(game.legal().remove).toContain(command.pt);
        });
    });

    it('取れば勝てる手を選ぶ（相手の駒が2つになる。ふつう・つよい）', () => {
        const game = setPosition(newGame([true, false]), { b3: 1, c3: 1, d4: 1, a1: 2, e5: 2, f3: 2 }, { hand: [0, 0] });
        const view = createGameView(game, 0);
        const { scored } = think(view, 'normal');
        const best = scored.reduce((x, y) => (y.score > x.score ? y : x));
        expect(best.score).toBeGreaterThan(WIN / 2);
        ['normal', 'strong'].forEach(level => expect(decide(view, level)).toEqual({ type: 'move', from: ptOf('d4'), to: ptOf('d3') }));
    });
});

describe('どの局面でも合法手を返す', () => {
    it('どの強さの組み合わせでも、最後まで止まらずに終わる（引き分けを含む）', () => {
        const pairs = [
            ...Array.from({ length: 4 }, (_, i) => [['easy', 'easy'], i]),
            ...Array.from({ length: 3 }, (_, i) => [['normal', 'normal'], i]),
            [['strong', 'easy'], 1], [['easy', 'strong'], 2]
        ];
        pairs.forEach(([levels, seed]) => {
            const { game } = playMatch({ levels, seed });
            expect(game.isOver(), `${levels} ${seed}`).toBe(true);
        });
    });

    it('読みが答えを出さなくても、runCpuStep は合法手を打つ。人の番や終局では打たない', () => {
        const game = new Game(players([true, true], 'strong'));
        expect(runCpuStep(game)).toBe(true);
        expect(game.commands).toHaveLength(1);
        const human = newGame([false, true]);
        expect(runCpuStep(human)).toBe(false);
        // 黒は3つ。白が動かして3つ並べ、CPU が取れば、黒は2つになって終わる
        const over = setPosition(newGame([true, true]), { b3: 1, c3: 1, d4: 1, a1: 2, e5: 2, f3: 2 });
        over.applyCommand(0, { type: 'move', from: ptOf('d4'), to: ptOf('d3') });
        runCpuStep(over);
        expect(over.isOver()).toBe(true);
        expect(runCpuStep(over)).toBe(false);
    });

    it('同じ局面なら同じ手を打つ（乱数はビューから作る）', () => {
        const game = newGame([true, true]);
        const a = decide(createGameView(game, 0), 'easy');
        const b = decide(createGameView(game, 0), 'easy');
        expect(a).toEqual(b);
        expect(positionOf(createGameView(game, 0))).toMatchObject({ hand: [12, 12], color: 1, pending: false });
    });

    it('読む局面の数を、強さごとに上限で打ち切る（時間は使わない）', () => {
        const view = createGameView(setPosition(newGame([true, true]), { a5: 1, d4: 2, f1: 1, b4: 2 }, { hand: [10, 10] }), 0);
        const r = analyze(positionOf(view), { depth: 2, maxDepth: 6, nodeLimit: 3000 });
        expect(r.depth).toBeGreaterThanOrEqual(2);
        expect(r.depth).toBeLessThanOrEqual(6);
        expect(r.scored.length).toBeGreaterThan(0);
    });
});

describe('強さの差', () => {
    it('ふつうは、やさしいに勝ち越す（小さな試合数・シード固定）', () => {
        const r = runMatches({ games: 6, a: 'normal', b: 'easy' });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThan(r.winsB);
        expect(r.winsA).toBeGreaterThanOrEqual(5);
    });

    it('つよいは、ふつうに勝ち越す（小さな試合数・シード固定）', () => {
        const r = runMatches({ games: 4, a: 'strong', b: 'normal' });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThan(r.winsB);
    });
});

describe('ふつうの見落とし', () => {
    it('ふつうは、ときどき読みが指さない手を指す（見落とし）', () => {
        const view = createGameView(newGame([true, false]), 0);
        const picks = () => Array.from({ length: 200 }, (_, n) => JSON.stringify(decide({ ...view, ply: n }, 'normal')));
        const { slip } = LEVELS.normal;
        let read;
        try {
            LEVELS.normal.slip = 0;
            read = new Set(picks());
        } finally {
            LEVELS.normal.slip = slip;
        }
        const missed = picks().filter(c => !read.has(c)).length;
        expect(missed).toBeGreaterThan(0);
        expect(missed).toBeLessThan(150);
    });
});
