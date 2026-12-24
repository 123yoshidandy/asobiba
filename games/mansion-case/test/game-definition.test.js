import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { movesFrom } from '../public/js/cards.js';

const create = (seed = 0.3) => definition.create({
    players: Array.from({ length: 4 }, (_, i) => ({ name: `P${i + 1}` })), settings: definition.settings.defaults(), random: () => seed
});

// 尋ねて、見せるところまで進める
function showOne(game) {
    for (const suspect of [0, 1, 2, 3, 4, 5]) {
        const room = movesFrom(game.players[0].room)[0];
        const hands = game.players.slice(1).flatMap(p => p.hand);
        if (!hands.includes(suspect)) continue;
        game.applyCommand(0, { type: 'ask', room, suspect, tool: 6 });
        const card = game.showable(game.responder)[0];
        const shower = game.responder;
        game.applyCommand(shower, { type: 'show', card });
        return { shower, card };
    }
    throw new Error('尋ねられる札がない');
}

describe('オンライン対戦のゲームの定義', () => {
    it('手札は本人の分だけ。答えとシードは入らない', () => {
        const game = create();
        for (const player of game.players) {
            const view = definition.view(game, player.id);
            expect(view.hand).toEqual(player.hand);
            expect(view.players.every(p => p.hand === null)).toBe(true);
            expect(view.solution).toBe(null);
            expect(JSON.stringify(view)).not.toContain('seed');
        }
    });

    it('見せた札は、見せた人と見せられた人のビューにだけ入る', () => {
        const game = create();
        const { shower, card } = showOne(game);
        for (const player of game.players) {
            const view = definition.view(game, player.id);
            expect(view.events[0].card).toBe(player.id === 0 || player.id === shower ? card : null);
        }
        const watching = definition.spectatorView(game);
        expect(watching.events[0].card).toBe(null);
        expect(watching.hand).toEqual([]);
    });

    it('伏せた札だけが違う卓は、ほかの席と観戦のビューが同じになる', () => {
        const a = create();
        const b = create();
        const { shower, card } = showOne(a);
        showOne(b);
        const other = [1, 2, 3].find(seat => seat !== shower);
        b.events[0].card = card === 0 ? 1 : 0;
        b.solution = [...b.solution].reverse();
        expect(createGameView(b, other)).toEqual(createGameView(a, other));
        expect(createGameView(b, null)).toEqual(createGameView(a, null));
    });
});
