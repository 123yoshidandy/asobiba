import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
import { createGame } from '../public/js/game.js';

// 音は鳴らさない
vi.mock('../public/js/music.js', () => ({ music: { play: () => {} }, playSong: () => {} }));

// 画面の作り（DOM）は使わず、操作だけを本物の UI で動かす
function screen(state) {
    const ui = Object.create(UI.prototype);
    Object.assign(ui, { state, builtAt: -Infinity, playing: () => true, persist: () => {}, refresh: () => {}, addLog: () => {}, toast: () => {} });
    return ui;
}

describe('二度押し', () => {
    it('強くした直後の2回目の押しは受け付けない（キーボードは受け付ける）', () => {
        const state = createGame();
        state.gold = 999;
        state.towers.push({ x: 0, y: 0, kind: 'rapid', lv: 1, cd: 0, spent: 50 });
        const ui = screen(state);
        expect(ui.command({ type: 'upgrade', x: 0, y: 0 })).toBe(true);
        expect(ui.justBuilt({ detail: 2 })).toBe(true);
        expect(ui.justBuilt({ detail: 0 })).toBe(false);
    });
});
