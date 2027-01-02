import { describe, it, expect } from 'vitest';
import { detail, handOf, hintSelection, hintText, message, onTap, pileDialog, renderActions, renderTable, resultRows } from '../public/js/board.js';
import { createGameView } from '../public/js/game-view.js';
import { baseOf } from '../public/js/match.js';
import { POINT } from '../public/js/cards.js';
import { runCpuStep, suggest, PROFILES } from '../public/js/cpu-player.js';
import { N, facing, makeGame } from './helpers.js';

const who = (seat) => `席${seat}`;
const viewOf = (match, seat) => {
    const game = makeGame(1);
    game.match = match;
    return createGameView(game, seat);
};

describe('盤', () => {
    it('どの局面・どの席でも描け、ヒントの手を選ぶと、同じ手を送るボタンが出る', () => {
        const game = makeGame(4);
        for (let i = 0; i < 400 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const view = createGameView(game, seat);
            const hint = suggest(game, seat);
            const ctx = { view, can: true, sel: hintSelection(hint, view), hint, who };
            expect(renderTable(ctx)).not.toMatch(/undefined|NaN/);
            expect(`${detail(ctx)}${message(ctx)}${hintText(hint, view)}`).not.toMatch(/undefined|NaN/);
            if (hint.type !== 'lost') expect(renderActions(ctx)).toContain(JSON.stringify(hint));
            [1 - seat, null].forEach(you => {
                expect(renderTable({ view: createGameView(game, you), can: false, sel: {}, hint: null, who })).not.toMatch(/undefined|NaN/);
            });
            runCpuStep(game, seat, PROFILES.normal);
        }
        const view = createGameView(game, 0);
        expect(renderTable({ view, can: false, sel: {}, hint: null, who })).not.toMatch(/undefined|NaN/);
        expect(resultRows(view)[0].seat).toBe(game.winners[0]);
    }, 60000);

    it('ブロックは、同じ名前を選び直し、3人を超えたら最後の1人と入れ替わる', () => {
        const m = facing(5, { hand: [N(2), N(2), N(5), N(6), N(8)] });
        Object.assign(m, { phase: 'block', wait: 'enter' });
        const view = viewOf(m, 1);
        const hand = handOf(view);
        const sel = {};
        const tap = (index) => onTap({ dataset: { tap: 'card', index: String(index) } }, { view, sel, can: true });
        [0, 1, 2, 3, 4].forEach(tap);
        expect(sel.picks.map(i => hand[i])).toEqual([N(2), N(5), N(8)]);
    });

    it('重なった札は、キャラとガッツを上から見せる', () => {
        const m = facing(5, { hand: [N(2)], court: { attack: [N(6), N(4)] } });
        const { html } = pileDialog(viewOf(m, 0), 1, 'attack', who);
        expect(html.indexOf('灰羽')).toBeLessThan(html.indexOf('山本'));
        expect(html).toContain('ガッツ');
    });
});

describe('エリアの合計', () => {
    it('ブロックは、センターとサイドの数を足す', () => {
        const code = POINT.block.findIndex((n) => n !== null);
        expect(baseOf({ court: { block: [code] }, wing: [code] }, 'block')).toBe(POINT.block[code] * 2);
    });

    it('ロストの確認は、セットカードがなければ、試合に負けることを伝える', () => {
        const view = createGameView(makeGame(1), 0);
        const textWith = (setCount) => {
            view.players[view.turn].setCount = setCount;
            return detail({ view, can: true, sel: { giveUp: true }, who });
        };
        expect(textWith(1)).toContain('セットカード1枚を手札に加えます');
        expect(textWith(0)).toContain('この試合は負けです');
    });
});
