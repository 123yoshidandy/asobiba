import { describe, it, expect } from 'vitest';
import LocalGameController from '../public/js/game-controller.js';
import { GEAR_CARDS } from '../public/js/data.js';
import { players } from './helpers.js';

const start = () => new LocalGameController({ players: players(2), options: { seed: 3 }, mode: 'all' });

describe('自動の進行', () => {
    it('嵐の間に使える装備があるときは、自動で引かずに待つ', () => {
        const c = start();
        c.game.phase = 'storm';
        expect(c.stormHelp()).toBe(false);
        c.game.players[0].gear = [GEAR_CARDS.indexOf('shield')];
        expect(c.stormHelp()).toBe(true);
        c.stop();
    });

    it('止めたあとのコントローラーは、再開の呼び出しを受けない', () => {
        const c = start();
        c.hold(true);
        expect(c.held).toBe(true);
        c.hold(false);
        expect(c.held).toBe(false);
        c.stop();
        c.hold(true);
        expect(c.held).toBe(false);
    });
});
