import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, normalizeLevel, CPU_LEVELS, LEVELS } from '../public/js/cpu-player.js';
import { analyze, WIN } from '../public/js/engine.js';
import { FIRST, SECOND, startBoard } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { boardOf, sq, gameWith } from './helpers.js';

const viewOf = (board, current, extra = {}) => {
    const game = gameWith(board, { current, ...extra });
    if (extra.captured) game.captured = extra.captured;
    return createGameView(game, current);
};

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
    it('どの強さの組み合わせでも、先手・後手を替えて、五枚取り・全取りとも、最後まで止まらずに終わる', () => {
        const cases = [
            ['easy', 'easy', true, 1, 'five'], ['easy', 'easy', false, 2, 'all'], ['normal', 'normal', true, 3, 'five'], ['normal', 'normal', false, 4, 'all'],
            ['strong', 'easy', true, 5, 'five'], ['easy', 'strong', false, 6, 'five']
        ];
        cases.forEach(([a, b, aFirst, seed, rule]) => {
            const { game } = playMatch({ a, b, aFirst, seed, rule });
            expect(game.isOver(), `${a} ${b} ${aFirst} ${seed} ${rule}`).toBe(true);
        });
    }, 240000);

    it('ふつうはやさしいに、つよいはふつうに、先手・後手を替えて勝ち越す', () => {
        const a = runMatches({ games: 6, a: 'normal', b: 'easy' });
        expect(a.stuck).toBe(0);
        expect(a.winsA).toBeGreaterThanOrEqual(5);
        const b = runMatches({ games: 2, a: 'strong', b: 'normal' });
        expect(b.stuck).toBe(0);
        expect(b.winsA).toBe(2);
        expect(b.asFirst.winsA).toBeGreaterThanOrEqual(1);
        expect(b.asSecond.winsA).toBeGreaterThanOrEqual(1);
    }, 300000);
});

describe('手の選び方', () => {
    // 先手が4枚取っていて、(4,0) の後手を (4,2) で挟めば5枚目
    const winning = () => boardOf([[4, 0], [7, 2], [8, 8]], [[4, 1], [0, 0], [0, 5]]);

    it('どの強さも、1手で勝てるなら勝つ（五枚取り）', () => {
        for (const level of CPU_LEVELS) {
            expect(chooseMove(viewOf(winning(), 0, { captured: [4, 0] }), level), level).toEqual({ from: sq([7, 2]), to: sq([4, 2]) });
        }
    });

    it('どの強さも、1手で相手の駒をすべて取れるなら取る（全取り）', () => {
        const board = boardOf([[0, 1], [3, 0], [8, 8]], [[0, 0]]);
        for (const level of CPU_LEVELS) {
            expect(chooseMove(viewOf(board, 0, { rule: 'all' }), level), level).toEqual({ from: sq([3, 0]), to: sq([1, 0]) });
        }
    });

    it('ふつう・つよいは、駒を取れる手があれば取る', () => {
        const board = boardOf([[4, 0], [7, 2], [8, 8]], [[4, 1], [0, 0], [0, 5]]);
        for (const level of ['normal', 'strong']) {
            expect(chooseMove(viewOf(board, 0), level), level).toEqual({ from: sq([7, 2]), to: sq([4, 2]) });
        }
    });

    it('つよいは、取られる場所へ動かさず、取り返される手を避ける', () => {
        // 先手の駒 (4,4) の左 (4,3) は空き。後手の (4,1) が (4,3) に入ると、(4,4) は (4,5) の後手と挟まれる…ので、動かすなら別の手
        const board = boardOf([[4, 4], [8, 0]], [[4, 5], [4, 1], [0, 8]]);
        const move = chooseMove(viewOf(board, 0), 'strong');
        // 動かした先で、次の手に取られないこと
        const after = [...board];
        after[move.from] = 0;
        after[move.to] = FIRST;
        const view = viewOf(after, 1);
        const loses = view.moves.some(m => m.capture > 0);
        expect(loses).toBe(false);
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
    it('始めの局面で、どちらの陣営も手が出る', () => {
        for (const side of [FIRST, SECOND]) {
            const { scored } = analyze(startBoard(), side, 'five', { 1: 0, 2: 0 }, { depth: 2 });
            expect(scored.length).toBe(63);
        }
    });

    it('勝つ手の点は勝ちの点。同じ局面なら同じ結果で、節の数の上限があっても決まった結果になる', () => {
        const a = analyze(winning5(), FIRST, 'five', { 1: 4, 2: 0 }, { depth: 3 });
        const best = a.scored.reduce((x, y) => (y.score > x.score ? y : x));
        expect(best).toMatchObject({ from: sq([7, 2]), to: sq([4, 2]), score: WIN });
        const limited = analyze(startBoard(), FIRST, 'five', { 1: 0, 2: 0 }, { depth: 6, exact: false, nodeLimit: 3000 });
        expect(limited).toEqual(analyze(startBoard(), FIRST, 'five', { 1: 0, 2: 0 }, { depth: 6, exact: false, nodeLimit: 3000 }));
        expect(limited.nodes).toBeLessThan(20000);
    });

    it('相手に5枚目を取られる局面は、防がない手を大きく不利と読み、防ぐ手を選ぶ', () => {
        // 後手がすでに4枚取っていて、(0,2) の駒を (4,2) へ動かせば、先手の (4,1) を取って5枚目になる
        const board = boardOf([[4, 1], [8, 8]], [[4, 0], [0, 2], [0, 6]]);
        const { scored } = analyze(board, FIRST, 'five', { 1: 0, 2: 4 }, { depth: 3 });
        const idle = scored.find(m => m.from === sq([8, 8]) && m.to === sq([8, 7]));
        expect(idle.score).toBeLessThan(-WIN / 2);
        const best = scored.reduce((x, y) => (y.score > x.score ? y : x));
        expect(best.score).toBeGreaterThan(-WIN / 2);
    });
});

function winning5() {
    return boardOf([[4, 0], [7, 2], [8, 8]], [[4, 1], [0, 0], [0, 5]]);
}

describe('ふつうの見落とし', () => {
    it('ふつうは、ときどき読みが指さない手を指す（見落とし）', () => {
        const view = createGameView(gameWith(startBoard()), 0);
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
        expect(missed).toBeLessThan(100);
    });

    it('ふつうは、1手で勝てる手を必ず指す', () => {
        const view = viewOf(boardOf([[4, 0], [7, 2], [8, 8]], [[4, 1], [0, 0], [0, 5]]), 0, { captured: [4, 0] });
        for (let ply = 0; ply < 100; ply++) expect(chooseMove({ ...view, ply }, 'normal'), `${ply}`).toEqual({ from: sq([7, 2]), to: sq([4, 2]) });
    });
});
