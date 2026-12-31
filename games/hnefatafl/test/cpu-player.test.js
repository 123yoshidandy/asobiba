import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, normalizeLevel, CPU_LEVELS, LEVELS } from '../public/js/cpu-player.js';
import { analyze, WIN, toBoard } from '../public/js/engine.js';
import { ATK, DEF, startBoard, cornersOf } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { boardOf, sq, gameWith } from './helpers.js';
import { createHash } from 'node:crypto';

const viewOf = (board, size, current) => createGameView(gameWith(board, { size, current }), current);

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
    it('どの強さの組み合わせでも、陣営を替えて、11×11・9×9 とも、最後まで止まらずに終わる', () => {
        const cases = [
            ['easy', 'easy', true, 1, 11], ['easy', 'easy', false, 2, 9], ['normal', 'normal', true, 3, 11], ['normal', 'normal', false, 4, 9],
            ['strong', 'easy', true, 5, 9], ['easy', 'strong', false, 6, 9]
        ];
        cases.forEach(([a, b, aAttacks, seed, size]) => {
            const { game } = playMatch({ a, b, aAttacks, seed, size });
            expect(game.isOver(), `${a} ${b} ${aAttacks} ${seed} ${size}`).toBe(true);
        });
    }, 180000);
});

describe('手の選び方', () => {
    it('どの強さも、王が1手で角に着けるなら着く（守り手）', () => {
        const board = boardOf(11, [[5, 2], [8, 8], [0, 3]], [[6, 6]], [0, 7]);
        for (const level of CPU_LEVELS) {
            expect(chooseMove(viewOf(board, 11, 1), level), level).toEqual({ from: sq([0, 7]), to: sq([0, 10]) });
        }
    });

    it('どの強さも、1手で王を囲んで取れるなら取る（攻め手）', () => {
        const board = boardOf(11, [[2, 4], [3, 3], [3, 5], [7, 4]], [[9, 9]], [3, 4]);
        for (const level of CPU_LEVELS) {
            expect(chooseMove(viewOf(board, 11, 0), level), level).toEqual({ from: sq([7, 4]), to: sq([4, 4]) });
        }
    });

    it('王が1手で角に着ける道がひらいたとき、攻め手はその道をふさぐ（ふつう・つよい）', () => {
        // 王 (0,6) が右の角 (0,10) へ向かえる。攻め手 (6,8) は (0,8) に入ってふさげる。ほかの手ではふさげない
        const board = boardOf(11, [[6, 8], [10, 2]], [[8, 5]], [0, 6]);
        for (const level of ['normal', 'strong']) {
            const move = chooseMove(viewOf(board, 11, 0), level);
            expect(move, level).toEqual({ from: sq([6, 8]), to: sq([0, 8]) });
        }
    });

    it('王が二股をかけられるときは、つよいは守り手として二股をかける', () => {
        // 王 (4,5) が上の辺 (0,5) に出ると、両側の角へ空く。ほかに攻め手 (8,2)
        const board = boardOf(11, [[8, 2]], [[9, 9]], [4, 5]);
        const move = chooseMove(viewOf(board, 11, 1), 'strong');
        expect(move).toEqual({ from: sq([4, 5]), to: sq([0, 5]) });
    });

    it('やさしいも、必ず動かせる手を返す（局面を変えながら30回）', () => {
        const game = gameWith(startBoard(11), { size: 11 });
        for (let i = 0; i < 30 && !game.isOver(); i++) {
            const view = createGameView(game, game.current);
            const c = decide(view, 'easy');
            expect(view.moves.some(m => m.from === c.from && m.to === c.to)).toBe(true);
            game.applyCommand(game.current, c);
        }
    });

    it('同じ局面なら同じ手（時間にも乱数にも依存しない）', () => {
        const view = viewOf(startBoard(11), 11, 0);
        for (const level of CPU_LEVELS) expect(chooseMove(view, level)).toEqual(chooseMove(view, level));
    });
});

describe('評価と読み', () => {
    it('始めの局面は、守り手の駒が多い分だけ守り手有利でなく、角の守りが空の攻め手は読みの対象になる（手が必ず出る）', () => {
        for (const n of [9, 11]) {
            for (const side of [ATK, DEF]) {
                const { scored } = analyze(startBoard(n), n, side, { depth: 2 });
                expect(scored.length).toBeGreaterThan(0);
            }
        }
    });

    it('王を角に着ける手の点は勝ちの点。同じ局面なら同じ結果で、節の数の上限があっても決まった結果になる', () => {
        const board = boardOf(11, [[5, 2], [0, 3]], [[6, 6]], [0, 7]);
        const a = analyze(board, 11, DEF, { depth: 3 });
        expect(a.scored[0]).toMatchObject({ from: sq([0, 7]), to: sq([0, 10]), score: WIN });
        const limited = analyze(startBoard(11), 11, ATK, { depth: 6, exact: false, nodeLimit: 3000 });
        expect(limited).toEqual(analyze(startBoard(11), 11, ATK, { depth: 6, exact: false, nodeLimit: 3000 }));
        expect(limited.nodes).toBeLessThan(20000);
    });

    it('王が両側の角へ空いた辺にいる局面は、攻め手の番でも守り手の勝ち（ふさげるのは片側だけ）', () => {
        const board = boardOf(11, [[5, 1], [5, 9]], [], [0, 5]);
        const { scored } = analyze(board, 11, ATK, { depth: 2 });
        expect(Math.max(...scored.map(s => s.score))).toBeLessThan(-WIN / 2);
        expect(cornersOf(11)).toHaveLength(4);
        expect(toBoard(board)).toHaveLength(121);
    });
});

describe('読みの結果の固定', () => {
    it('決まった局面の手の並び・点・節の数が変わらない（計算を速くしても同じ）', () => {
        const hash = createHash('sha1');
        for (const [size, unarmed] of [[11, false], [9, false], [7, false], [11, true]]) {
            const game = new Game([{ name: 'A', isCPU: false }, { name: 'B', isCPU: false }], { size, unarmed });
            for (let ply = 0; ply < 40 && !game.isOver(); ply++) {
                const side = 1 + (ply % 2);
                const { scored } = analyze(game.board, size, side, { depth: 4, exact: false, nodeLimit: 3000, unarmed });
                if (ply % 8 === 0) hash.update(JSON.stringify([scored, analyze(game.board, size, side, { depth: 2, unarmed })]));
                const move = scored[(ply * 7) % scored.length];
                hash.update(JSON.stringify(move));
                game.applyCommand(game.current, { type: 'move', from: move.from, to: move.to });
            }
        }
        expect(hash.digest('hex')).toBe('60fac11bde29b75841a756428d2ec2d6603dec0a');
    });
});
