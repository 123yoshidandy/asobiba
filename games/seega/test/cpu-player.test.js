import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { decide, think, runCpuStep, normalizeLevel, CPU_LEVELS, LEVELS, positionOf } from '../public/js/cpu-player.js';
import { analyze, generate, apply, undo, evaluate, WIN, PLACE, REMOVE } from '../public/js/engine.js';
import { ptOf, CELLS, CENTER } from '../public/js/rules.js';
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
    it('手を作って戻すと、盤と手持ちがもとに戻る（置く手も、取る手も）', () => {
        const b = Int8Array.from(boardOf({ b3: 2, c2: 1, a3: 1, d4: 1, a1: 2, e3: 2, e5: 2 }));
        const out = new Int32Array(64);
        [[Int8Array.from([0, 0, 0]), 1], [Int8Array.from([0, 2, 2]), 2]].forEach(([h, color]) => {
            const before = [...b, ...h].join();
            const n = generate(b, h, color, out);
            expect(n).toBeGreaterThan(3);
            for (let i = 0; i < n; i++) {
                const mask = apply(b, h, color, out[i]);
                undo(b, h, color, out[i], mask);
            }
            expect([...b, ...h].join()).toBe(before);
        });
    });

    it('取る手は、取った駒のビットを返し、戻すと駒がよみがえる', () => {
        const b = Int8Array.from(boardOf({ a3: 1, b3: 2, c2: 1 }));
        const h = Int8Array.from([0, 0, 0]);
        const code = (ptOf('c2') << 5) | ptOf('c3');
        const mask = apply(b, h, 1, code);
        expect(mask).toBe(1 << ptOf('b3'));
        expect(b[ptOf('b3')]).toBe(0);
        undo(b, h, 1, code, mask);
        expect(b[ptOf('b3')]).toBe(2);
        expect(b[ptOf('c2')]).toBe(1);
        expect(b[ptOf('c3')]).toBe(0);
    });

    it('置く手は中央をのぞく空きのすべて、動かす手は自分の駒の縦横の隣の空きだけ。続けるときは取れる手だけ', () => {
        const b = Int8Array.from(boardOf({ a5: 1, e1: 2 }));
        const out = new Int32Array(64);
        expect(generate(b, Int8Array.from([0, 2, 2]), 1, out)).toBe(CELLS - 3);
        expect(out[0] >> 5).toBe(PLACE);
        for (let i = 0; i < CELLS - 3; i++) expect(out[i] & 31).not.toBe(CENTER);
        const m = generate(b, Int8Array.from([0, 0, 0]), 1, out);
        expect(m).toBe(2);
        expect([...out.subarray(0, m)].every(code => (code >> 5) === ptOf('a5'))).toBe(true);
        const c = Int8Array.from(boardOf({ a3: 1, b3: 2, c3: 1, d4: 2, d5: 1, e1: 2 }));
        const k = generate(c, Int8Array.from([0, 0, 0]), 1, out, ptOf('c3'));
        expect([...out.subarray(0, k)]).toEqual([(ptOf('c3') << 5) | ptOf('d3')]);
    });

    it('点は、駒の数の差が大きく、手番で符号が変わる', () => {
        const b = Int8Array.from(boardOf({ b3: 1, c3: 1, d3: 1, a1: 2, e1: 2 }));
        const h = Int8Array.from([0, 0, 0]);
        expect(evaluate(b, h, 1)).toBeGreaterThan(0);
        expect(evaluate(b, h, 2)).toBeLessThan(0);
        expect(WIN).toBeGreaterThan(10000);
    });
});

