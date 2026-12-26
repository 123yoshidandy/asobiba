import { describe, it, expect } from 'vitest';
import { PUZZLES } from '../public/js/puzzle-data.js';
import { puzzleGame } from '../public/js/puzzle-engine.js';
import PuzzleController, { loadSolved, recordSolved, isOpenPuzzle, PUZZLE_KEY } from '../public/js/puzzle.js';
import { bestAction } from '../public/js/cpu-player.js';
import { planTactics } from '../public/js/rules.js';
import { DEFAULT_RULES2, SPECIES } from '../public/js/data.js';

// 解の手順：[動くポケモン, 行き先の x, y, 技の番号, 相手]
const SOLUTIONS = [
    [[0, 6, 4, 0, 1], [1, 2, 1, 0, 0]],
    [[0, 2, 5, 0, 0], [1, 2, 3, 1, 1]],
    [[0, 4, 4, 2, 0], [1, 4, 5, 0, 0], [2, 5, 2, 2, 1]],
    [[0, 3, 3, 0, 1], [1, 5, 3, 0, 2], [2, 3, 2, 0, 0]],
    [[0, 3, 5, 2, 0], [1, 4, 4, 1, 1]],
    [[0, 4, 1, 1, 0], [1, 5, 3, 2, 2], [2, 4, 3, 1, 1]],
    [[0, 4, 4, 0, 1], [1, 2, 3, 2, 2], [2, 3, 2, 0, 0]],
    [[0, 2, 3, 0, 1], [1, 5, 2, 0, 0], [2, 3, 4, 2, 0]],
    [[0, 1, 2, 2, 1], [1, 3, 1, 2, 0]],
    [[0, 4, 3, 0, 0], [1, 3, 3, 0, 0], [2, 4, 4, 0, 1]],
    [[1, 5, 6, 2, 1], [2, 3, 5, 1, 2], [0, 5, 4, 2, 0]],
    [[0, 5, 3, 2, 1], [1, 5, 4, 0, 0], [2, 4, 4, 0, 2]],
    [[0, 4, 2, 0, 0], [1, 3, 3, 1, 1], [2, 2, 5, 2, 2]],
    [[0, 3, 3, 2, 1], [1, 4, 4, 1, 0], [2, 3, 2, 1, 2]],
    [[0, 4, 3, 1, 1], [1, 6, 4, 1, 0], [2, 6, 6, 2, 0]],
    [[0, 2, 3, 2, 1], [1, 5, 3, 1, 0], [2, 1, 7, 1, 2]],
    [[0, 5, 3, 1, 2], [1, 4, 3, 2, 1], [2, 3, 4, 2, 0]],
    [[0, 5, 1, 0, 0], [1, 2, 3, 2, 1], [2, 3, 4, 2, 2]],
    [[0, 3, 4, 0, 0], [1, 5, 4, 2, 2], [2, 4, 2, 2, 1]],
    [[0, 5, 4, 1, 1], [1, 3, 4, 0, 2], [2, 3, 3, 2, 0], [3, 5, 3, 0, 0]]
];
const commands = (i) => SOLUTIONS[i].map(([unit, x, y, move, target]) => ({ type: 'act', unit, to: { x, y }, move, target }));
const perms = (list) => (list.length < 2 ? [list] : list.flatMap((x, i) => perms([...list.slice(0, i), ...list.slice(i + 1)]).map(p => [x, ...p])));

describe('詰め問題', () => {
    it('20問あり、盤の上の置き方が正しい', () => {
        expect(PUZZLES.length).toBe(20);
        PUZZLES.forEach((p, i) => {
            expect(p.id).toBe(i + 1);
            const units = [...p.own, ...p.foe];
            expect(units.every(u => SPECIES[u.id] && u.x >= 0 && u.x < 8 && u.y >= 0 && u.y < 10)).toBe(true);
            const taken = [...units.map(u => `${u.x},${u.y}`), ...(p.map.blocks ?? []).map(c => c.join(','))];
            expect(new Set(taken).size).toBe(taken.length);
            expect(p.first).toBe(SOLUTIONS[i][0][0]);
        });
    });

    it('どの問題も、手順どおりに打つと解ける', () => {
        PUZZLES.forEach((p, i) => {
            const game = puzzleGame(p);
            for (const command of commands(i)) expect(game.applyCommand(0, command), `${p.id} ${game.lastError}`).toBe(true);
            expect(game.result?.winner, `${p.id}`).toBe(0);
        });
    });

    it('6問目からは、おまかせ（どの順でも）でも、1手ずつのつよいでも解けない', () => {
        for (const p of PUZZLES.slice(5)) {
            for (const order of perms(p.own.map((_, i) => i))) {
                const game = puzzleGame(p);
                for (const i of order) {
                    const u = game.sides[0].units[i];
                    if (game.result || u.fainted || u.acted) continue;
                    const plan = planTactics(game, 0, i, DEFAULT_RULES2);
                    game.resolve(0, i, plan.to, plan.move, plan.target);
                }
                expect(game.result?.winner !== 0, `おまかせ ${p.id}`).toBe(true);
            }
            const game = puzzleGame(p);
            for (let n = 0; n < 12 && !game.result; n++) {
                const c = bestAction(game, 0);
                if (!c) break;
                game.resolve(0, c.unit, c.to, c.move, c.target);
            }
            expect(game.result?.winner !== 0, `つよい ${p.id}`).toBe(true);
        }
    });

    it('相手が残ってフェイズが終われば失敗。戻すと、戻した分だけの局面になる', () => {
        const controller = new PuzzleController(2);
        const start = JSON.stringify(controller.getView().sides);
        expect(controller.send(0, commands(1)[0])).toBe(true);
        const after = JSON.stringify(controller.getView().sides);
        expect(controller.send(0, { type: 'end' })).toBe(true);
        expect(controller.game.result.winner).toBe(1);
        controller.rewind();
        expect(JSON.stringify(controller.getView().sides)).toBe(after);
        controller.rewind(0);
        expect(JSON.stringify(controller.getView().sides)).toBe(start);
    });

    it('解いた問題を残し、壊れた値は捨てる。解いていなくても3問先まで', () => {
        const store = new Map();
        globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
        try {
            expect([...loadSolved()]).toEqual([]);
            expect([1, 3, 4].map(id => isOpenPuzzle(id, loadSolved()))).toEqual([true, true, false]);
            recordSolved(3);
            recordSolved(3);
            expect([...loadSolved()]).toEqual([3]);
            expect([6, 7].map(id => isOpenPuzzle(id, loadSolved()))).toEqual([true, false]);
            store.set(PUZZLE_KEY, '{"a":1}');
            expect([...loadSolved()]).toEqual([]);
            store.set(PUZZLE_KEY, '[2,"x",99]');
            expect([...loadSolved()]).toEqual([2]);
        } finally {
            delete globalThis.localStorage;
        }
    });
});
