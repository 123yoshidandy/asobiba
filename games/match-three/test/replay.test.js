import { describe, it, expect } from 'vitest';
import { applyCommand, createGame, findMoves, replay, suggest } from '../public/js/game.js';
import { normalizeResume } from '../public/js/stats.js';

// 操作を、決まった順（手の一覧の中から、シードごとに選ぶ）で打つ
function play(seed, mode, stage, count = 40) {
    const game = createGame({ seed, mode, stage });
    for (let i = 0; i < count && !game.over; i++) {
        const moves = findMoves(game.board);
        const move = i % 3 === 0 ? suggest(game) : moves[(seed + i * 7) % moves.length];
        applyCommand(game, { type: 'move', ...move, t: mode === 'time' ? i * 1200 : null });
    }
    return game;
}

const snapshot = (game) => JSON.stringify({ board: game.board, ice: game.ice, score: game.score, moves: game.moves, movesLeft: game.movesLeft, redCleared: game.redCleared, iceBroken: game.iceBroken, maxChain: game.maxChain, specialsMade: game.specialsMade, shuffles: game.shuffles, over: game.over, outcome: game.outcome, history: game.history });

describe('記録からの再現', () => {
    it.each([
        ['score', 1], ['time', 1], ['mission', 1], ['mission', 2], ['mission', 3], ['mission', 6], ['mission', 10]
    ])('%s %i 面：シードと操作の列から、同じ局面（盤・氷・得点・履歴）を作り直せる', (mode, stage) => {
        for (let seed = 1; seed <= 8; seed++) {
            const game = play(seed, mode, stage);
            const again = replay(seed, mode, stage, game.log);
            expect(snapshot(again)).toBe(snapshot(game));
        }
    });

    it('記録は JSON にしても同じ（保存して続きから）', () => {
        const game = play(5, 'time', 1, 20);
        const log = JSON.parse(JSON.stringify(game.log));
        expect(snapshot(replay(5, 'time', 1, log))).toBe(snapshot(game));
    });

    it('時間切れ（end）も、記録から再現できる', () => {
        const game = play(3, 'time', 1, 10);
        applyCommand(game, { type: 'end', t: 60000 });
        const again = replay(3, 'time', 1, game.log);
        expect(again.over).toBe(true);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('消えない入れ替え（元に戻る手）は記録に残らず、乱数も進まない', () => {
        const game = createGame({ seed: 21 });
        const reference = createGame({ seed: 21 });
        const dead = [];
        for (let y = 0; y < 8 && !dead.length; y++) for (let x = 0; x < 7 && !dead.length; x++) {
            if (!findMoves(game.board).some(m => m.x1 === x && m.y1 === y && m.x2 === x + 1 && m.y2 === y)) dead.push({ x1: x, y1: y, x2: x + 1, y2: y });
        }
        applyCommand(game, { type: 'move', ...dead[0] });
        expect(game.log).toEqual([]);
        const move = findMoves(reference.board)[0];
        applyCommand(game, { type: 'move', ...move });
        applyCommand(reference, { type: 'move', ...move });
        expect(snapshot(game)).toBe(snapshot(reference));
    });

    it('途中の保存（localStorage の値）は、壊れていれば捨て、正しければ形をそろえる', () => {
        expect(normalizeResume(null)).toBeNull();
        expect(normalizeResume({ seed: 'x', log: [] })).toBeNull();
        expect(normalizeResume({ seed: 1, log: [{ type: 'move', x1: 9, y1: 0, x2: 1, y2: 0 }] })).toBeNull();
        expect(normalizeResume({ seed: 1, log: [{ type: 'bad' }] })).toBeNull();
        const ok = normalizeResume({ seed: 7, mode: 'zzz', stage: 99, log: [{ type: 'move', x1: 0, y1: 0, x2: 1, y2: 0, t: 5 }], clock: 1200 });
        expect(ok).toEqual({ seed: 7, mode: 'score', stage: 10, log: [{ type: 'move', x1: 0, y1: 0, x2: 1, y2: 0, t: 5 }], clock: 1200 });
        const game = play(4, 'mission', 4, 12);
        const saved = normalizeResume(JSON.parse(JSON.stringify({ seed: 4, mode: 'mission', stage: 4, log: game.log, clock: 0 })));
        expect(snapshot(replay(saved.seed, saved.mode, saved.stage, saved.log))).toBe(snapshot(game));
    });
});
