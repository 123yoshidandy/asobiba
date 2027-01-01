import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { newGame, find, setCoins, snapshot } from './helpers.js';

// 手番の人が総督を雇える状況で、取引と雇用を始める
const setup = (rules) => {
    const game = newGame(3);
    game.options.rules = rules;
    const [governor] = find({ kind: 'person', role: 'governor' });
    const [sailor] = find({ kind: 'person', role: 'sailor', cost: 3 });
    game.players.forEach((p, seat) => setCoins(game, seat, seat === 0 ? 14 : 0));
    game.harbor = [governor, sailor];
    game.deck = game.deck.filter(id => id !== governor && id !== sailor);
    game.beginTrade();
    return { game, governor, sailor };
};

describe('雇ったばかりの総督', () => {
    it('その番に、もう1枚取れる', () => {
        const { game, governor, sailor } = setup(3);
        expect(game.takesLeft).toBe(1);
        expect(game.applyCommand(0, { type: 'take', card: governor })).toBe(true);
        expect(game.actors()).toEqual([0]);
        expect(game.takesLeft).toBe(1);
        expect(game.applyCommand(0, { type: 'take', card: sailor })).toBe(true);
        expect(game.players[0].display).toEqual([governor, sailor]);
    });

    it('前の版では、次の取る番から', () => {
        const { game, governor } = setup(2);
        expect(game.applyCommand(0, { type: 'take', card: governor })).toBe(true);
        expect(game.actors()).not.toEqual([0]);
        expect(game.players[0].display).toEqual([governor]);
    });

    it('新しいゲームは版3で、版2の保存は版2のまま読む', () => {
        const game = newGame(3);
        expect(game.options.rules).toBe(3);
        game.applyCommand(0, { type: 'draw' });
        const saved = game.persist();
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        expect(Game.replay(saved.players, { ...saved.options, rules: 2 }, saved.commands).options.rules).toBe(2);
    });
});
