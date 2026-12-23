import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, normalizeLevel, CPU_LEVELS, LEVELS } from '../public/js/cpu-player.js';
import { analyze, WIN } from '../public/js/engine.js';
import { FIRST, SECOND, DEN, RAT, CAT, DOG, WOLF, LEOPARD, LION, ELEPHANT, startBoard, legalMoves, generateMoves } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { boardOf, sq, gameWith } from './helpers.js';

const viewOf = (board, current, extra = {}) => createGameView(gameWith(board, { current, ...extra }), current);

describe('強さの名前', () => {
    it('3段階で、旧い id と知らない id は読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['expert', 'hard', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect([undefined, null, 'practice', 'x'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal']);
        expect(Object.keys(LEVELS)).toEqual(CPU_LEVELS);
    });
});

describe('CPU どうしの試合', () => {
    it('どの強さの組み合わせでも、先手・後手を替えて、最後まで止まらずに終わる', () => {
        const cases = [
            ['easy', 'easy', true, 1], ['easy', 'easy', false, 2], ['normal', 'normal', true, 3], ['normal', 'normal', false, 4],
            ['strong', 'easy', true, 5], ['easy', 'strong', false, 6], ['strong', 'strong', true, 7]
        ];
        cases.forEach(([a, b, aFirst, seed]) => {
            const { game } = playMatch({ a, b, aFirst, seed });
            expect(game.isOver(), `${a} ${b} ${aFirst} ${seed}`).toBe(true);
        });
    }, 240000);

    it('ふつうはやさしいに、つよいはふつうに、先手・後手を替えて勝ち越す（シード付きの小さな試合）', () => {
        const a = runMatches({ games: 6, a: 'normal', b: 'easy' });
        expect(a.stuck).toBe(0);
        expect(a.winsA).toBeGreaterThanOrEqual(5);
        const b = runMatches({ games: 6, a: 'strong', b: 'normal' });
        expect(b.stuck).toBe(0);
        expect(b.winsA).toBeGreaterThanOrEqual(4);
        expect(b.asFirst.winsA).toBeGreaterThanOrEqual(1);
        expect(b.asSecond.winsA).toBeGreaterThanOrEqual(1);
    }, 300000);
});

describe('手の選び方', () => {
    it('どの強さも、1手で相手の巣に入れるなら入る', () => {
        const board = boardOf([[1, 3, 1, CAT], [8, 0, 1, DOG], [2, 6, 2, LION]]);
        for (const level of CPU_LEVELS) {
            expect(chooseMove(viewOf(board, 0), level), level).toEqual({ from: sq([1, 3]), to: DEN[2] });
        }
    });

    it('どの強さも、1手で相手の駒をすべて取れるなら取る', () => {
        const board = boardOf([[2, 0, 1, LION], [2, 1, 2, DOG], [8, 6, 1, CAT]]);
        for (const level of CPU_LEVELS) {
            expect(chooseMove(viewOf(board, 0), level), level).toEqual({ from: sq([2, 0]), to: sq([2, 1]) });
        }
    });

    it('ふつう・つよいは、取り返されない形で駒を取れる手があれば取る', () => {
        const board = boardOf([[2, 0, 1, LION], [2, 1, 2, WOLF], [8, 6, 1, CAT], [0, 6, 2, CAT]]);
        for (const level of ['normal', 'strong']) {
            expect(chooseMove(viewOf(board, 0), level, { slip: false }), level).toEqual({ from: sq([2, 0]), to: sq([2, 1]) });
        }
    });

    it('ふつうは、ときどき読まずに指す（見落とし）。1手で勝てるなら必ず勝つ', () => {
        const capture = viewOf(boardOf([[2, 0, 1, LION], [2, 1, 2, WOLF], [8, 6, 1, CAT], [0, 6, 2, CAT]]), 0);
        const den = viewOf(boardOf([[1, 3, 1, CAT], [8, 0, 1, DOG], [2, 6, 2, LION]]), 0);
        let missed = 0;
        for (let ply = 0; ply < 60; ply++) {
            const move = chooseMove({ ...capture, ply }, 'normal');
            if (move.from !== sq([2, 0]) || move.to !== sq([2, 1])) missed++;
            expect(chooseMove({ ...den, ply }, 'normal'), `${ply}`).toEqual({ from: sq([1, 3]), to: DEN[2] });
        }
        expect(missed).toBeGreaterThan(5);
        expect(missed).toBeLessThan(40);
    });

    it('つよいは、自分の駒を相手に取られる場所へ動かさない', () => {
        // 先手のネコ (2,4) の前 (1,4) へ進むと、後手のイヌ (0,4)…は罠の外なので取られる。横へ逃げる手を選ぶ
        const board = boardOf([[2, 4, 1, CAT], [1, 3, 2, DOG], [8, 0, 1, DOG]]);
        const move = chooseMove(viewOf(board, 0), 'strong');
        const after = [...board];
        after[move.from] = 0;
        after[move.to] = board[move.from];
        const next = legalMoves(after, SECOND);
        // 取られる手があるなら、元から取られていた（動かさなくても取られる）場合だけ
        const lost = next.some(m => m.capture === CAT);
        const stay = legalMoves(board, SECOND).some(m => m.capture === CAT);
        expect(lost && !stay).toBe(false);
    });

    it('やさしいも、必ず動かせる手を返す（局面を変えながら30回）', () => {
        const game = gameWith(startBoard());
        for (let i = 0; i < 30 && !game.isOver(); i++) {
            const view = createGameView(game, game.current);
            const c = decide(view, 'easy');
            expect(view.moves.some(m => m.from === c.from && m.to === c.to)).toBe(true);
            game.applyCommand(game.current, c);
        }
    });

    it('同じ局面なら同じ手（時間にも乱数にも依存しない）', () => {
        const view = viewOf(startBoard(), 0);
        for (const level of CPU_LEVELS) expect(chooseMove(view, level)).toEqual(chooseMove(view, level));
    });
});

