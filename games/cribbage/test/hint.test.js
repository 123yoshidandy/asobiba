import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, setupPlay, send } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([[1], [2], [3], [4]])('2人ともおすすめの手だけを選んでも、最後まで進む（シード %i）', (seed) => {
        const game = makeGame(seed, { target: 61 });
        for (let i = 0; i < 3000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = state(game);
            const command = suggest(game, seat);
            expect(state(game)).toBe(before); // 求めるだけでは状態を変えない
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('操作する番でない人には出さない', () => {
        const game = makeGame(3);
        setupPlay(game, { hands: [['3S', '4S', '5S', '7H'], ['2S', '9D', 'KC', 'QC']], dealer: 1 });
        expect(suggest(game, 1)).toBe(null);
        expect(suggest(game, 0)).not.toBe(null);
    });

    it('クリブでは、出す2枚を勧める（持っている札から）', () => {
        const game = makeGame(3);
        const command = suggest(game, 0);
        expect(command.type).toBe('crib');
        expect(command.cards.length).toBe(2);
        command.cards.forEach(card => expect(game.players[0].hand).toContain(card));
    });

    it('ペギングでは、15 になる札を勧める', () => {
        const game = makeGame(3);
        setupPlay(game, { hands: [['7S', '2H', 'KD', '9C'], ['8S', 'QS', '3H', '4C']], dealer: 1, sequence: [[0, '8D']], turn: 0 });
        game.sequence = [{ seat: 1, card: '8D' }];
        game.count = 8;
        expect(suggest(game, 0)).toEqual({ type: 'play', card: '7S' });   // 8 + 7 = 15
    });

    it('数え合わせでは、「次へ」を勧める', () => {
        const game = makeGame(3);
        setupPlay(game, { hands: [['7S', '2H', 'KD', '9C'], ['8S', 'QS', '3H', '4C']], dealer: 1 });
        game.startShow();
        expect(suggest(game, game.actors()[0])).toEqual({ type: 'next' });
        expect(send(game, game.actors()[0], { type: 'next' })).toBe(true);
    });
});
