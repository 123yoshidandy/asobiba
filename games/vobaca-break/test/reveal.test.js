import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { suggest } from '../public/js/cpu-player.js';
import { freshPlays, trimQueue, revealMs, revealHtml } from '../public/js/reveal.js';
import { skillTextOf } from '../public/js/cards.js';
import { makeGame, K, N } from './helpers.js';

const play = (seq, seat = 0, kind = 'enter') => ({ seq, seat, kind, area: 'serve', cards: [K(1)] });

// おすすめの手で、n 回まで進める
function advance(game, n) {
    for (let i = 0; i < n && !game.isOver(); i++) {
        const seat = game.actors()[0];
        expect(game.applyCommand(seat, suggest(game, seat))).toBe(true);
    }
    return game;
}

describe('出した札の表示', () => {
    it('開いた直後・別の対戦・まとめて届いた分は出さない', () => {
        expect(freshPlays(null, [play(1), play(2)])).toEqual({ show: [], seen: 2 });
        expect(freshPlays(5, [play(1)])).toEqual({ show: [], seen: 1 });
        expect(freshPlays(1, [play(2), play(3), play(4)])).toEqual({ show: [], seen: 4 });
        expect(freshPlays(3, [])).toEqual({ show: [], seen: 0 });
    });

    it('増えた分だけを順に出し、たまりすぎたら古いものを省く', () => {
        expect(freshPlays(1, [play(1), play(2)])).toEqual({ show: [play(2)], seen: 2 });
        expect(freshPlays(2, [play(1), play(2)])).toEqual({ show: [], seen: 2 });
        expect(trimQueue([1, 2, 3])).toEqual([2, 3]);
    });

    it('相手のイベントは、自分のキャラより長く出す', () => {
        expect(revealMs(play(1, 1, 'event'), 0)).toBeGreaterThan(revealMs(play(1, 0, 'enter'), 0));
        expect(revealMs(play(1, 0, 'enter'), null)).toBe(revealMs(play(1, 1, 'enter'), 0));
    });

    it('イベントは効果の文を出し、キャラは出した段の数を出す', () => {
        const event = revealHtml({ seq: 1, seat: 1, kind: 'event', area: 'receive', cards: [N(11)] }, 'CPU');
        expect(event).toContain(skillTextOf(N(11)));
        expect(event).toContain('レシーブで使用');
        expect(revealHtml(play(1), 'あなた')).toContain('サーブに登場');
    });

    it('登場が記録され、記録から同じものを再現できる。ビューには公開の札だけが入る', () => {
        const game = advance(makeGame(3), 40);
        expect(game.playCount).toBeGreaterThan(0);
        expect(game.plays.length).toBeLessThanOrEqual(4);
        const back = Game.replay(game.persist().players, game.persist().options, game.persist().commands);
        expect(back.plays).toEqual(game.plays);
        const view = createGameView(game, null);
        expect(view.plays).toEqual(game.plays);
        view.plays.forEach(p => expect(Object.keys(p).sort()).toEqual(['area', 'cards', 'kind', 'seat', 'seq']));
    });
});
