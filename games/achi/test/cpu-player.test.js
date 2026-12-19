import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { decide, think, runCpuStep, normalizeLevel, CPU_LEVELS, LEVELS, positionOf } from '../public/js/cpu-player.js';
import { analyze, generate, applied, decode, code, isPlace, evaluate, solved, resultOf, PLACE, WIN } from '../public/js/engine.js';
import { ptOf, initialBoard } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { newGame, setPosition, placeAll, players, boardOf } from './helpers.js';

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
    it('起こりうる局面は 5716 通り。はじめの局面は先手の勝ち（11手で決まる）。引き分けの局面はない', () => {
        expect(solved().size).toBe(5716);
        expect(resultOf(initialBoard(), 1)).toEqual({ v: 1, d: 11 });
        expect([...solved().values()].some(r => r.v === 0)).toBe(false);
    });

    it('先手の最初の1手は、中央（5）だけが勝ち。ほかの8点は負け。中央のあとは、後手のどの応手にも先手の勝ちがある', () => {
        const first = [...Array(9).keys()].map(pt => {
            const board = initialBoard();
            board[pt] = 1;
            return { pt, r: resultOf(board, 2) };
        });
        // 後手の番の局面の結果：後手から見て負け（v = -1）なら先手の勝ち
        expect(first.filter(({ r }) => r.v === -1).map(({ pt }) => pt)).toEqual([4]);
        expect(first.filter(({ r }) => r.v === 1)).toHaveLength(8);
        const afterCenter = initialBoard();
        afterCenter[4] = 1;
        const replies = generate(afterCenter, 2).map(c => resultOf(applied(afterCenter, 2, c), 1));
        expect(replies).toHaveLength(8);
        expect(replies.every(r => r.v === 1)).toBe(true);
    });

    it('3つ並べられた局面は負け（0手）。その1手前は勝ち（1手）', () => {
        const lost = boardOf({ 1: 1, 2: 1, 3: 1, 4: 2, 5: 2 });
        expect(resultOf(lost, 2)).toEqual({ v: -1, d: 0 });
        expect([...solved().values()].some(r => r.v === 1 && r.d === 1)).toBe(true);
    });

    it('勝ちの局面（1手で3つ並べられる）では、その手を選ぶ。置く手の符号は from が PLACE', () => {
        const before = boardOf({ 1: 1, 2: 1, 4: 2, 5: 2 });
        const { scored } = analyze({ board: before, color: 1 }, { exact: true });
        const best = scored.reduce((x, y) => (y.score > x.score ? y : x));
        expect(isPlace(best.code)).toBe(true);
        expect(decode(best.code)).toEqual({ from: PLACE, to: ptOf('3') });
        expect(best.score).toBe(WIN - 1);
        expect(code(PLACE, 3)).toBe(0x93);
    });

    it('相手が次に3つ並べる局面では、その点をふさぐ（負けない手を選ぶ）', () => {
        const before = boardOf({ 1: 2, 2: 2, 5: 1, 9: 1 });
        const { scored } = analyze({ board: before, color: 1 }, { exact: true });
        const best = scored.reduce((x, y) => (y.score > x.score ? y : x));
        expect(decode(best.code).to).toBe(ptOf('3'));
    });

    it('どの局面でも、勝ちを逃さず、勝てない局面では最後まで粘る（負ける手の中で最も長い手）', () => {
        for (const [key, r] of solved()) {
            const color = Number(key.at(-1));
            const board = key.slice(0, -1).split('').map(Number);
            const { scored } = analyze({ board, color }, { exact: true });
            if (!scored.length) continue;
            const best = Math.max(...scored.map(x => x.score));
            const chosen = scored.filter(x => x.score === best);
            const kid = (x) => resultOf(applied(board, color, x.code), 3 - color);
            if (r.v === 1) chosen.forEach(x => expect(kid(x).v).toBe(-1));
            if (r.v === -1) chosen.forEach(x => expect(kid(x).v).toBe(1));
        }
    });
});

