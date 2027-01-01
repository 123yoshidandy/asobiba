// 遅れて届いた操作と、二度押し
import { describe, it, expect, vi } from 'vitest';
import { createDefinition } from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';
import * as Board from '../public/js/board.js';
import { DATA } from './fixtures.js';

const definition = createDefinition(DATA);
const create = () => definition.create({ players: [{ name: 'a' }, { name: 'b' }], random: () => 0.4 });
const send = (game, seat, command) => {
    let rejected = null;
    definition.actions.command({ game, seat, message: { command }, reject: (reason) => { rejected = reason; } });
    return rejected;
};

describe('遅れて届いた操作', () => {
    it('場面が進んだあとの同じ操作は、次の場面に当てない', () => {
        const game = create();
        while (game.state.pending || game.state.phase !== 'start') game.applyCommand(game.actor(), suggest(game, game.actor()));
        const seat = game.actor();
        const command = { type: 'next', seen: game.commands.length };
        expect(send(game, seat, command)).toBeNull();
        expect(send(game, seat, command)).toBe('場面が先に進みました');
        expect(game.state.phase).toBe('move');
        expect(send(game, seat, { type: 'next' })).toBeNull(); // 印のない古い画面
        expect(game.commands.at(-1).command).toEqual({ type: 'next' });
    });
});

describe('できることがないときの案内', () => {
    it('移せる札もアタックできるキャラもないときは、そう書く', () => {
        const game = create();
        while (game.state.pending || game.state.phase !== 'start') game.applyCommand(game.actor(), suggest(game, game.actor()));
        const seat = game.actor();
        const message = () => Board.message({ view: game.view(seat), cards: DATA.cards, can: true, who: () => '' });
        game.applyCommand(seat, { type: 'next' });
        expect(message()).toContain('移せる札はありません');
    });
});
