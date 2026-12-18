import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { renderHelpPictures } from '../public/js/help-pictures.js';

const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'public', 'index.html'), 'utf8');

describe('遊び方の図', () => {
    const names = [...html.matchAll(/data-pic="([a-z]+)"/g)].map(m => m[1]);
    const render = (pic) => {
        const el = { dataset: { pic }, innerHTML: '' };
        renderHelpPictures({ querySelectorAll: () => [el] });
        return el.innerHTML;
    };

    it('遊び方に、図の場面が4〜8つある。どれも描ける', () => {
        expect(new Set(names).size).toBeGreaterThanOrEqual(4);
        expect(new Set(names).size).toBeLessThanOrEqual(8);
        names.forEach(name => expect(render(name), name).toContain('pic'));
    });

    it('役の見本は、役の名前をゲームの判定から出している（10種類）', () => {
        const text = render('high') + render('low');
        ['ロイヤルフラッシュ', 'ストレートフラッシュ', 'フォーカード', 'フルハウス', 'フラッシュ', 'ストレート', 'スリーカード', 'ツーペア', 'ワンペア', 'ハイカード'].forEach(name => expect(text).toContain(name));
    });

    it('ショーダウンの図は、強い手に「勝ち」を付ける。ブリング・インの図は、いちばん低い札の席に付ける', () => {
        const best = render('best');
        expect(best.match(/勝ち/g)).toHaveLength(1);
        expect(best).toContain('スリーカード');
        const bringin = render('bringin');
        expect(bringin.match(/ブリング・イン 10/g)).toHaveLength(1);
        expect(bringin.indexOf('ブリング・イン 10')).toBeGreaterThan(bringin.indexOf('CPU3'));
        expect(bringin.indexOf('ブリング・イン 10')).toBeLessThan(bringin.indexOf('CPU4'));
    });
});
