import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, snapshot } from './helpers.js';

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 2, 'off'], [2, 3, 'on'], [3, 4, 'on'], [4, 3, 'off']])('全員がおすすめの手だけを選んでも、最後まで進む（シード%i・%i人・受け流し%s）', (seed, count, transfer) => {
        const game = makeGame(seed, count, transfer);
        for (let i = 0; i < 4000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = snapshot(game);
            const command = suggest(game, seat);
            expect(snapshot(game)).toBe(before); // 求めるだけでは状態を変えない
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('攻める人には攻め方を、守る人には受け方（か引き取る）を勧める。ほかの人には出さない', () => {
        const game = makeGame(3, 3);
        const other = (game.attacker + 2) % 3;
        expect(suggest(game, other)).toBe(null);
        const command = suggest(game, game.attacker);
        expect(command.type).toBe('attack');
        expect(command.indices.length).toBeGreaterThan(0);
        game.applyCommand(game.attacker, command);
        expect(suggest(game, game.attacker)).toBe(null); // 出した人は待つだけ
        expect(['defend', 'take', 'transfer']).toContain(suggest(game, game.defender).type);
    });

    it('選んだ強さに左右されない（同じ局面なら同じ手）', () => {
        const a = makeGame(5, 3);
        const b = makeGame(5, 3);
        b.options.cpuLevel = 'easy';
        expect(suggest(a, a.attacker)).toEqual(suggest(b, b.attacker));
    });

    it('終わったゲームには出さない', () => {
        const game = makeGame(1, 3);
        game.phase = 'end';
        expect(suggest(game, 0)).toBe(null);
    });
});
