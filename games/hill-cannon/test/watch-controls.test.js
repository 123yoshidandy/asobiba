import { describe, it, expect, vi, beforeAll } from 'vitest';
import definition from '../server/src/game-definition.js';

// 画面の代わりの空の部品（名前ごとに同じものを返す）
const parts = new Map();
const find = (key) => parts.get(key) ?? parts.set(key, { style: {}, setAttribute() {}, classList: { toggle() {} } }).get(key);
let UI;
beforeAll(async () => {
    vi.stubGlobal('MutationObserver', class { observe() {} });
    vi.stubGlobal('document', {
        getElementById: find,
        querySelector: () => null,
        querySelectorAll: (selector) => (selector.includes('.control-row') ? [find('angle-row'), find('power-row'), find('weapon'), find('fire')] : []),
        addEventListener: () => {},
        documentElement: {}
    });
    UI = (await import('../public/js/ui.js')).default;
});

const watchedView = () => {
    const players = [{ name: 'あお', isCPU: true }, { name: 'べに', isCPU: true }];
    const game = definition.create({ players, settings: definition.settings.defaults(), random: () => 0.5 });
    return definition.spectatorView(game, { since: 0 });
};

describe('観戦の操作の欄', () => {
    it('観戦者には、角度・力・弾・撃つを出さない', () => {
        const ui = Object.assign(Object.create(UI.prototype), { view: watchedView(), anim: null, queue: [], weapon: 'normal', aims: new Map() });
        ui.renderControls();
        expect(['angle-row', 'power-row', 'weapon', 'fire'].map(key => find(key).style.visibility)).toEqual(['hidden', 'hidden', 'hidden', 'hidden']);
    });
});
