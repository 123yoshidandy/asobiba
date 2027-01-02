import { describe, it, expect, vi } from 'vitest';
import '../../../packages/test-kit/solo-restart.js';
import UI from '../public/js/ui.js';
import { makeGame, standAt, setTurn } from './helpers.js';

describe('手番の見出しの名前', () => {
    it('建物の持ち主の名前を、HTML として読まれない形にする', () => {
        const game = makeGame(2);
        game.state.players[0].name = '<i>x';
        standAt(game, 0, 'A1');
        game.state.spots.A1 = { t: 'building', owner: 0, n: 1 };
        const ui = Object.assign(Object.create(UI.prototype), { view: { state: game.state, seat: 0 } });
        expect(ui.decision().title).toBe('&lt;i&gt;xの建物1');
    });
});

// A から先の区画を、記号を含む名前の人の建物にする
const withBuildings = (stage) => {
    const game = makeGame(2);
    game.state.players[0].name = '<i>x';
    setTurn(game, 0, stage);
    game.state.players[0].loc = 'A';
    game.state.spots.A1 = { t: 'building', owner: 0, n: 1 };
    return { game, ui: Object.assign(Object.create(UI.prototype), { view: { state: game.state, seat: 0 } }) };
};

describe('移動先のボタンの名前', () => {
    it('手番の移動先', () => {
        const { ui } = withBuildings('move');
        const { html } = ui.decision();
        expect(html).toContain('&lt;i&gt;xの建物1');
        expect(html).not.toContain('<i>x');
    });

    it('もう一度進むときの移動先', () => {
        const { game, ui } = withBuildings('act');
        game.state.turn.queue = [{ p: 'moveAgain', max: 3, optional: true }];
        const { html } = ui.decision();
        expect(html).toContain('&lt;i&gt;xの建物1');
        expect(html).not.toContain('<i>x');
    });
});
