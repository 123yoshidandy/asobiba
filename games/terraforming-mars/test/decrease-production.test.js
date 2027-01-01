import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { players, ok, ng, started, give } from './helpers.js';

// 手番の人に熱の罠（熱の生産を2減らす）を持たせる
function table() {
    const game = started(2);
    give(game, 0, 'heatTrappers');
    game.players[0].res.mc = 40;
    return game;
}
const play = (game) => ({ type: 'play', card: 'heatTrappers', pay: game.autoPay(0, 'heatTrappers') });

describe('生産を減らすカード', () => {
    it('必要な数を減らせる人がいなければ出せない。版のない保存は出せる', () => {
        const game = table();
        expect(game.playBlock(0, 'heatTrappers')).toBe('生産を減らせる人がいません');
        ng(game, 0, play(game));
        game.rules = 1;
        ok(game, 0, play(game));
    });

    it('ほかにいなければ、自分の生産を減らす', () => {
        const game = table();
        game.players[0].prod.heat = 2;
        ok(game, 0, play(game));
        expect(game.decision.options).toEqual([0]);
        ok(game, 0, { type: 'target', seat: 0 });
        expect(game.players[0].prod.heat).toBe(0);
    });

    it('新しいゲームは版2。版のない記録は版1で再現する', () => {
        const game = new Game(players(2), { seed: 3 });
        expect(game.options.rules).toBe(2);
        expect(Game.replay(players(2), { seed: 3 }, []).rules).toBe(1);
    });
});
