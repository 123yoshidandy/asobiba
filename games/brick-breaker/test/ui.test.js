import { describe, it, expect, vi } from 'vitest';
import { isStill } from '../public/js/render.js';
import { createGame } from '../public/js/game.js';
import { emptyStats, unlockedStages } from '../public/js/stats.js';

// 画面のコードを読むための、最小の代わり
const el = () => ({ addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, style: { setProperty() {} }, querySelector: () => null, querySelectorAll: () => [] });
globalThis.MutationObserver = class { observe() {} };
globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.document = { addEventListener() {}, getElementById: el, querySelector: () => null, querySelectorAll: () => [], documentElement: el(), head: el(), body: el(), createElement: el };
const { music } = await import('../public/js/music.js');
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

describe('続けて遊ぶときの音', () => {
    it('前の回のフレーム数の控えを戻すので、2局目の初めから鳴る', () => {
        const play = vi.spyOn(music, 'play').mockImplementation(() => {});
        const ui = Object.create(UI.prototype);
        ui.resetSounds();
        ui.game = { frame: 5000 };
        ui.playOnce('wall', 'wall');
        ui.playOnce('wall', 'wall'); // 同じフレームでは重ねない
        expect(play).toHaveBeenCalledTimes(1);
        ui.resetSounds();
        ui.game = { frame: 10 };
        ui.playOnce('wall', 'wall');
        expect(play).toHaveBeenCalledTimes(2);
        play.mockRestore();
    });
});

describe('描き直しを止める条件', () => {
    const fx = { flash: [], particles: [] };
    it('一時停止中と終わったあとで、光り・かけら・揺れがないときだけ止める', () => {
        expect(isStill({ paused: false, phase: 'play', shake: 0, fx })).toBe(false);
        expect(isStill({ paused: true, phase: 'play', shake: 0, fx })).toBe(true);
        expect(isStill({ paused: false, phase: 'over', shake: 2, fx })).toBe(false);
        expect(isStill({ paused: false, phase: 'won', shake: 0, fx: { ...fx, particles: [{}] } })).toBe(false);
    });
});
