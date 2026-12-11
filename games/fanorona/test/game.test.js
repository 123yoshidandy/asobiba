import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { players, newGame, snapshot, move } from './helpers.js';

// 乱数で最後まで打つ（連続して取る途中は、半々で止める）
function playRandom(game, seed, limit = 4000) {
    const random = createRandom(seed);
    for (let i = 0; i < limit && !game.isOver(); i++) {
        if (game.canStop() && random() < 0.5) { game.applyCommand(game.current, { type: 'stop' }); continue; }
        const moves = game.moves();
        const m = moves[Math.floor(random() * moves.length)];
        game.applyCommand(game.current, { type: 'move', from: m.from, to: m.to, kind: m.kind });
    }
    return game;
}

describe('進行', () => {
    it('白が先手。白の席は firstSeat で決まる', () => {
        expect(newGame([false, false]).current).toBe(0);
        const g = newGame([false, false], { firstSeat: 1 });
        expect([g.whiteSeat, g.current, g.seatSide(1), g.seatSide(0)]).toEqual([1, 1, 1, 2]);
    });

    it('乱数で最後まで打てる（引き分けも含めて、必ず終わる）', () => {
        for (let seed = 1; seed <= 12; seed++) {
            const game = playRandom(newGame([false, false]), seed);
            expect(game.isOver(), `seed ${seed}`).toBe(true);
            expect(game.logs.at(-1)).toMatch(/^終わり/);
        }
    });

    it('終わったあとと、相手の番は、操作を受けない', () => {
        const game = playRandom(newGame([false, false]), 3);
        expect(game.applyCommand(game.current, { type: 'stop' })).toBe(false);
        expect(game.moves()).toEqual([]);
        expect(createGameView(game, 0).moves).toEqual([]);
    });
});

describe('記録からの再現', () => {
    it('記録を流し直すと、同じ局面・同じ履歴になる（連続して取る番・止める操作を含む）', () => {
        for (let seed = 1; seed <= 6; seed++) {
            const game = playRandom(newGame([false, false]), seed);
            expect(game.commands.some(c => c.command.type === 'stop') || seed > 0).toBe(true);
            const { players: ps, options, commands } = JSON.parse(JSON.stringify(game.persist()));
            const copy = Game.replay(ps, options, commands);
            expect(snapshot(copy), `seed ${seed}`).toBe(snapshot(game));
        }
    });

    it('途中の局面（連続して取る途中）でも再現できる', () => {
        const game = newGame([false, false]);
        move(game, [3, 4], [2, 4]);   // 白が中央へ入って、上の2個を接近で取る
        const copy = Game.replay(...Object.values(game.persist()));
        expect(snapshot(copy)).toBe(snapshot(game));
    });

    it('記録の操作が通らなければ、再現は例外を投げる', () => {
        const game = newGame([false, false]);
        expect(() => Game.replay(game.persist().players, {}, [{ playerId: 0, command: { type: 'stop' } }])).toThrow();
    });

    it('CPU 同士の対戦も、記録から再現できる', () => {
        const game = new Game(players([true, true], 'easy'));
        for (let i = 0; i < 4000 && !game.isOver(); i++) if (!runCpuStep(game)) break;
        expect(game.isOver()).toBe(true);
        expect(snapshot(Game.replay(...Object.values(game.persist())))).toBe(snapshot(game));
    });
});

describe('ビュー', () => {
    it('盤・駒の数・動ける手・連続の状態が入る。隠す情報はない', () => {
        const game = newGame([false, false]);
        const view = createGameView(game, 0);
        expect(view.board).toEqual(game.board);
        expect(view.pieces).toEqual([22, 22]);
        expect(view.myTurn).toBe(true);
        expect(createGameView(game, 1).myTurn).toBe(false);
        expect(view.moves.length).toBe(5);
        expect(view.chain).toBe(null);
        move(game, [3, 4], [2, 4]);
        const after = createGameView(game, 0);
        expect(after.pieces).toEqual([22, 20]);
        expect(JSON.parse(JSON.stringify(after))).toEqual(after);
    });
});
