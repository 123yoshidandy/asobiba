// 部屋の選びを外したとき、残る部屋
import { describe, it, expect, vi } from 'vitest';
import { createFarm, canRoom } from '../public/js/farm.js';

vi.stubGlobal('document', { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null });
vi.stubGlobal('window', { addEventListener() {} });
vi.stubGlobal('MutationObserver', class { observe() {} });
vi.mock('../public/js/music.js', () => ({ music: { play() {} } }));
const { default: UI } = await import('../public/js/ui.js');

// マスを順に押して、最後に残る部屋の選び
function pick(...cells) {
    const farm = createFarm();
    const ui = { sel: { mode: 'build', tool: 'room', rooms: [], stables: [] }, myTurn: () => true, me: () => ({ farm }), render() {}, toast() {} };
    for (const c of cells) UI.prototype.tapCell.call(ui, c);
    return ui.sel.rooms;
}
// 送る順に1つずつ、建てられるか（ルールの判定と同じ見方）
const buildable = (rooms) => rooms.every((c, i) => canRoom(createFarm(), c, rooms.slice(0, i)));

describe('選んだ部屋を1つ外す', () => {
    it('支えを失った部屋は、その先もまとめて外れる', () => {
        expect(pick(6, 7, 8, 6)).toEqual([]);
    });

    it('後から選んだ部屋の隣で支えられる部屋は残り、送る順に建てられる', () => {
        const rooms = pick(6, 7, 11, 12, 6);
        expect([...rooms].sort((a, b) => a - b)).toEqual([7, 11, 12]);
        expect(buildable(rooms)).toBe(true);
    });
});
