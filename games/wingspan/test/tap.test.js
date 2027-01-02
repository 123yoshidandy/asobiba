import { describe, it, expect, vi } from 'vitest';
vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));
vi.stubGlobal('location', { search: '' }); // ui.js が読み込みのときに使う
const { default: UI } = await import('../public/js/ui.js');

describe('餌ダイスの二度押し', () => {
    it('取って詰まった次のダイスは、二度押しの2回目では取らない。別のダイスとキーボードは通す', () => {
        const ui = Object.create(UI.prototype);
        ui.view = { feeder: ['seed', 'fish', 'fruit'] };
        ui.myDecision = () => ({ kind: 'food' });
        ui.send = vi.fn();
        const press = (die, detail) => ui.onDie({ detail, target: { closest: () => ({ dataset: { die: String(die) } }) } });
        press(0, 1);
        press(0, 2);
        expect(ui.send).toHaveBeenCalledTimes(1);
        press(1, 1);
        press(0, 0);
        expect(ui.send).toHaveBeenCalledTimes(3);
    });
});
