import { describe, it, expect, vi } from 'vitest';

// 画面のモジュールは読み込むときに音の切り替えボタンを探すので、最小の代役を置いてから読む
const elements = { 'team-send': {}, 'team-left': {} };
vi.stubGlobal('document', { addEventListener() {}, querySelectorAll: () => [], getElementById: (id) => elements[id] ?? null });
vi.stubGlobal('window', { addEventListener() {} });
vi.stubGlobal('MutationObserver', class { observe() {} });
const { default: UI } = await import('../public/js/ui.js');

describe('編成を決める間に、相手が部屋を出たとき', () => {
    it('「この編成で対戦」は押せず、理由を出す。部屋が戻れば、また押せる', () => {
        const net = { lobby: { status: 'ended', forfeit: { seat: 1 } } };
        const ui = { controller: { isOnline: true, net }, view: { phase: 'setup' }, renderPanel: vi.fn(), opponentLeft: UI.prototype.opponentLeft };
        UI.prototype.showOpponentLeft.call(ui);
        expect(elements['team-send'].disabled).toBe(true);
        expect(elements['team-left'].hidden).toBe(false);
        net.lobby = { status: 'playing' };
        UI.prototype.showOpponentLeft.call(ui);
        expect(elements['team-send'].disabled).toBe(false);
        expect(elements['team-left'].hidden).toBe(true);
    });
});
