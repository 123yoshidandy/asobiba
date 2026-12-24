// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
import { renderHelpPictures } from '../public/js/help-pictures.js';
import { makeGame } from './helpers.js';

const picture = (name) => {
    const el = { dataset: { pic: name }, innerHTML: '' };
    renderHelpPictures({ querySelectorAll: () => [el] });
    return el.innerHTML;
};

describe('画面', () => {
    it('遊び方の図の説明に出る札は、図に描いてある', () => {
        const suits = { '♠': 'スペード', '♥': 'ハート', '♦': 'ダイヤ', '♣': 'クラブ' };
        for (const name of ['reach', 'stack']) {
            const html = picture(name);
            const named = [...html.matchAll(/([♠♥♦♣])(10|[2-9AJQK])/g)];
            expect(named.length).toBeGreaterThan(0);
            for (const [, mark, rank] of named) expect(html).toContain(`aria-label="${suits[mark]}の${rank}`);
        }
    });

    it('ヒントの枠は、動かせる札の枠に上書きされない', () => {
        const css = readFileSync(new URL('../public/css/style.css', import.meta.url), 'utf8');
        expect(css.indexOf('.card.recommended .card-face')).toBeGreaterThan(css.indexOf('.card.movable .card-face'));
    });

    it('1手も動かしていないときのヒントは、「1手戻す」をすすめない', async () => {
        const ui = Object.assign(Object.create(UI.prototype), {
            game: makeGame('S2 H5 D9 CK'), session: { hints: 0 }, locked: false, clearHint() {}, updateMarks() {}, updateActions() {}, persist() {}, toast: vi.fn()
        });
        await ui.showHint();
        expect(ui.toast.mock.calls[0][0]).toContain('新しいゲームを始めてください');
        expect(ui.toast.mock.calls[0][0]).not.toContain('1手戻す');
    });

    it('行き詰まりの窓を閉じたあとに札を押すと、窓をもう一度出す', () => {
        const ui = Object.assign(Object.create(UI.prototype), {
            game: makeGame('S2 H5 D9 CK'), session: {}, selected: null, locked: false, hinted: [], showStuck: vi.fn(), shake: vi.fn()
        });
        ui.tapPile(1);
        expect(ui.showStuck).toHaveBeenCalledTimes(1);
        expect(ui.shake).not.toHaveBeenCalled();
    });
});
