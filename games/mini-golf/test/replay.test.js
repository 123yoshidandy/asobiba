import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { newGame, playOut } from './helpers.js';

const snapshot = (game) => JSON.stringify({ state: game.state, commands: game.commands, events: game.events });

describe('記録からの再現', () => {
    it('最後まで遊んだ記録から、まったく同じ状態（打数・ボールの位置・出来事の軌道）を作り直せる', () => {
        const game = playOut(newGame(3, 9), 'normal');
        const saved = JSON.parse(JSON.stringify(game.persist()));   // 保存を通す（JSON）
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(again.isOver()).toBe(true);
        expect(JSON.stringify(again.state)).toBe(JSON.stringify(game.state));
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('途中の記録からも再現でき、続きを同じように打てる（続きから）', () => {
        const game = newGame(2, 4);
        for (let i = 0; i < 12 && !game.isOver(); i++) {
            const seat = game.current;
            game.applyCommand(seat, { type: 'shot', angle: (i % 5) * 0.2 - 0.4, power: 0.3 + (i % 4) * 0.15 });
        }
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const resumed = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(resumed)).toBe(snapshot(game));
        const seat = game.current;
        game.applyCommand(seat, { type: 'shot', angle: 0.1, power: 0.5 });
        resumed.applyCommand(seat, { type: 'shot', angle: 0.1, power: 0.5 });
        expect(snapshot(resumed)).toBe(snapshot(game));
    });

    it('同じシードと同じ操作なら、同じ結果。シードが違えば、最初の人が変わりうる', () => {
        const a = playOut(newGame(2, 21), 'easy');
        const b = playOut(newGame(2, 21), 'easy');
        expect(snapshot(a)).toBe(snapshot(b));
    });

    it('記録が正しくなければ、再現を断る（例外）', () => {
        const game = newGame(2, 1);
        expect(() => Game.replay(game.persist().players, { seed: 1 }, [{ playerId: 1 - game.first, command: { type: 'shot', angle: 0, power: 0.5 } }])).toThrow();
    });
});
