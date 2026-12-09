/**
 * 遊び方の図：フィールドと同じ部品（panelSprite のパネル・drawGarbage のお邪魔ブロック・連鎖と同時消しの色）で、小さな場面を描く
 * キャンバスの絵を画像にして並べる。help.js の文字列に ${pic('swap')} の形で入れる（docs/help-pictures.md）
 *   場面：swap / combo / chain / garbage
 */

import { panelSprite, drawGarbage, pixelRatio } from './panel-art.js';
import { CHAIN_COLOR, COMBO_COLOR } from './constants.js';

const SIZE = 26;
const COLOR = { r: 0, g: 1, p: 2, y: 3, c: 4, b: 5 };

// 1マスの画像（小文字：パネル・大文字：光っているパネル）
const panelImg = (ch) => {
    const variant = ch === ch.toUpperCase() ? 'flash' : 'normal';
    return `<img src="${panelSprite(COLOR[ch.toLowerCase()], SIZE, variant).toDataURL()}" width="${SIZE}" height="${SIZE}" alt="">`;
};
// お邪魔ブロック（width マス × 1段）
const garbageImg = (width) => {
    const ratio = pixelRatio();
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * SIZE * ratio);
    canvas.height = Math.ceil(SIZE * ratio);
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    drawGarbage(ctx, SIZE, 0, 0, width, 1);
    return `<img src="${canvas.toDataURL()}" width="${width * SIZE}" height="${SIZE}" alt="" style="grid-column: span ${width}">`;
};

// フィールドの一部。rows の1文字が1マス：r g p y c b パネル（大文字は光っている）・. 空き・# お邪魔ブロック（続く # は1つのかたまり）
function field(rows, cursor = null) {
    const w = rows[0].length;
    const cells = rows.map((row, y) => {
        const out = [];
        for (let x = 0; x < w; x++) {
            const ch = row[x];
            if (ch === '#') {
                let n = 1;
                while (row[x + n] === '#') n++;
                out.push(garbageImg(n));
                x += n - 1;
            } else if (ch === '.') out.push('<span></span>');
            else out.push(panelImg(ch));
        }
        return out.join('');
    }).join('');
    const box = cursor ? `<span class="pic-cursor" style="left:${4 + cursor[0] * SIZE}px; top:${4 + cursor[1] * SIZE}px"></span>` : '';
    return `<span class="pic-field" style="grid-template-columns: repeat(${w}, ${SIZE}px)" aria-hidden="true">${cells}${box}</span>`;
}

const tag = (text, color) => `<span class="pic-tag" style="background:${color}">${text}</span>`;
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const labeled = (body, note) => `<span class="pic-labeled">${body}<span class="pic-note">${note}</span></span>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(r => `<div>${r}</div>`).join('')}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';

const SCENES = {
    // 左右に入れ替えて、同じ色を3つ並べると消える
    swap: () => `<div class="pic">${panel(labeled(field(['rryr'], [2, 0]), '入れ替える') + arrow + labeled(field(['RRRy']), '3つで消える'))}${caption([
        'となりのパネルと<b>左右に入れ替える</b>',
        '縦か横に同じ色が3つ以上で消える'
    ])}</div>`,

    // 4つ以上を一度に消すと同時消し
    combo: () => `<div class="pic">${panel(labeled(field(['.by.', 'GGGG']), tag('4', COMBO_COLOR) + ' 同時消し'))}${caption([
        '4つ以上を一度に消すと<b>同時消し</b>'
    ])}</div>`,

    // 消えたあとに落ちてきたパネルで、また消えると連鎖
    chain: () => `<div class="pic">${panel(labeled(field(['.y.', '.P.', '.P.', 'yPy']), '紫が消える') + arrow + labeled(field(['...', '...', '...', 'YYY']), tag('2連鎖', CHAIN_COLOR)))}${caption([
        '上の黄が落ちて、黄が3つ並んだ',
        '→ また消えて<b>連鎖</b>'
    ])}</div>`,

    // お邪魔ブロックは、接しているパネルを消すとパネルに変わる
    garbage: () => `<div class="pic">${panel(labeled(field(['###', 'CCC']), '下の水色を消す') + arrow + labeled(field(['...', 'gyr']), 'パネルに変わる'))}${caption([
        'お邪魔ブロックは、<b>接しているパネル</b>を消すとパネルに変わる',
        '対戦では、連鎖や同時消しで相手に送る'
    ])}</div>`
};

export const pic = (name) => SCENES[name]();
