// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import UI from '../public/js/ui.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, setup } from './helpers.js';

describe('脱落の順', () => {
    it('脱落したラウンドを持ち、ビューにも入る', () => {
        const game = makeGame(1, 3);
        game.players[1].lives = 1;
        setup(game, { hands: [['AS', 'KS', '7H'], ['7D', '8C', '9H'], ['AH', 'KH', '7C']], knocker: 0, remaining: 1, turn: 2 });
        const round = game.round;
        game.applyCommand(2, { type: 'swap', hand: '7C', table: '7S' });
        expect(game.players[1].outRound).toBe(round);
        expect(createGameView(game, 0).players.map(p => p.outRound)).toEqual([null, round, null]);
    });
});

describe('結果まで進める', () => {
    const view = lives => ({ phase: 'play', you: 0, players: [{ lives }, { lives: 2 }, { lives: 1 }] });
    const open = (lives, online = false) => {
        const called = [];
        const ui = Object.assign(Object.create(UI.prototype), {
            view: view(lives), skipping: false, renderActions: () => {},
            controller: { isOnline: online, skipToEnd: () => called.push('skip') }
        });
        return { ui, called };
    };

    it('自分が脱落した端末内の対戦だけで使え、2回押しても1回だけ', () => {
        const { ui, called } = open(0);
        ui.doAction('skip');
        ui.doAction('skip');
        expect(called).toEqual(['skip']);
        expect(open(1).ui.canSkip()).toBe(false);
        expect(open(0, true).ui.canSkip()).toBe(false);
    });
});
