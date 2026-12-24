/**
 * 遊び方の図：画面と同じ札（art.js）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：split / leave / bust
 */

import { cardHtml, gemIcon, chestIcon } from './art.js';

const note = (text) => `<span class="pic-note">${text}</span>`;
const col = (body, text) => `<div class="pic-col">${body}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const num = (icon, n) => `<span class="num">${icon}<b>${n}</b></span>`;
const pic = (body, lines) => `<div class="pic">${body}<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div></div>`;

const treasure = (value) => cardHtml({ type: 'treasure', value });
const hazard = (kind) => cardHtml({ type: 'hazard', kind });

const SCENES = {
    split: () => pic(`${col(treasure(14), '宝の札')}${arrow}${col(num(gemIcon(), '4'), '3人の手元')}${col(num(gemIcon(), '2'), '道の余り')}`,
        ['14を3人で分けると、<b>4ずつ</b>で余り<b>2</b>']),
    leave: () => pic(`${col(num(gemIcon(), '4'), '手元')}${col(num(gemIcon(), '2'), '道の余り')}${arrow}${col(num(chestIcon(), '6'), '持ち帰り')}`,
        ['1人だけ戻れば、道の余りはひとりじめ', '2人で戻れば、1ずつ']),
    bust: () => pic(`${col(hazard('snake'), '1枚目')}${col(treasure(5), '宝')}${col(hazard('snake'), '2枚目')}${arrow}${col(num(gemIcon(), '0'), '手元')}`,
        ['<b>同じ災い</b>が2枚で、残っていた人は手元の宝を失う', '持ち帰った分は減らない'])
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
