import { describe, it, expect, vi } from 'vitest';
vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));
import UI from '../public/js/ui.js';
import { DECK_SLOT } from '../public/js/game.js';

describe('表の札の二度押し', () => {
    it('補充された札は、二度押しの2回目では取らない。山・別の枠・キーボードは通す', () => {
        const ui = Object.create(UI.prototype);
        ui.myTurn = () => true;
        ui.send = vi.fn();
        ui.draw(2, 1);
        ui.draw(2, 2);
        expect(ui.send).toHaveBeenCalledTimes(1);
        ui.draw(3, 1);
        ui.draw(3, 0);
        ui.draw(DECK_SLOT, 1);
        ui.draw(DECK_SLOT, 2);
        expect(ui.send).toHaveBeenCalledTimes(5);
    });
});