describe('評価と読み', () => {
    it('始めの局面で、どちらの陣営も、動かせる手すべてに点が付く', () => {
        for (const side of [FIRST, SECOND]) {
            const { scored } = analyze(startBoard(), side, { depth: 2 });
            expect(scored.length).toBe(legalMoves(startBoard(), side).length);
        }
    });

    it('エンジンの手の生成は、ルールの手と同じ（無作為な局面で 200 手分）', () => {
        const game = gameWith(startBoard());
        const out = new Int32Array(512);
        for (let i = 0; i < 200 && !game.isOver(); i++) {
            const side = game.seatSide(game.current);
            const n = generateMoves(Int8Array.from(game.board), side, out);
            const set = new Set(Array.from(out.subarray(0, n)));
            const rule = game.moves().map(m => (m.from << 6) | m.to);
            expect([...set].sort()).toEqual([...new Set(rule)].sort());
            const m = game.moves()[(i * 7) % game.moves().length];
            game.applyCommand(game.current, { type: 'move', from: m.from, to: m.to });
        }
    });

    it('勝つ手の点は勝ちの点。同じ局面なら同じ結果で、節の数の上限があっても決まった結果になる', () => {
        const board = boardOf([[1, 3, 1, CAT], [8, 0, 1, DOG], [2, 6, 2, LION]]);
        const a = analyze(board, FIRST, { depth: 3 });
        const best = a.scored.reduce((x, y) => (y.score > x.score ? y : x));
        expect(best).toMatchObject({ from: sq([1, 3]), to: DEN[2], score: WIN });
        const limited = analyze(startBoard(), FIRST, { depth: 6, exact: false, nodeLimit: 3000 });
        expect(limited).toEqual(analyze(startBoard(), FIRST, { depth: 6, exact: false, nodeLimit: 3000 }));
        expect(limited.nodes).toBeLessThan(20000);
    });

    it('相手に巣へ入られる局面は、防がない手を大きく不利と読む', () => {
        // 後手のイヌ (1,3) は、次に先手の巣…ではなく後手から見た相手の巣 (8,3) へは遠い。近い形：後手の駒が (7,3) にいる
        const board = boardOf([[8, 0, 1, CAT], [7, 3, 2, DOG], [0, 6, 1, ELEPHANT]]);
        const { scored } = analyze(board, FIRST, { depth: 3 });
        const idle = scored.find(m => m.from === sq([8, 0]) && m.to === sq([7, 0]));
        expect(idle.score).toBeLessThan(-WIN / 2);
    });
});
