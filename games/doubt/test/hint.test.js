import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, playCards, snapshot } from './helpers.js';

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 'on'], [2, 'off']])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i・ジョーカー%s）', (seed, joker) => {
        const game = makeGame(seed, 4, joker);
        for (let i = 0; i < 6000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = snapshot(game);
            const command = suggest(game, seat);
            expect(snapshot(game)).toBe(before); // 求めるだけでは状態を変えない
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('出す番の人には出し方を、ダウトを選ぶ人には返事を勧める。ほかの人には出さない', () => {
        const game = makeGame(3, 4);
        const other = (game.turn + 1) % 4;
        expect(suggest(game, other)).toBe(null);
        const command = suggest(game, game.turn);
        expect(command.type).toBe('play');
        expect(command.indices.length).toBeGreaterThan(0);
        playCards(game, [game.players[game.turn].hand[0]]);
        expect(suggest(game, game.pending.seat)).toBe(null); // 出した人は待つだけ
        expect(['doubt', 'pass']).toContain(suggest(game, other).type);
        game.applyCommand(other, { type: 'pass' });
        expect(suggest(game, other)).toBe(null); // 返事のあと
    });

    it('選んだ強さに左右されない（同じ局面なら同じ手）', () => {
        const a = makeGame(5, 4);
        const b = makeGame(5, 4);
        b.options.cpuLevel = 'easy';
        expect(suggest(a, a.turn)).toEqual(suggest(b, b.turn));
    });

    it('終わったゲームには出さない', () => {
        const game = makeGame(1, 3);
        game.phase = 'end';
        expect(suggest(game, 0)).toBe(null);
    });
});
