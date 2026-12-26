import { describe, it, expect, vi } from 'vitest';
import { PUZZLES2 } from '../public/js/puzzle2-data.js';
import { puzzleGame, foeStep } from '../public/js/puzzle-engine.js';
import PuzzleController, {
    loadSolved, loadSolved2, recordSolved, isOpenPuzzle, isOpenPuzzle2, puzzleNo, PUZZLE_KEY, PUZZLE2_KEY
} from '../public/js/puzzle.js';
import { puzzleListHtml } from '../public/js/puzzle-view.js';
import { autoSolves, greedy, canFinish } from '../scripts/puzzle2-check.mjs';
import { SPECIES, CONDITIONS2, ACTIONS5 } from '../public/js/data.js';
import { SOLUTIONS, toCommand } from './puzzle2-solutions.js';

const commands = (p) => SOLUTIONS[p.id].map(toCommand);
const board = (game) => JSON.stringify([game.current, game.round, game.sides]);

const withStorage = (run) => {
    const store = new Map();
    globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    try {
        run(store);
    } finally {
        delete globalThis.localStorage;
    }
};

describe('2手詰め', () => {
    it('番号は101からで、盤の置き方と相手の戦術ルールが正しい', () => {
        expect(PUZZLES2.length).toBe(8);
        PUZZLES2.forEach((p, i) => {
            expect(p.id).toBe(101 + i);
            expect(p.turns).toBe(2);
            const units = [...p.own, ...p.foe];
            expect(units.every(u => SPECIES[u.id] && u.x >= 0 && u.x < 8 && u.y >= 0 && u.y < 10)).toBe(true);
            const taken = [...units.map(u => `${u.x},${u.y}`), ...(p.map.blocks ?? []).map(c => c.join(','))];
            expect(new Set(taken).size).toBe(taken.length);
            expect(p.foe.every(f => f.rules.length > 0 && f.rules.length <= 3 && f.rules.every(r => CONDITIONS2[r.cond] && ACTIONS5[r.act]))).toBe(true);
            expect(p.first).toBe(SOLUTIONS[p.id][0][0]);
        });
    });

    it('どの問題も、手順どおりに打つと2回目のフェイズで解ける', () => {
        for (const p of PUZZLES2) {
            const game = puzzleGame(p);
            for (const command of commands(p)) {
                expect(game.applyCommand(0, command), `${p.id} ${game.lastError}`).toBe(true);
                while (foeStep(game));
            }
            expect(game.result?.winner, `${p.id}`).toBe(0);
            expect(game.round, `${p.id}`).toBe(2);
        }
    });

    it('おまかせ（どの順でも）でも、1手ずつのつよいでも、1回目のフェイズだけでも解けない', () => {
        for (const p of PUZZLES2) {
            expect(autoSolves(puzzleGame(p)), `おまかせ ${p.id}`).toBe(false);
            expect(greedy(puzzleGame(p)), `つよい ${p.id}`).toBe(false);
            expect(canFinish(puzzleGame(p), { left: 20000 }), `1回目 ${p.id}`).not.toBe(true);
        }
    });

    it('同じ手には同じ返しになる', () => {
        for (const p of PUZZLES2) {
            expect(board(puzzleGame(p, commands(p)))).toBe(board(puzzleGame(p, commands(p))));
        }
    });

    it('相手は1体ずつ動く。相手のフェイズをまたいで戻すと、戻した分だけの局面になる', () => {
        vi.useFakeTimers();
        try {
            const p = PUZZLES2[0];
            const list = commands(p);
            const controller = new PuzzleController(p.id);
            const states = [board(controller.game)];
            controller.send(0, list[0]);
            states.push(board(controller.game));
            controller.send(0, list[1]);
            expect(controller.game.current).toBe(1);
            expect(controller.game.sides[1].units.filter(u => u.acted).length).toBe(0);
            vi.runAllTimers();
            expect(controller.game.current).toBe(0);
            expect(controller.game.round).toBe(2);
            states.push(board(controller.game));
            expect(controller.moves).toBe(2);
            controller.send(0, list[2]);
            controller.rewind();
            expect(board(controller.game)).toBe(states[2]);
            controller.rewind();
            expect(board(controller.game)).toBe(states[1]);
            controller.rewind(0);
            expect(board(controller.game)).toBe(states[0]);
            controller.stop();
        } finally {
            vi.useRealTimers();
        }
    });

    it('2回目のフェイズが終わって相手が残っていれば失敗', () => {
        const p = PUZZLES2[0];
        const game = puzzleGame(p);
        for (let n = 0; n < 2; n++) {
            expect(game.result).toBe(null);
            expect(game.applyCommand(0, { type: 'end' })).toBe(true);
            while (foeStep(game));
        }
        expect(game.result?.winner).toBe(1);
    });

    it('解いた番号は別の名前で残し、1手詰めの保存は変えない。壊れた値は捨てる', () => {
        withStorage((store) => {
            store.set(PUZZLE_KEY, '[1,2]');
            expect([...loadSolved2()]).toEqual([]);
            recordSolved(102);
            recordSolved(101);
            recordSolved(101);
            expect(store.get(PUZZLE_KEY)).toBe('[1,2]');
            expect([...loadSolved2()]).toEqual([101, 102]);
            expect([...loadSolved()]).toEqual([1, 2]);
            store.set(PUZZLE2_KEY, '{"a":1}');
            expect([...loadSolved2()]).toEqual([]);
            store.set(PUZZLE2_KEY, '[103,"x",3,999]');
            expect([...loadSolved2()]).toEqual([103]);
        });
    });

    it('1手詰めを5問解くと開き、解いた中でいちばん先の3問先まで選べる', () => {
        const four = new Set([1, 2, 3, 4]);
        const five = new Set([1, 2, 3, 4, 5]);
        expect(isOpenPuzzle2(101, four, new Set())).toBe(false);
        expect([101, 103, 104].map(id => isOpenPuzzle2(id, five, new Set()))).toEqual([true, true, false]);
        expect([105, 106].map(id => isOpenPuzzle2(id, five, new Set([102])))).toEqual([true, false]);
        expect(isOpenPuzzle(101, five)).toBe(false);
        expect([puzzleNo(20), puzzleNo(101), puzzleNo(108)]).toEqual([20, 1, 8]);
        expect(puzzleListHtml(four)).toContain('あと1問解くと開きます');
        expect(puzzleListHtml(five)).not.toContain('解くと開きます');
    });
});
