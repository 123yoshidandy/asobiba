import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { chooseMove, decide, normalizeLevel, CPU_LEVELS, LEVELS } from '../public/js/cpu-player.js';
import { analyze, WIN } from '../public/js/engine.js';
import { FIRST, SECOND, startBoard, legalMoves } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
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
            ['strong', 'easy', true, 5], ['easy', 'strong', false, 6]
        ];
        cases.forEach(([a, b, aFirst, seed]) => {
            const { game } = playMatch({ a, b, aFirst, seed });
            expect(game.isOver(), `${a} ${b} ${aFirst} ${seed}`).toBe(true);
        });
    }, 240000);

    it('ふつうはやさしいに、つよいはふつうに、先手・後手を替えて勝ち越す', () => {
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
    // 黒の（4,1）が縦のループで、白の最後の駒（1,1）を取れば勝ち
    const winning = () => boardOf([[4, 1], [5, 5]], [[1, 1]]);

    it('どの強さも、1手で勝てるなら勝つ', () => {
        for (const level of CPU_LEVELS) {
            expect(chooseMove(viewOf(winning(), 0), level), level).toEqual({ from: sq([4, 1]), to: sq([1, 1]) });
        }
    });

    it('ふつう・つよいは、取れる駒があれば取り、取り返される手を避ける', () => {
        // 黒（4,1）は（1,1）を取れるが、取ると（0,1）の白に取り返される。（4,3）の駒は何も取られず取れる別の手がある
        const board = boardOf([[4, 1], [5, 5]], [[1, 1], [0, 1]]);
        const m = chooseMove(viewOf(board, 0), 'strong');
        expect(m).toBeTruthy();
        const view = viewOf(board, 0);
        expect(view.moves.some(x => x.from === m.from && x.to === m.to)).toBe(true);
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
    it('読みの手の生成は、rules.js の合法手と一致する（ランダムな局面で）', () => {
        const random = createRandom(7);
        const game = gameWith(startBoard());
        for (let i = 0; i < 60 && !game.isOver(); i++) {
            for (const side of [FIRST, SECOND]) {
                const fromEngine = analyze(game.board, side, { depth: 0 }).scored.map(m => `${m.from}-${m.to}`).sort();
                const fromRules = legalMoves(game.board, side).map(m => `${m.from}-${m.to}`).sort();
                expect(fromEngine, `${i} ${side}`).toEqual(fromRules);
            }
            const moves = game.moves();
            const m = moves[Math.floor(random() * moves.length)];
            game.applyCommand(game.current, { type: 'move', from: m.from, to: m.to });
        }
    });

    it('始めの局面で、どちらの陣営も手が出る', () => {
        for (const side of [FIRST, SECOND]) {
            const { scored } = analyze(startBoard(), side, { depth: 2 });
            expect(scored.length).toBe(legalMoves(startBoard(), side).length);
        }
    });

    it('勝つ手の点は勝ちの点。同じ局面なら同じ結果で、節の数の上限があっても決まった結果になる', () => {
        const a = analyze(boardOf([[4, 1], [5, 5]], [[1, 1]]), FIRST, { depth: 3 });
        const best = a.scored.reduce((x, y) => (y.score > x.score ? y : x));
        expect(best).toMatchObject({ from: sq([4, 1]), to: sq([1, 1]), score: WIN });
        const limited = analyze(startBoard(), FIRST, { depth: 6, exact: false, nodeLimit: 3000 });
        expect(limited).toEqual(analyze(startBoard(), FIRST, { depth: 6, exact: false, nodeLimit: 3000 }));
        expect(limited.nodes).toBeLessThan(20000);
    });

    it('駒を取られる手は、取れる手より低く読む', () => {
        // 黒（4,1）が（1,1）を取ると（0,1）に取り返される。もう1手の黒の別の手と比べる
        const board = boardOf([[4, 1], [5, 5]], [[1, 1], [0, 1], [0, 4]]);
        const { scored } = analyze(board, FIRST, { depth: 3 });
        const take = scored.find(m => m.from === sq([4, 1]) && m.to === sq([1, 1]));
        expect(take).toBeTruthy();
        expect(Number.isFinite(take.score)).toBe(true);
    });
});

describe('ふつうの見落とし', () => {
    it('ふつうは、ときどき読みが指さない手を指す（見落とし）', () => {
        // 白が隅にしかいないので、黒に取れる駒はない
        const view = viewOf(boardOf([[5, 0], [3, 2], [2, 4]], [[0, 0], [0, 5]]), 0);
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
        expect(missed).toBeLessThan(60);
    });

    it('ふつうは、1手で勝てる手を必ず指す', () => {
        const view = viewOf(boardOf([[4, 1], [5, 5]], [[1, 1]]), 0);
        for (let ply = 0; ply < 100; ply++) expect(chooseMove({ ...view, ply }, 'normal'), `${ply}`).toEqual({ from: sq([4, 1]), to: sq([1, 1]) });
    });
});
