import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { decide, think, runCpuStep, normalizeLevel, CPU_LEVELS, LEVELS, positionOf } from '../public/js/cpu-player.js';
import { analyze, generate, applied, decode, evaluate, solved, resultOf, WIN } from '../public/js/engine.js';
import { ptOf, CENTER, initialBoard } from '../public/js/rules.js';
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

describe('完全に読む', () => {
    it('起こりうる局面は 1180 通り。はじめの局面は引き分け（どちらも負けを避けられる）', () => {
        expect(solved().size).toBe(1180);
        expect(resultOf(initialBoard(), 1)).toMatchObject({ v: 0 });
    });

    it('動かせない局面は負け（0手）。その1手前は勝ち（1手）', () => {
        const stuck = boardOf({ 1: 1, 2: 1, 4: 1, 中: 1, 5: 2, 6: 2, 7: 2, 8: 2 });
        expect(resultOf(stuck, 2)).toEqual({ v: -1, d: 0 });
        // 1手前（勝ち・1手）の局面もある。起こりえない局面は、表にない
        expect([...solved().values()].some(r => r.v === 1 && r.d === 1)).toBe(true);
        expect(resultOf(boardOf({ 1: 1, 3: 1, 4: 1, 中: 1, 5: 2, 6: 2, 7: 2, 8: 2 }), 1)).toBeNull();
    });

    it('勝ちの局面（1手で相手を動けなくできる）では、その手を選ぶ', () => {
        const before = boardOf({ 1: 1, 3: 1, 4: 1, 中: 1, 5: 2, 6: 2, 7: 2, 8: 2 });
        const { scored } = analyze({ board: before, color: 1 }, { exact: true });
        const best = scored.reduce((x, y) => (y.score > x.score ? y : x));
        expect(decode(best.code)).toEqual({ from: ptOf('3'), to: ptOf('2') });
        expect(best.score).toBe(WIN - 1);
    });

    it('どの局面でも、勝ちを逃さず、負けを選ばない（引き分けの局面から負ける手は指さない）', () => {
        for (const [key, r] of solved()) {
            const color = Number(key.at(-1));
            const board = key.slice(0, -1).split('').map(Number);
            const { scored } = analyze({ board, color }, { exact: true });
            if (!scored.length) continue;
            const best = Math.max(...scored.map(x => x.score));
            const chosen = scored.filter(x => x.score === best);
            const kid = (x) => resultOf(applied(board, color, x.code), 3 - color).v;
            if (r.v === 1) chosen.forEach(x => expect(kid(x)).toBe(-1));
            if (r.v === 0) chosen.forEach(x => expect(kid(x)).toBe(0));
        }
    });
});

describe('浅く読む', () => {
    it('手を作ると、盤が変わらずに新しい盤が返る。点は手番で符号が変わる', () => {
        const b = initialBoard();
        const list = generate(b, 1);
        expect(list).toHaveLength(2);
        const next = applied(b, 1, list[0]);
        expect(next).not.toEqual(b);
        expect(b).toEqual(initialBoard());
        expect(next.filter(s => s === 1)).toHaveLength(4);
        expect(evaluate(next, 1)).toBe(-evaluate(next, 2));
    });

    it('読む局面の数を、強さごとに上限で打ち切る（時間は使わない）', () => {
        const view = createGameView(newGame([true, true]), 0);
        const r = analyze(positionOf(view), { depth: 2, maxDepth: 8, nodeLimit: 300 });
        expect(r.depth).toBeGreaterThanOrEqual(2);
        expect(r.depth).toBeLessThanOrEqual(8);
        expect(r.scored.length).toBeGreaterThan(0);
    });
});

describe('勝てる手・負けない手', () => {
    it('1手で相手を動けなくして勝てるなら、どの強さでもその手を指す', () => {
        const game = setPosition(newGame([true, false]), { 1: 1, 3: 1, 4: 1, 中: 1, 5: 2, 6: 2, 7: 2, 8: 2 });
        const view = createGameView(game, 0);
        CPU_LEVELS.forEach(level => {
            for (let ply = 0; ply < 6; ply++) {
                expect(decide({ ...view, ply: ply * 5 }, level), `${level} ${ply}`).toEqual({ type: 'move', from: ptOf('3'), to: ptOf('2') });
            }
        });
    });

    it('すぐ負ける手を避ける（ふつう・つよい）', () => {
        // 白の駒は 1・2・3・中央。どの手を指しても、すぐ負けにならない手を選ぶ
        const game = setPosition(newGame([true, false]), { 1: 1, 2: 1, 3: 1, 中: 1, 5: 2, 6: 2, 7: 2, 8: 2 });
        const view = createGameView(game, 0);
        ['normal', 'strong'].forEach(level => {
            const command = decide(view, level);
            const next = applied(game.board, 1, (command.from << 4) | command.to);
            expect(resultOf(next, 2)?.v).not.toBe(1);
        });
    });

    it('勝つ手の点は、負けを避ける手より高い', () => {
        const game = setPosition(newGame([true, false]), { 1: 1, 3: 1, 4: 1, 中: 1, 5: 2, 6: 2, 7: 2, 8: 2 });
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
        const over = setPosition(newGame([true, true]), { 1: 1, 3: 1, 4: 1, 中: 1, 5: 2, 6: 2, 7: 2, 8: 2 });
        runCpuStep(over);
        expect(over.isOver()).toBe(true);
        expect(over.winner).toBe(0);
        expect(runCpuStep(over)).toBe(false);
    });

    it('同じ局面なら同じ手を打つ（乱数はビューから作る）', () => {
        const game = newGame([true, true]);
        ['easy', 'normal', 'strong'].forEach(level => {
            expect(decide(createGameView(game, 0), level)).toEqual(decide(createGameView(game, 0), level));
        });
        expect(positionOf(createGameView(game, 0))).toMatchObject({ color: 1 });
        expect(positionOf(createGameView(new Game(players([true, true]), { firstSeat: 1 }), 0)).color).toBe(1);
    });

    it('決まった局面が盤にない（読みが答えない）ときも、合法手を返す', () => {
        const game = setPosition(newGame([true, false]), { 1: 1, 4: 1, 6: 2, 中: 2 });
        const view = createGameView(game, 0);
        CPU_LEVELS.forEach(level => {
            const command = decide(view, level);
            expect(view.legal.moves.some(m => m.from === command.from && m.to === command.to), level).toBe(true);
        });
    });
});

describe('強さの差', () => {
    it('ふつうは、やさしいに勝ち越す（小さな試合数・シード固定）', () => {
        const r = runMatches({ games: 16, a: 'normal', b: 'easy', opening: 6 });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThan(r.winsB);
    });

    it('つよいは、ふつうに勝ち越す（負けない）（小さな試合数・シード固定）', () => {
        const r = runMatches({ games: 16, a: 'strong', b: 'normal', opening: 6 });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThan(r.winsB);
        expect(r.winsB).toBe(0);
    });

    it('つよいは、やさしいに負けない', () => {
        const r = runMatches({ games: 12, a: 'strong', b: 'easy', opening: 6 });
        expect(r.winsB).toBe(0);
        expect(r.winsA).toBeGreaterThan(0);
    });
});
