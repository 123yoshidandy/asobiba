import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { applyCommand } from '../public/js/game.js';
import OnlinePredictor from '../public/js/online.js';

describe('通信が切れて戻ったとき（爆破迷路）', () => {
    it('切れている間に指を離したら、戻ってから「止まる」が届く', () => {
        const game = definition.create({ players: [{ name: 'a' }, { name: 'b' }], random: () => 0.5, settings: { level: 'normal' }, now: 0 });
        game.phase = 'play';
        let ready = true;
        const predictor = new OnlinePredictor({
            seat: 0,
            getView: () => definition.view(game, 0),
            net: {
                isReady: () => ready,
                serverNow: () => 0,
                send: (action, { command }) => ready && applyCommand(game, { ...command, seat: 0 })
            }
        });
        predictor.send({ type: 'move', dir: 2 });
        ready = false;
        predictor.send({ type: 'move', dir: 0 });
        expect(game.players[0].dir).toBe(2);
        ready = true;
        predictor.sync(); // 戻って、状態が届いた
        expect(game.players[0].dir).toBe(0);
    });

    it('切れている間は、手元にも爆弾を置かない', () => {
        const game = definition.create({ players: [{ name: 'a' }, { name: 'b' }], random: () => 0.5, settings: { level: 'normal' }, now: 0 });
        game.phase = 'play';
        const predictor = new OnlinePredictor({
            seat: 0,
            getView: () => definition.view(game, 0),
            net: { isReady: () => false, serverNow: () => 0, send: () => false }
        });
        expect(predictor.send({ type: 'bomb' })).toBe(false);
        expect(predictor.state.bombs).toHaveLength(0);
    });
});