describe('勝てる手・取れる手', () => {
    it('1手で相手の駒を全部取れるなら、どの強さでもその手を指す', () => {
        const game = setPosition(newGame([true, false]), { a3: 1, b3: 2, c2: 1 });
        const view = createGameView(game, 0);
        CPU_LEVELS.forEach(level => {
            for (let ply = 0; ply < 6; ply++) {
                const v = { ...view, ply: ply * 5 };
                expect(decide(v, level), `${level} ${ply}`).toEqual({ type: 'move', from: ptOf('c2'), to: ptOf('c3') });
            }
        });
    });

    it('置く段階では、中央に置かない', () => {
        const game = newGame([true, true]);
        CPU_LEVELS.forEach(level => {
            for (let ply = 0; ply < 5; ply++) {
                const command = decide({ ...createGameView(game, 0), ply }, level);
                expect(command.type).toBe('place');
                expect(command.pt).not.toBe(CENTER);
            }
        });
    });

    it('続けて動かすときは、その駒の取れる手を指す（どの強さでも）', () => {
        const game = setPosition(newGame([true, false]), { a3: 1, b3: 2, c2: 1, d4: 2, d5: 1, e1: 2, a1: 1 });
        game.applyCommand(0, { type: 'move', from: ptOf('c2'), to: ptOf('c3') });
        const view = createGameView(game, 0);
        CPU_LEVELS.forEach(level => expect(decide(view, level), level).toEqual({ type: 'move', from: ptOf('c3'), to: ptOf('d3') }));
    });

    it('取れる手の点は、取らない手より高い（ふつう・つよい）', () => {
        const game = setPosition(newGame([true, false]), { a3: 1, b3: 2, c2: 1, e5: 1, d1: 2, e1: 2 });
        const view = createGameView(game, 0);
        ['normal', 'strong'].forEach(level => {
            const { scored } = think(view, level);
            const best = scored.reduce((x, y) => (y.score > x.score ? y : x));
            expect(best.code, level).toBe((ptOf('c2') << 5) | ptOf('c3'));
        });
    });

});

describe('動かせないとき', () => {
    it('取り除く手を指す。取り除ける駒のどれか（どの強さでも）', () => {
        const game = setPosition(newGame([true, true]), { b5: 1, a3: 1, e1: 1, a5: 2 });
        game.applyCommand(0, { type: 'move', from: ptOf('a3'), to: ptOf('a4') });
        const view = createGameView(game, 1);
        expect(view.step).toBe('remove');
        CPU_LEVELS.forEach(level => {
            const command = decide(view, level);
            expect(command.type, level).toBe('remove');
            expect(view.legal.remove.map(m => m.pt), level).toContain(command.pt);
        });
    });

    it('読みの部品：動かせる駒がない側の手は、取り除く手。打って戻すと、盤がもとに戻る', () => {
        const b = Int8Array.from(boardOf({ a5: 2, b5: 1, a4: 1, e1: 1 }));
        const h = Int8Array.from([0, 0, 0]);
        const out = new Int32Array(64);
        const n = generate(b, h, 2, out);
        expect(n).toBe(2);
        const before = [...b].join();
        for (let i = 0; i < n; i++) {
            expect(out[i] >> 5).toBe(REMOVE);
            const mask = apply(b, h, 2, out[i]);
            expect(mask).toBe(1 << (out[i] & 31));
            undo(b, h, 2, out[i], mask);
        }
        expect([...b].join()).toBe(before);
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
        const over = setPosition(newGame([true, true]), { a3: 1, b3: 2, c2: 1 });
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
        expect(positionOf(createGameView(game, 0))).toMatchObject({ hand: [12, 12], color: 1, chain: -1 });
    });

    it('読む局面の数を、強さごとに上限で打ち切る（時間は使わない）', () => {
        const view = createGameView(setPosition(newGame([true, true]), { a5: 1, d4: 2, e1: 1, b4: 2, c2: 1, d2: 2, b2: 1, e4: 2 }), 0);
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

    it('つよいは、ふつうに勝ち越さないことはない（小さな試合数・シード固定）', () => {
        const r = runMatches({ games: 4, a: 'strong', b: 'normal' });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThanOrEqual(r.winsB);
    }, 120000);
});

describe('ふつうの見落とし', () => {
    it('ふつうは、ときどき読みが指さない手を指す（見落とし）', () => {
        // 黒も白も、すぐには取れない形
        const view = createGameView(setPosition(newGame([true, false]), { a1: 1, c1: 1, e2: 1, a5: 2, c5: 2, e4: 2 }), 0);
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
        expect(missed).toBeLessThan(160);
    });
});
