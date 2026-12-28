import { describe, it, expect } from 'vitest';
import Match from '../public/js/match.js';
import { suggest } from '../public/js/cpu-player.js';
import { renderTable } from '../public/js/board.js';
import { cardHtml } from '../public/js/art.js';
import { artUrl, loadArt, readyArt } from '../public/js/card-art.js';
import { freshPlays } from '../public/js/reveal.js';
import { CARDS, DECKS } from '../public/js/cards/index.js';

const DATA = { cards: CARDS, decks: DECKS };
const ids = Object.keys(CARDS);
const who = (seat) => `席${seat}`;

// すぐ読める画像の代わり
class Loaded {
    set src(url) { this.url = url; this.onload(); }
}

const newMatch = () => new Match([{ name: 'a' }, { name: 'b' }], { seed: 7, deckIds: ['hunter', 'geass'], first: 0 }, DATA);
const contextOf = (match, seat) => ({ view: match.view(seat), cards: CARDS, sel: {}, can: false, hint: null, who });

describe('カードの絵', () => {
    it('36種すべてに、小さい絵と大きい絵の URL がある', () => {
        expect(ids).toHaveLength(36);
        for (const size of ['small', 'large']) expect(new Set(ids.map((id) => artUrl(id, size))).size).toBe(36);
        expect(ids.every((id) => artUrl(id).startsWith('https://'))).toBe(true);
    });

    it('取得先が空なら、何も読まず、文字の札になる', () => {
        expect(ids.map((id) => artUrl(id, 'small', ''))).toEqual(ids.map(() => ''));
        const asked = [];
        loadArt(ids, { base: '', ImageClass: class { set src(url) { asked.push(url); } } });
        expect(asked).toEqual([]);
        expect(readyArt(ids[0])).toBe('');
        expect(cardHtml(CARDS[ids[0]], { id: ids[0] })).not.toContain('<img');
    });

    it('読めた札だけ絵になる。読めない札は文字のまま', () => {
        loadArt([ids[1]], { ImageClass: class { set src(url) { this.onerror(url); } } });
        expect(cardHtml(CARDS[ids[1]], { id: ids[1] })).not.toContain('<img');
        loadArt([ids[1]], { ImageClass: Loaded });
        const html = cardHtml(CARDS[ids[1]], { id: ids[1] });
        expect(html).toContain(artUrl(ids[1]));
        expect(html).toContain('aria-label=');
    });

    it('相手の手札・山札・ライフの絵は、画面に出ない', () => {
        loadArt(ids, { ImageClass: Loaded });
        const match = newMatch();
        for (let i = 0; i < 60 && !match.isOver(); i++) {
            for (const seat of [0, 1, null]) {
                const view = match.view(seat);
                const open = view.players.flatMap((player) => [...(player.hand ?? []), ...player.front, ...player.energy]);
                const shown = [...open, ...(view.pending?.card ? [view.pending.card] : []), ...(view.pending?.cards ?? []),
                    ...view.players.flatMap((player) => [...player.outside, ...player.removed])];
                const allowed = new Set(shown.map((card) => artUrl(card.id)));
                const used = renderTable(contextOf(match, seat)).match(/https:[^"]+\.jpg/g) ?? [];
                expect(used.filter((url) => !allowed.has(url))).toEqual([]);
            }
            const seat = match.actor();
            match.applyCommand(seat, suggest(match, seat));
        }
    });

    it('出した札の出来事は、開いた直後と追いつきでは出さない', () => {
        const plays = [1, 2, 3, 4].map((seq) => ({ seq }));
        expect(freshPlays(null, plays)).toEqual({ show: [], seen: 4 });
        expect(freshPlays(0, plays)).toEqual({ show: [], seen: 4 });
        expect(freshPlays(3, plays)).toEqual({ show: [{ seq: 4 }], seen: 4 });
    });
});
