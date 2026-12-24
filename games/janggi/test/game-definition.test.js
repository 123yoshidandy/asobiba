import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';
import { players } from './helpers.js';

const create = () => definition.create({ players: players([false, true]), settings: definition.settings.defaults(), firstSeat: 1, random: createRandom(1), now: 0 });

describe('オンラインの定義', () => {
    it('firstSeat の席が楚になり、並びは漢から選ぶ', () => {
        const game = create();
        expect(game.choSeat).toBe(1);
        expect(game.current).toBe(0);
        const rejected = [];
        const send = (seat, command) => definition.actions.command({ game, seat, message: { command }, reject: (m) => rejected.push(m) });
        send(1, { type: 'setup', formation: 0 });
        send(0, { type: 'timeout' });
        send(0, { type: 'setup', formation: 1 });
        expect(rejected).toHaveLength(2);
        expect(game.formations).toEqual([null, 1]);
        definition.cpu.step(game);
        expect(game.phase).toBe('play');
    });

    it('記録から同じ局面に戻る', () => {
        const game = create();
        game.applyCommand(0, { type: 'setup', formation: 2 });
        definition.cpu.step(game);
        const again = definition.restore(definition.persist(game));
        expect(definition.view(again, 0)).toEqual(definition.view(game, 0));
    });
});
