import { describe, it, expect, vi, beforeAll } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { suggest } from '../public/js/cpu-player.js';
import { players } from './helpers.js';

const els = new Map();
let marked = null;
const el = (selector) => {
    if (!els.has(selector)) {
        els.set(selector, { innerHTML: '', textContent: '', style: { setProperty() {} }, classList: { add(c) { if (c === 'suggested') marked = selector; }, toggle() {} } });
    }
    return els.get(selector);
};
let UI;
beforeAll(async () => {
    vi.stubGlobal('MutationObserver', class { observe() {} });
    vi.stubGlobal('window', { addEventListener: () => {} });
    vi.stubGlobal('document', { getElementById: () => null, querySelector: el, querySelectorAll: () => [], addEventListener: () => {}, documentElement: { classList: { add() {}, toggle() {} } } });
    UI = (await import('../public/js/ui.js')).default;
});

// おすすめの手を画面に出したとき、光った所（なければ null）
function spot(game, seat, command) {
    const ui = Object.create(UI.prototype);
    ui.view = createGameView(game, seat);
    ui.controller = { isOnline: false };
    ui.moveCard = command.type === 'move' ? command.card ?? null : null;
    ui.hint = { at: ui.hintKey(), command };
    marked = null;
    ui.renderMe();
    ui.renderPrompt();
    ui.markHint();
    return marked;
}

describe('ヒントの印', () => {
    it('対局の終わりまで、どのおすすめの手にも印が付く', () => {
        const game = new Game(players(3), { seed: 1 });
        for (let n = 0; n < 600 && !game.isOver(); n++) {
            const seat = game.actors()[0];
            const command = suggest(game, seat);
            expect([command, spot(game, seat, command)]).toEqual([command, expect.any(String)]);
            expect(game.applyCommand(seat, command)).toBe(true);
        }
    });

    it('手札のカードを使うおすすめは、自分の欄のカードが光る', () => {
        const game = new Game(players(2), { seed: 1 });
        const seat = game.actors()[0];
        game.players[seat].cards = ['lira5'];
        expect(spot(game, seat, { type: 'bonus', card: 'lira5' })).toBe('#me .hand-card[data-index="0"]');
    });
});
