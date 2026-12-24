// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';

const dragging = () => Object.assign(Object.create(UI.prototype), {
    phase: 'aim', aim: 0, power: 0.52, hintTarget: {}, drag: { x: 100, y: 100 },
    layout: { unit: (dx, dy) => [dx / 100, -dy / 100] }, renderControls: vi.fn()
});

describe('向きと強さのドラッグ', () => {
    it('指が少し動いただけでは、向き・強さ・ヒントの目安は変わらない', () => {
        const ui = dragging();
        ui.onPointerMove({ clientX: 106, clientY: 108 });
        expect([ui.aim, ui.power]).toEqual([0, 0.52]);
        expect(ui.hintTarget).not.toBeNull();
    });

    it('しきい値を超えたあとは、始点の近くへ戻しても追いかける', () => {
        const ui = dragging();
        ui.onPointerMove({ clientX: 100, clientY: 300 });
        expect(ui.power).toBe(0.5);
        ui.onPointerMove({ clientX: 100, clientY: 104 });
        expect(ui.power).toBe(0.01);
    });
});

describe('早送りのボタン', () => {
    it('hidden を付けない（出し入れは visibility）', () => {
        const html = readFileSync(join(import.meta.dirname, '..', 'public', 'index.html'), 'utf8');
        expect(html.match(/<button[^>]*id="skip"[^>]*>/)[0]).not.toMatch(/\shidden\b/);
    });
});
