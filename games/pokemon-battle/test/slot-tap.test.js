// コマを押した2回目が、開いたばかりの窓の技や持ち物に当たらないこと
import { describe, it, expect, vi } from 'vitest';

const body = {};
vi.stubGlobal('document', { addEventListener() {}, querySelectorAll: () => [], getElementById: (id) => (id === 'sheet-body' ? body : null) });
vi.stubGlobal('window', { addEventListener() {} });
vi.stubGlobal('MutationObserver', class { observe() {} });
vi.mock('../public/js/music.js', () => ({ music: { play() {} } }));
const { default: UI } = await import('../public/js/ui.js');
const { defaultTeam } = await import('../public/js/team.js');

describe('二度押し', () => {
    it('窓を開いた直後は、持ち物を変えない', () => {
        const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
        const team = defaultTeam();
        team[0] = { ...team[0], item: 'x' };
        const ui = Object.assign(Object.create(UI.prototype), { team, moving: null, openSheet() {} });
        ui.openSlot(0);
        const tap = () => body.onclick({ detail: 1, target: { closest: (s) => (s === '[data-item]' ? { dataset: { item: '' }, disabled: false } : null) } });
        now.mockReturnValue(1200);
        tap();
        expect(ui.edit.item).toBe('x');
        now.mockReturnValue(1600);
        tap();
        expect(ui.edit.item).toBe(null);
    });
});
