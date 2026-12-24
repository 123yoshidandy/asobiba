// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import UI from '../public/js/ui.js';

describe('山札を閉じるのは2回押し', () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
    afterEach(() => vi.useRealTimers());

    const open = () => {
        const sent = [];
        const view = { phase: 'play', round: 1, turn: 0, you: 0, hand: ['AH', 'KS'], legal: ['AH', 'KS'], canClose: true };
        const ui = Object.assign(Object.create(UI.prototype), {
            view, queue: [], timer: null, paused: false, stepping: false, picked: null, closeArm: null,
            controller: { send: command => sent.push(command) }, renderActions: () => {}
        });
        return { ui, sent };
    };

    it('1回目は閉じない。続けざまの2回目は数えず、間を置いた2回目で閉じる', () => {
        const { ui, sent } = open();
        ui.act('close', { detail: 1 });
        ui.act('close', { detail: 2 });
        expect(sent).toEqual([]);
        vi.advanceTimersByTime(500);
        ui.act('close', { detail: 1 });
        expect(sent).toEqual([{ type: 'close' }]);
    });

    it('キーボード（detail 0）は、すぐの2回目も通す', () => {
        const { ui, sent } = open();
        ui.act('close', { detail: 0 });
        ui.act('close', { detail: 0 });
        expect(sent).toEqual([{ type: 'close' }]);
    });

    it('4秒たつか、札が変わると、押していない状態に戻る', () => {
        const { ui, sent } = open();
        ui.act('close', { detail: 1 });
        vi.advanceTimersByTime(4000);
        ui.act('close', { detail: 1 });
        vi.advanceTimersByTime(500);
        ui.view = { ...ui.view, hand: ['AH', 'QD'] };
        ui.act('close', { detail: 1 });
        expect(sent).toEqual([]);
    });
});

describe('見た目', () => {
    const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

    it('高さ700px以上でも、操作の欄は中身（札39＋すき間6＋ボタン50）より高い', () => {
        const css = read('../public/css/style.css');
        const height = Number(css.match(/@media \(min-height: 700px\) \{\s*\.actions \{ height: (\d+)px/)[1]);
        expect(height).toBeGreaterThanOrEqual(39 + 6 + 50);
    });

    it('最後の結果の窓に、配りが終わった理由を出す場所がある', () => {
        expect(read('../public/index.html')).toContain('id="result-deal"');
    });
});
