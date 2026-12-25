/**
 * 遊び方の図：盤と同じ部品（木目の #g-wood・石の #s-black / #s-white・消える石の薄い石と点線の輪）で、小さな盤の場面を描く
 * ui.js の renderHelp の文字列に ${pic('win')} の形で入れる（docs/help-pictures.md）
 *   場面：win / three / block / double / vanish / renju / caro / order
 */

import { VANISH_LIMIT } from './game.js';

// 小さな盤。rows の1文字が1点：X 黒・O 白・. 空き・A 黒（今置いた石。金の輪）・B 白（今置いた石）・v 黒（次に消える石。薄く点線の輪）
function mini(rows, size = 22) {
    const h = rows.length;
    const w = rows[0].length;
    const lines = [];
    for (let i = 0; i < h; i++) lines.push(`M0.5 ${i + 0.5}H${w - 0.5}`);
    for (let i = 0; i < w; i++) lines.push(`M${i + 0.5} 0.5V${h - 0.5}`);
    const parts = rows.join('').split('').map((ch, i) => {
        const x = i % w, y = Math.floor(i / w);
        const cx = x + 0.5, cy = y + 0.5;
        const stone = (color, extra = '') => `<use href="#s-${color}" x="${x + 0.06}" y="${y + 0.06}" width="0.88" height="0.88"${extra}/>`;
        const ring = `<circle cx="${cx}" cy="${cy}" r="0.2" fill="none" stroke="var(--gold-light)" stroke-width="0.08"/>`;
        if (ch === 'N') return `<path d="M${cx - 0.24} ${cy - 0.24}l.48 .48M${cx + 0.24} ${cy - 0.24}l-.48 .48" stroke="#7a1f14" stroke-width="0.13" fill="none"/>`;
        if (ch === 'X') return stone('black');
        if (ch === 'O') return stone('white');
        if (ch === 'A') return stone('black') + ring;
        if (ch === 'B') return stone('white') + `<circle cx="${cx}" cy="${cy}" r="0.2" fill="none" stroke="var(--gold-deep)" stroke-width="0.08"/>`;
        if (ch === 'v') return stone('black', ' opacity="0.5"') + `<circle cx="${cx}" cy="${cy}" r="0.46" fill="none" stroke="#f3e6c4" stroke-width="0.06" stroke-dasharray="0.12 0.08"/>`;
        return '';
    }).join('');
    return `<svg viewBox="0 0 ${w} ${h}" style="width:${w * size}px;height:${h * size}px" aria-hidden="true"><rect width="${w}" height="${h}" rx="0.15" fill="url(#g-wood)"/><path d="${lines.join('')}" stroke="#3a2a14" stroke-width="0.04"/>${parts}</svg>`;
}

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const panel = (body) => `<div class="pic-panel">${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const SCENES = {
    // 連珠：黒がここに打つと三々
    renju: () => `<div class="pic">${panel(mini(['.....', '..X..', '.XNX.', '..X..', '.....']))}${caption([
        '✕の点に黒が打つと、<b>活三が2つ</b>同時にできる',
        '三々は黒の禁じ手（打てない）'
    ])}</div>`,

    // 秩序と混沌：どちらが置いても、同じ色が5つ並べば秩序の勝ち
    order: () => `<div class="pic">${panel(`${mini(['......', 'XXXXX.', 'O.O.O.'])}${mini(['......', 'XXOXX.', 'O.O.O.'])}`)}${caption([
        '左：同じ色が5つ並んだら<b>秩序の勝ち</b>',
        '右：違う色が入った所は、もう五にならない（<b>混沌</b>の守り）'
    ])}</div>`,

    // カロ：両端を止められた五は勝ちにならない
    caro: () => `<div class="pic">${panel(`${mini(['OXXXXXO'])}${mini(['OXXXXX.'])}`)}${caption([
        '上：両端を止められた五は、<b>勝ちにならない</b>',
        '下：片端があいていれば勝ち'
    ])}</div>`,

    // 5つ並べたら勝ち（横・斜め）
    win: () => `<div class="pic">${panel(`${mini(['X....', '.X...', '..X..', '...X.', '....X'])}${mini(['......', 'XXXXX.', '.OOOO.'])}`)}${caption([
        '縦・横・斜めに<b>5つ以上</b>で勝ち'
    ])}</div>`,

    // 活三 → 止められない四
    three: () => `<div class="pic">${panel(`${mini(['......', '..XXX.', '......'], 20)}${arrow}${mini(['......', '.AXXX.', '......'], 20)}`)}${caption([
        '両端の空いた3つ（<b>活三</b>）',
        '→ 次に両端の空いた四になり、止められない'
    ])}</div>`,

    // 相手の活三は、すぐ端を止める
    block: () => `<div class="pic">${panel(mini(['.......', '.BXXX..', '.......']))}${caption([
        '相手の活三は、すぐ<b>端を止める</b>'
    ])}</div>`,

    // 四三：1手で四と三を同時に作ると、相手は止めきれない
    double: () => `<div class="pic">${panel(mini(['......', '....X.', '....X.', '.XXXA.', '......']))}${caption([
        '1手で横の<b>四</b>と縦の<b>三</b>を同時に作る',
        '相手は両方を止めきれない'
    ])}</div>`,

    // 消える石：VANISH_LIMIT つを超えると、いちばん古い石が消える
    vanish: () => `<div class="pic">${panel(mini(['.......', '.vX.X..', '..XX.X.', '...X...']))}${caption([
        `自分の石は<b>${VANISH_LIMIT}つまで</b>`,
        '次に消える石は薄く、点線の輪（その点には置けない）'
    ])}</div>`
};

export const pic = (name) => SCENES[name]();
