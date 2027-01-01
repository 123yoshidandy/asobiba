import { describe, expect, it } from 'vitest';
import { avoidRects, chooseCardSpot } from '../src/first-steps.js';

const rect = (left, top, width, height) => ({ left, top, width, height });
const LABEL = { width: 46, height: 19 };
const hit = (a, b) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

// 下の左に置いた欄（共通部品の CSS）と、その右端の「閉じる」
const setup = (view, height, cardWidth = Math.min(360, view.width - 16)) => ({
    view,
    card: rect(8, view.height - 8 - height, cardWidth, height),
    button: rect(cardWidth - 90, (height - 34) / 2, 84, 34),
    topInset: 40
});
const placed = (input, spot) => rect(spot.left, spot.top, input.card.width, input.card.height);

describe('浮かせた案内の欄の置き場所', () => {
    it('重ならなければ移さない', () => {
        const input = setup({ width: 568, height: 320 }, 42);
        const spot = chooseCardSpot({ ...input, avoid: avoidRects(rect(400, 100, 60, 40), LABEL) });
        expect(spot).toEqual({ left: 8, top: 270, moved: false, through: false, flip: false });
    });

    it('下の右が空いていれば、そこへ移す', () => {
        const input = setup({ width: 844, height: 390 }, 42);
        const spot = chooseCardSpot({ ...input, avoid: avoidRects(rect(40, 340, 60, 40), LABEL) });
        expect(spot).toMatchObject({ left: 476, top: 340, moved: true, through: false });
    });

    // 手札の1枚目を押す場面。下の左も右も重なるので、上の帯の下へ
    it('568x320（race-for-the-galaxy の手札）', () => {
        const input = setup({ width: 568, height: 320 }, 42);
        const avoid = avoidRects(rect(288, 230, 70, 82), LABEL);
        const spot = chooseCardSpot({ ...input, avoid });
        expect(spot).toMatchObject({ left: 8, top: 40, moved: true, through: false });
        avoid.forEach(other => expect(hit(placed(input, spot), other)).toBe(false));
    });

    // 左下の「建てる」を押す場面。欄が画面の幅いっぱいなので、左右に逃げ場がない
    it('320x568（seven-wonders の「建てる」）', () => {
        const input = setup({ width: 320, height: 568 }, 58);
        const avoid = avoidRects(rect(8, 510, 103, 50), LABEL);
        const spot = chooseCardSpot({ ...input, avoid });
        expect(spot).toMatchObject({ left: 8, top: 40, moved: true, through: false });
        avoid.forEach(other => expect(hit(placed(input, spot), other)).toBe(false));
    });

    it('ゲームの CSS が上に置いた欄は、重ならなければそのまま、重なれば下へ', () => {
        const input = { ...setup({ width: 568, height: 320 }, 42, 294), card: rect(268, 42, 294, 42) };
        expect(chooseCardSpot({ ...input, avoid: avoidRects(rect(8, 250, 60, 50), LABEL) }).moved).toBe(false);
        expect(chooseCardSpot({ ...input, avoid: avoidRects(rect(400, 60, 60, 40), LABEL) }))
            .toMatchObject({ left: 8, top: 270, moved: true, through: false });
    });

    it('どこでも重なるなら通り抜けにし、「閉じる」は押す所に重ねない', () => {
        const input = setup({ width: 320, height: 568 }, 58);
        // 右半分が上から下まで押す所：ボタンを左側にする
        const avoid = [rect(170, 0, 150, 568)];
        const spot = chooseCardSpot({ ...input, avoid });
        expect(spot).toMatchObject({ through: true, flip: true });
        const x = input.card.width - input.button.left - input.button.width;
        const button = rect(spot.left + x, spot.top + input.button.top, input.button.width, input.button.height);
        expect(hit(button, avoid[0])).toBe(false);
    });

    it('同じ入力には同じ答え（行き来しない）', () => {
        const input = { ...setup({ width: 320, height: 568 }, 58), avoid: [rect(0, 0, 320, 568)] };
        expect(chooseCardSpot(input)).toEqual(chooseCardSpot(input));
    });
});
