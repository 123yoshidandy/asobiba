import { describe, it, expect } from 'vitest';
import { decide, normalizeLevel, LEVELS } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { knowledge, holder } from '../public/js/deduce.js';
import Game from '../public/js/game.js';
import { playMatch, winRate } from '../scripts/cpu-match.mjs';
import { makeGame, playOut } from './helpers.js';

describe('CPU', () => {
    it('知らない強さは、ふつうに読み替える', () => {
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('?')).toBe('normal');
    });

    it.each(Object.keys(LEVELS))('%s どうしで、どの人数でも最後まで進み、記録から再現できる', (level) => {
        for (let count = 3; count <= 6; count++) {
            const game = playMatch({ count, levels: Array(count).fill(level), seed: count * 13 });
            expect(game.isOver(), `${count}人`).toBe(true);
            expect(game.events.filter(e => e.t === 'accuse' && !e.ok)).toEqual([]);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(Game.replay(saved.players, saved.options, saved.commands).winners).toEqual(game.winners);
        }
    });

    it('消し込みは、本当の配り方と食い違わない', () => {
        const game = makeGame(5, 4);
        for (let i = 0; i < 20 && !game.isOver(); i++) playOut(game, 'strong', 1);
        const state = knowledge(createGameView(game, game.actors()[0] ?? 0), 'full');
        for (let card = 0; card < 21; card++) {
            const truth = game.players.find(p => p.hand.includes(card))?.id ?? state.env;
            expect(state.can[card][truth], `札 ${card}`).toBe(true);
            if (holder(state, card) !== null) expect(holder(state, card)).toBe(truth);
        }
    });

    it('見えるものが同じなら、伏せた札が違っても同じ手になる', () => {
        const game = makeGame(11);
        const view = createGameView(game, 0);
        const before = decide(view, 'strong');
        game.solution = [...game.solution].reverse();
        expect(decide(createGameView(game, 0), 'strong')).toEqual(before);
    });

    it('つよいは、ふつうの中で公平な割合より多く勝つ', () => {
        expect(winRate({ games: 40, count: 4, first: 'strong', rest: 'normal' })).toBeGreaterThan(0.35);
    });
});
