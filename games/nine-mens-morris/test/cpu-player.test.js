import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { decide, think, runCpuStep, normalizeLevel, CPU_LEVELS, LEVELS, positionOf } from '../public/js/cpu-player.js';
import { analyze, generate, apply, undo, evaluate, removables, WIN } from '../public/js/engine.js';
import { ptOf } from '../public/js/rules.js';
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
    it('手を作って戻すと、盤と手持ちがもとに戻る（ミルで取る手も）', () => {
        const b = Int8Array.from(boardOf({ a7: 1, d7: 1, a1: 2, g1: 2, b4: 2, f2: 2 }));
        const h = Int8Array.from([0, 3, 4]);
        const before = [...b, ...h].join();
        const out = new Int32Array(1024);
        const n = generate(b, h, 1, out);
        // 置く手は空き点の数だけ。g7 に置くとミルで、取れる駒の数だけ手が増える
        const empties = 24 - 6;
        expect(n).toBe(empties - 1 + 4);
        for (let i = 0; i < n; i++) {
            apply(b, h, 1, out[i]);
            undo(b, h, 1, out[i]);
        }
        expect([...b, ...h].join()).toBe(before);
    });

    it('取れる駒は、ミルの外の駒。すべてミルの中ならどれでも', () => {
        const b = Int8Array.from(boardOf({ a1: 2, d1: 2, g1: 2, b4: 2 }));
        expect(removables(b, 2)).toEqual([ptOf('b4')]);
        b[ptOf('b4')] = 0;
        expect(removables(b, 2)).toHaveLength(3);
    });

    it('駒の数の差が点になり、勝ちは WIN の大きさ', () => {
        const b = Int8Array.from(boardOf({ a7: 1, d7: 1, g4: 1, a1: 2, g1: 2 }));
        expect(evaluate(b, Int8Array.from([0, 0, 0]), 1)).toBeGreaterThan(0);
        expect(evaluate(b, Int8Array.from([0, 0, 0]), 2)).toBeLessThan(0);
        expect(WIN).toBeGreaterThan(10000);
    });
});

describe('ミルを作る・取る', () => {
    const millPosition = () => setPosition(newGame([true, false]), { a7: 1, d7: 1, a1: 2, g1: 2, b4: 2, f2: 2 }, { hand: [5, 3] });

    // つよいは、二重の脅しを作ってから取るような、もっとよい手を読むことがあるので、ここでは数えない
    it('やさしい・ふつうは、ミルが作れる手があれば作る', () => {
        ['easy', 'normal'].forEach(level => {
            for (let ply = 1; ply <= 6; ply++) {
                const game = millPosition();
                game.players[0].cpuLevel = level;
                game.ply = ply * 7;
                const command = decide(createGameView(game, 0), level);
                expect(command, `${level} ${ply}`).toEqual({ type: 'place', pt: ptOf('g7') });
            }
        });
    });

    it('ミルができたら、取る駒を1つ選ぶ（ミルの中の駒は選ばない）', () => {
        const game = setPosition(newGame([true, false]), { a7: 1, d7: 1, a1: 2, d1: 2, g1: 2, b4: 2 }, { hand: [5, 3] });
        game.applyCommand(0, { type: 'place', pt: ptOf('g7') });
        CPU_LEVELS.forEach(level => {
            game.players[0].cpuLevel = level;
            expect(decide(createGameView(game, 0), level)).toEqual({ type: 'remove', pt: ptOf('b4') });
        });
    });

    it('取れば勝てる手を選ぶ（相手の駒が2つになる。ふつう・つよい）', () => {
        const game = setPosition(newGame([true, false]), { a7: 1, d7: 1, a1: 2, g1: 2, b4: 2 }, { hand: [5, 0] });
        const view = createGameView(game, 0);
        const { scored } = think(view, 'normal');
        const best = scored.reduce((x, y) => (y.score > x.score ? y : x));
        expect(best.score).toBeGreaterThan(WIN / 2);
        ['normal', 'strong'].forEach(level => expect(decide(view, level)).toEqual({ type: 'place', pt: ptOf('g7') }));
    });

    it('相手のミルを、あと1手のところで止める（つよいは必ず、ふつうはたいてい）', () => {
        // 黒の下の辺 a1・d1 は、g1 に置くとミルになる
        const game = setPosition(newGame([true, false]), { a7: 1, g4: 1, d6: 1, a1: 2, d1: 2, f2: 2 }, { hand: [6, 4] });
        const view = createGameView(game, 0);
        expect(decide(view, 'strong')).toEqual({ type: 'place', pt: ptOf('g1') });
        const blocked = Array.from({ length: 200 }, (_, ply) => decide({ ...view, ply }, 'normal')).filter(c => c.pt === ptOf('g1')).length;
        expect(blocked).toBeGreaterThan(110);
        expect(blocked).toBeLessThan(200);
    });
});

describe('どの局面でも合法手を返す', () => {
    it('どの強さの組み合わせでも、最後まで止まらずに終わる（引き分けを含む）', () => {
        const pairs = [
            ...Array.from({ length: 4 }, (_, i) => [['easy', 'easy'], i]),
            ...Array.from({ length: 3 }, (_, i) => [['normal', 'normal'], i]),
            [['strong', 'easy'], 1], [['easy', 'strong'], 2], [['strong', 'normal'], 3]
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
        const over = setPosition(newGame([true, true]), { a7: 1, d7: 1, a1: 2, g1: 2, b4: 2 }, { hand: [7, 0] });
        over.players.forEach(p => { p.isCPU = true; });
        over.applyCommand(0, { type: 'place', pt: ptOf('g7') });
        runCpuStep(over);
        expect(over.isOver()).toBe(true);
        expect(runCpuStep(over)).toBe(false);
    });

    it('同じ局面なら同じ手を打つ（乱数はビューから作る）', () => {
        const game = newGame([true, true]);
        const a = decide(createGameView(game, 0), 'easy');
        const b = decide(createGameView(game, 0), 'easy');
        expect(a).toEqual(b);
        expect(positionOf(createGameView(game, 0))).toMatchObject({ hand: [9, 9], color: 1, pending: false });
    });

    it('読む局面の数を、強さごとに上限で打ち切る（時間は使わない）', () => {
        const view = createGameView(setPosition(newGame([true, true]), { a7: 1, d7: 2, g1: 1, b6: 2 }, { hand: [7, 7] }), 0);
        const r = analyze(positionOf(view), { depth: 2, maxDepth: 6, nodeLimit: 3000 });
        expect(r.depth).toBeGreaterThanOrEqual(2);
        expect(r.depth).toBeLessThanOrEqual(6);
        expect(r.scored.length).toBeGreaterThan(0);
    });
});

describe('強さの差', () => {
    it('ふつうは、やさしいに勝ち越す（小さな試合数・シード固定）', () => {
        const r = runMatches({ games: 20, a: 'normal', b: 'easy' });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThan(r.winsB);
        expect(r.winsA).toBeGreaterThanOrEqual(14);
    });

    it('つよいは、ふつうに勝ち越す（小さな試合数・シード固定）', () => {
        const r = runMatches({ games: 4, a: 'strong', b: 'normal' });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThan(r.winsB);
    });
});
