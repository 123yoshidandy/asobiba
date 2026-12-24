import { describe, it, expect } from 'vitest';
import { createGame } from '../public/js/game.js';
import { emptyStats, unlockedStages } from '../public/js/stats.js';

// 画面のコードを読むための、最小の代わり
const el = () => ({ addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, style: { setProperty() {} }, querySelector: () => null, querySelectorAll: () => [] });
globalThis.MutationObserver = class { observe() {} };
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.document = { addEventListener() {}, getElementById: el, querySelector: () => null, querySelectorAll: () => [], documentElement: el(), head: el(), body: el(), createElement: el };
const { default: UI } = await import('../public/js/ui.js');

const clearStage1 = (inRace) => {
    const game = createGame(1, 'normal');
    game.stagesCleared = 1;
    const ui = Object.create(UI.prototype);
    Object.assign(ui, { game, inRace, stats: emptyStats(), toast() {}, addLog() {} });
    ui.onEvent({ type: 'clear', stage: 1, bonus: 600 });
    return ui.stats;
};

describe('ステージをクリアした時点の保存', () => {
    it('最後まで遊ばなくても、次のステージを選べる。回数は数えない', () => {
        const stats = clearStage1(false);
        expect(unlockedStages(stats, 'normal')).toBe(2);
        expect(stats.played).toBe(0);
    });

    it('オンラインでは残さない', () => {
        expect(unlockedStages(clearStage1(true), 'normal')).toBe(1);
    });
});
