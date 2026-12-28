import { describe, it, expect } from 'vitest';
import Match from '../public/js/match.js';
import { suggest } from '../public/js/cpu-player.js';
import { planMoves } from '../public/js/moves.js';
import { CARDS, DECKS } from '../public/js/cards/index.js';

const player = (over = {}) => ({ hand: null, handCount: 3, deckCount: 40, life: [1, 2], front: [], energy: [], removed: [], outside: [], apRested: 0, ...over });
const view = (steps, mine, theirs) => ({ steps, you: 0, players: [player({ hand: [], ...mine }), player(theirs)] });
const card = (uid, over = {}) => ({ uid, id: 'x', rested: false, attacked: 0, blocked: 0, under: [], ...over });

describe('札の動き', () => {
    it('開いた直後と、追いつきと、進んでいないときは動かさない', () => {
        const before = view(1);
        expect(planMoves(null, before)).toEqual([]);
        expect(planMoves(before, view(1))).toEqual([]);
        expect(planMoves(before, view(9, { front: [card(5)] }))).toEqual([]);
    });

    it('登場・移動・レスト・アタック・退場', () => {
        const before = view(1, { hand: [card(5)], energy: [card(6)], front: [card(7), card(8)] });
        const after = view(2, { hand: [], front: [card(6), card(7, { rested: true, attacked: 1 })], energy: [card(5, { rested: true })], outside: [card(8)] });
        expect(planMoves(before, after).map(({ kind, uid }) => `${kind}${uid}`).sort()).toEqual(["attack7", "enter5", "leave8", "rest7", "shift6"]);
    });

    it('相手が引いた札とライフは、枚数だけ', () => {
        const moves = planMoves(view(1), view(2, {}, { handCount: 5, deckCount: 38, life: [2] }));
        expect(moves).toEqual([{ kind: 'draw', seat: 1, count: 2 }, { kind: 'life', seat: 1, count: 1 }]);
    });

    it('対局を通して、カード番号と、見えていない札の番号を持たない', () => {
        const match = new Match([{ name: 'a' }, { name: 'b' }], { seed: 7, deckIds: ['hunter', 'geass'], first: 0 }, { cards: CARDS, decks: DECKS });
        let before = match.view(0);
        for (let i = 0; i < 200 && !match.isOver(); i++) {
            const seat = match.actor();
            match.applyCommand(seat, suggest(match, seat));
            const after = match.view(0);
            const moves = planMoves(before, after);
            const secret = new Set([...match.state.players[1].hand, ...match.state.players[1].deck, ...match.state.players[1].life].map((each) => each.uid));
            expect(moves.filter((move) => secret.has(move.uid) && move.kind !== 'bounce')).toEqual([]);
            expect(JSON.stringify(moves)).not.toContain('UA0');
            before = after;
        }
    });
});
