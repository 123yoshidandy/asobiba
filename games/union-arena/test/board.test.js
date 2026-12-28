import { describe, it, expect } from 'vitest';
import Match from '../public/js/match.js';
import { freeAp, totalEnergy } from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';
import { buttonsFor, detail, hintSelection, hintText, message, onTap, renderTable, resultRows } from '../public/js/board.js';
import { DATA } from './fixtures.js';

const { cards } = DATA;
const who = (seat) => `席${seat}`;
const contextOf = (match, seat, extra) => ({ view: match.view(seat), cards, sel: {}, can: false, hint: null, who, ...extra });
const newMatch = (seed) => new Match([{ name: 'a' }, { name: 'b' }], { seed, deckIds: ['test-a', 'test-b'], first: 0 }, DATA);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// まとめて選ぶ順と、移動で選ぶ順は問わない
const sorted = (action) => ({ ...action, ...(action.picks && { picks: [...action.picks].sort() }), ...(action.uids && { uids: [...action.uids].sort() }) });

describe('盤', () => {
    it.each([1, 2, 3])('どの局面でも描け、ヒントの手は画面のボタンから送れる（シード %i）', (seed) => {
        const match = newMatch(seed);
        for (let i = 0; i < 3000 && !match.isOver(); i++) {
            const seat = match.actor();
            const action = suggest(match, seat);
            const view = match.view(seat);
            const ctx = contextOf(match, seat, { can: true, sel: hintSelection(action), hint: action });
            expect(renderTable(ctx) + detail(ctx) + message(ctx) + hintText(action, view, cards)).not.toMatch(/undefined|NaN/);
            const found = buttonsFor(ctx).some((entry) => entry.command && same(sorted(entry.command), sorted(action)));
            expect(found, JSON.stringify(action)).toBe(true);
            expect(renderTable(contextOf(match, 1 - seat))).not.toMatch(/undefined|NaN/);
            expect(renderTable(contextOf(match, null))).not.toMatch(/undefined|NaN/);
            expect(match.applyCommand(seat, action), match.lastError).toBe(true);
        }
        expect(resultRows(match.view(0))[0].seat).toBe(match.state.winner);
    }, 60000);

    it('相手の手札の中身は描かない', () => {
        const match = newMatch(4);
        const html = renderTable(contextOf(match, 0));
        for (const card of match.state.players[1].hand) expect(html).not.toContain(`data-uid="${card.uid}"`);
    });

    it('手札を押すと選び、もう一度押すと外す', () => {
        const match = newMatch(5);
        const ctx = contextOf(match, 0, { can: true });
        const [{ uid }] = ctx.view.players[0].hand;
        onTap(uid, ctx);
        expect(ctx.sel.uids).toEqual([uid]);
        onTap(uid, ctx);
        expect(ctx.sel.uids).toEqual([]);
    });
});

describe('欄の数', () => {
    it('残りの AP と発生エナジーの合計', () => {
        expect(freeAp({ ap: 3, apRested: 1 })).toBe(2);
        expect(totalEnergy({ cards: { a: { color: 'g', energy: 1 } }, players: [{ energy: [{ id: 'a' }, { id: 'a' }], front: [] }] }, 0)).toBe(2);
    });
});
