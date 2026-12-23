import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { decide, runCpuStep, normalizeLevel, CPU_LEVELS, LEVELS } from '../public/js/cpu-player.js';
import { enumerateTurns, analyze, WIN } from '../public/js/engine.js';
import { WHITE, BLACK, startBoard } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { boardOf, sq, gameWith, newGame, move } from './helpers.js';

const viewOf = (board, current = 0, opt = {}) => createGameView(gameWith(board, { current, ...opt }), current);

describe('強さの名前', () => {
    it('3段階で、旧い id と知らない id は読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['expert', 'hard', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect([undefined, null, 'practice', 'x'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal']);
        expect(Object.keys(LEVELS)).toEqual(CPU_LEVELS);
    });
});

describe('番の数え上げ（読みの部品）', () => {
    it('始めの局面は5通り。盤は元に戻る', () => {
        const board = startBoard();
        const turns = enumerateTurns(board, WHITE);
        expect(turns.length).toBeGreaterThanOrEqual(5);
        expect(board).toEqual(startBoard());
    });

    it('連続して取れる番は、止める選択（途中までの番）も含む。途中の局面からは「止める」（steps が空）が入る', () => {
        const board = boardOf([[4, 1]], [[2, 1], [3, 3], [0, 8]]);
        const turns = enumerateTurns(board, WHITE);
        expect(turns.map(t => t.steps.length).sort()).toEqual([1, 2]);
        const game = gameWith(board);
        move(game, [4, 1], [3, 1]);
        const view = createGameView(game, 0);
        const rest = enumerateTurns(view.board, WHITE, view.chain);
        expect(rest.map(t => t.steps.length).sort()).toEqual([0, 1]);
    });

    it('相手の駒が全部取れる番は、勝ちの点になる', () => {
        const board = boardOf([[2, 2]], [[2, 4]]);
        const { scored } = analyze(board, WHITE, null, { depth: 2 });
        expect(scored[0].score).toBe(WIN);
    });
});

describe('手の選び方', () => {
    it('つよいは、連続して2個取れる手を選び、続きでも取れるなら続ける', () => {
        const board = boardOf([[4, 1]], [[2, 1], [3, 3], [0, 8], [0, 7]]);
        for (const level of ['strong']) {
            const game = gameWith(board, { cpu: [true, false], level });
            runCpuStep(game);
            expect(game.current, level).toBe(0);
            runCpuStep(game);
            expect(game.board[sq([3, 3])], level).toBe(0);
        }
    });

    it('つよいは、取られる手を避ける（読みで、相手に取り返される動きを選ばない）', () => {
        // 白の動き (2,4)→(2,5) だと、黒 (2,7)→(2,6) の接近で取られる。ほかに取られない動きがある
        const board = boardOf([[2, 4]], [[2, 7], [0, 0]]);
        const command = decide(viewOf(board, 0), 'strong');
        const game = gameWith(board);
        game.applyCommand(0, command);
        expect(game.moves().some(m => m.caps.length > 0 && m.caps.includes(game.board.indexOf(WHITE)))).toBe(false);
    });

    it('同じ局面なら同じ手を打つ（乱数はビューから作る）', () => {
        const view = viewOf(startBoard(), 0);
        for (const level of CPU_LEVELS) expect(decide(view, level)).toEqual(decide(view, level));
    });

    it('やさしいは、動かせる手だけから選ぶ（連続の途中では止めることもある）', () => {
        const game = newGame([true, true], {});
        game.players.forEach(p => { p.cpuLevel = 'easy'; });
        let stops = 0;
        for (let i = 0; i < 2000 && !game.isOver(); i++) {
            const view = createGameView(game, game.current);
            const command = decide(view, 'easy');
            if (command.type === 'stop') stops++;
            expect(game.applyCommand(game.current, command), JSON.stringify(command)).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        expect(stops).toBeGreaterThan(0);
    });
});

describe('CPU どうしの試合', () => {
    it('どの強さの組み合わせでも、先後を替えて、最後まで止まらずに終わる', () => {
        const cases = [['easy', 'easy', true, 1], ['easy', 'easy', false, 2], ['normal', 'normal', true, 3], ['normal', 'normal', false, 4], ['strong', 'easy', true, 5], ['easy', 'strong', false, 6], ['strong', 'strong', true, 7]];
        cases.forEach(([a, b, aWhite, seed]) => {
            const { game } = playMatch({ a, b, aWhite, seed });
            expect(game.isOver(), `${a} ${b} ${aWhite} ${seed}`).toBe(true);
        });
    }, 120000);

    it('ふつうはやさしいに、つよいはふつうに、先後を替えて勝ち越す', () => {
        const a = runMatches({ games: 8, a: 'normal', b: 'easy' });
        expect(a.stuck).toBe(0);
        expect(a.winsA).toBeGreaterThanOrEqual(7);
        const b = runMatches({ games: 8, a: 'strong', b: 'normal' });
        expect(b.stuck).toBe(0);
        expect(b.winsA + b.draws / 2).toBeGreaterThanOrEqual(5);
        expect(b.winsA).toBeGreaterThan(b.winsB);
    }, 180000);
});

describe('ふつうの見落とし', () => {
    it('ふつうは、ときどき読みが指さない手を指す（見落とし）', () => {
        const view = createGameView(gameWith(startBoard()), 0);
        const picks = () => Array.from({ length: 200 }, (_, n) => JSON.stringify(decide({ ...view, steps: n }, 'normal')));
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
        expect(missed).toBeLessThan(180);
    });

    it('ふつうは、1手で勝てる手を必ず指す', () => {
        // 白が1つ前へ出れば、最後の黒を取る
        const view = createGameView(gameWith(boardOf([[2, 2]], [[0, 2]])), 0);
        for (let steps = 0; steps < 100; steps++) expect(decide({ ...view, steps }, 'normal'), `${steps}`).toMatchObject({ from: sq([2, 2]), to: sq([1, 2]) });
    });
});
