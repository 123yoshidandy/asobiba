import { describe, it, expect, vi } from 'vitest';

// 画面の土台と音は DOM が要るので、代わりを使う
vi.mock('../public/js/base-ui.js', () => ({ default: class {}, $: () => null, escapeHtml: (s) => s }));
vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));
vi.mock('../public/js/cpu-levels.js', () => ({ cpuLevelSetting: () => ({}), mountLevelNote: () => {}, createNormalizeLevel: () => () => 'normal' }));
const { default: UI } = await import('../public/js/ui.js');

const status = (effect, moves) => UI.prototype.statusText.call({
    view: { over: false, seat: 0, current: 0 },
    card: { effect, times: 2 },
    draft: { placing: false, moves, from: null, region: null, seat: null, who: null },
    nameOf: () => 'あなた'
}, true);

describe('駒を移す札の案内', () => {
    it('移す回数を使い切ったら、決定を案内する', () => {
        expect(status('move', [[0, 1], [1, 2]])).toBe('よければ「決定」');
        expect(status('push', [[0, 1, 1], [1, 2, 1]])).toBe('よければ「決定」');
        expect(status('move', [[0, 1]])).toBe('動かす自分の駒の郷（あと1回）');
    });
});