describe('浅く読む', () => {
    it('手を作ると、盤が変わらずに新しい盤が返る。点は手番で符号が変わる', () => {
        const b = initialBoard();
        const list = generate(b, 1);
        expect(list).toHaveLength(9);
        const next = applied(b, 1, list[4]);
        expect(next).not.toEqual(b);
        expect(b).toEqual(initialBoard());
        expect(next.filter(s => s === 1)).toHaveLength(1);
        expect(evaluate(next, 1)).toBe(-evaluate(next, 2));
        // 動かす手は、元の点を空ける
        const set = boardOf({ 1: 1, 3: 1, 5: 1, 6: 1, 2: 2, 4: 2, 7: 2, 9: 2 });
        const moved = applied(set, 1, generate(set, 1)[0]);
        expect(moved[ptOf('5')]).toBe(0);
        expect(moved[ptOf('8')]).toBe(1);
    });

    it('どちらかが3つ並べた局面は、終わっているので手がない', () => {
        expect(generate(boardOf({ 1: 1, 2: 1, 3: 1, 4: 2 }), 2)).toEqual([]);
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
    it('1手で3つ並べて勝てるなら、どの強さでもその手を指す', () => {
        const game = setPosition(newGame([true, false]), { 1: 1, 2: 1, 4: 2, 5: 2 });
        const view = createGameView(game, 0);
        CPU_LEVELS.forEach(level => {
            for (let ply = 0; ply < 6; ply++) {
                expect(decide({ ...view, ply: ply * 5 }, level), `${level} ${ply}`).toEqual({ type: 'place', to: ptOf('3') });
            }
        });
    });

    it('相手の次の1手の並びをふさぐ（ふつう・つよい）', () => {
        // 黒が 1・2 を持つ。白は 3 をふさがないと、次に負ける
        const game = setPosition(newGame([true, false]), { 1: 2, 2: 2, 5: 1, 9: 1 });
        const view = createGameView(game, 0);
        // 白 5・9 は斜めの 1・5・9 を黒 1 にふさがれている。白の勝ち手はなく、ふさぐ手が必要
        ['normal', 'strong'].forEach(level => {
            for (let ply = 0; ply < 6; ply++) expect(decide({ ...view, ply: ply * 5 }, level), `${level} ${ply}`).toEqual({ type: 'place', to: ptOf('3') });
        });
    });

    it('勝つ手の点は、負けを避ける手より高い', () => {
        const game = setPosition(newGame([true, false]), { 1: 1, 2: 1, 4: 2, 5: 2 });
        const { scored } = think(createGameView(game, 0), 'normal');
        const best = scored.reduce((x, y) => (y.score > x.score ? y : x));
        expect(best.score).toBeGreaterThan(WIN / 2);
    });

    it('先手のつよいは、どの強さの後手にも負けない（先手必勝を打ち切る）', () => {
        ['easy', 'normal', 'strong'].forEach(level => {
            for (let seed = 0; seed < 5; seed++) {
                const game = new Game([{ name: 'S', isCPU: true, cpuLevel: 'strong' }, { name: 'X', isCPU: true, cpuLevel: level }]);
                // 後手の最初の1手だけ、席ごとに変える（同じ局面では同じ手になるため）
                for (let i = 0; i < 400 && !game.isOver(); i++) {
                    if (i === 1) game.applyCommand(1, { type: 'place', to: [0, 1, 2, 3, 5][seed] });
                    else runCpuStep(game);
                }
                expect(game.isOver()).toBe(true);
                expect(game.winner, `${level} ${seed}`).toBe(0);
            }
        });
    });
});

describe('どの局面でも合法手を返す', () => {
    it('どの強さの組み合わせでも、最後まで止まらずに終わる', () => {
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
        const over = setPosition(newGame([true, true]), { 1: 1, 2: 1, 4: 2, 5: 2 });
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

    it('動かす段階でも、読みが答えを返す。置いた形が表にない（読み切れない）ときも、合法手を返す', () => {
        const settled = placeAll(newGame([true, false]), ['1', '2', '3', '4', '6', '7', '5', '9']);
        const view = createGameView(settled, 0);
        CPU_LEVELS.forEach(level => expect(decide(view, level), level).toEqual({ type: 'move', from: ptOf('5'), to: ptOf('8') }));
        const odd = setPosition(newGame([true, false]), { 1: 1, 5: 1, 6: 2 });
        const oddView = createGameView(odd, 0);
        CPU_LEVELS.forEach(level => {
            const command = decide(oddView, level);
            expect(command.type).toBe('place');
            expect(oddView.legal.places.includes(command.to), level).toBe(true);
        });
    });
});

describe('強さの差', () => {
    it('ふつうは、やさしいに勝ち越す（小さな試合数・シード固定）', () => {
        const r = runMatches({ games: 16, a: 'normal', b: 'easy', opening: 2 });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThan(r.winsB);
    });

    it('つよいは、ふつうに勝ち越す（小さな試合数・シード固定）', () => {
        const r = runMatches({ games: 24, a: 'strong', b: 'normal', opening: 2 });
        expect(r.stuck).toBe(0);
        expect(r.winsA).toBeGreaterThan(r.winsB);
    });

    it('つよいは、やさしいに勝ち越す', () => {
        const r = runMatches({ games: 16, a: 'strong', b: 'easy', opening: 2 });
        expect(r.winsA).toBeGreaterThan(r.winsB);
    });
});
