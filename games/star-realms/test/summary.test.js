import { describe, it, expect } from 'vitest';
import { attackError, buyError } from '../public/js/game.js';
import { createGameView, lastTurnSummary } from '../public/js/game-view.js';
import { newGame, setHand } from './helpers.js';

describe('できない理由', () => {
    it('交易・戦闘・前哨の理由を返す', () => {
        expect(buyError(2, 3)).toBe('交易が足りません');
        expect(buyError(3, 3)).toBe(null);
        expect(attackError(0, [], null)).toBe('戦闘がありません');
        expect(attackError(5, ['tradingPost'], null)).toBe('先に前哨を破壊してください');
        expect(attackError(5, [], null)).toBe(null);
    });
});

describe('前の相手の手番の要約', () => {
    it('公開の出来事だけから作り、相手の手札は含めない', () => {
        const game = newGame();
        setHand(game, 0, ['viper', 'viper']);
        game.applyCommand(0, { type: 'playAll' });
        game.applyCommand(0, { type: 'attack', target: 'player' });
        game.applyCommand(0, { type: 'end' });
        const view = createGameView(game, 1);
        expect(lastTurnSummary(view)).toEqual({ seat: 0, damage: 2, destroyed: [], gained: [], discard: 0 });
        expect(view.players[0].hand).toBe(null);
    });

    it('自分が何かしたあとは出さない', () => {
        const game = newGame();
        game.applyCommand(0, { type: 'end' });
        game.applyCommand(1, { type: 'playAll' });
        expect(lastTurnSummary(createGameView(game, 1))).toBe(null);
    });
});
