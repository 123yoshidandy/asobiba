import { describe, it, expect } from 'vitest';
import { decide, PROFILES, normalizeLevel } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import Game from '../public/js/game.js';
import { playMatch, villageRate } from '../scripts/cpu-match.mjs';
import { makeGame, seatsOf, playNight } from './helpers.js';

describe('CPU', () => {
    it('知らない強さは、ふつうに読み替える', () => {
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('?')).toBe('normal');
    });

    it.each(Object.keys(PROFILES))('%s どうしで、どの人数でも最後まで進み、記録から再現できる', (level) => {
        for (let count = 5; count <= 9; count++) {
            const game = playMatch({ count, village: level, wolf: level, seed: count * 13 });
            expect(game.isOver(), `${count}人`).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(Game.replay(saved.players, saved.options, saved.commands).winners).toEqual(game.winners);
        }
    });

    it('ほかの人の役を入れ替えても、見えるものが同じなら同じ手になる', () => {
        const game = makeGame(11, 7);
        playNight(game);
        const seat = game.actors()[0];
        const [wolf] = seatsOf(game, 'wolf').filter(id => id !== seat);
        const [villager] = seatsOf(game, 'villager').filter(id => id !== seat);
        if (game.players[seat].role === 'wolf') return;
        const before = decide(createGameView(game, seat), 'strong');
        [game.players[wolf].role, game.players[villager].role] = ['villager', 'wolf'];
        expect(decide(createGameView(game, seat), 'strong')).toEqual(before);
    });

    it.each([5, 6, 7, 8, 9])('%i人：同じ強さどうしなら、村の勝率は 35〜65%%', (count) => {
        for (const level of Object.keys(PROFILES)) {
            const rate = villageRate({ games: 1000, count, village: level, wolf: level });
            expect(rate, level).toBeGreaterThan(0.35);
            expect(rate, level).toBeLessThan(0.65);
        }
    });

    it.each([7, 8, 9])('%i人：同じ役なら、つよいはふつうより勝つ', (count) => {
        const rate = (village, wolf) => villageRate({ games: 1000, count, village, wolf });
        const base = rate('normal', 'normal');
        expect(rate('strong', 'normal')).toBeGreaterThan(base);
        expect(rate('normal', 'strong')).toBeLessThan(base);
    });
});
