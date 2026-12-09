/**
 * 遊び方の図：画面と同じ部品（ギズモのカード・山札・機械の札・エネルギーの玉）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：file / pick / build / research / chain / convert / end
 */

import { icon, sphere, cardHtml, cardBackHtml, tileHtml } from './art.js';
import { CARDS, COLOR_NAMES } from './cards.js';
import { START_LIMITS, END_GIZMOS, END_LEVEL3, ROW_SIZE } from './game.js';

// 例に使うギズモ（cards.js の id）
const FILE_PICK = 22; // 赤・保管したら1個取る
const PICK_RED = 13; // 青・赤を取ったら1個引く
const CONVERT_BLACK = 6; // 赤・黒1個を好きな色に
const YELLOW_COST2 = 51; // 黄・費用2

const panel = (body, cls = '') => `<div class="pic-panel ${cls}" aria-hidden="true">${body}</div>`;
const labeled = (body, note) => `<span class="pic-labeled">${body}<span class="pic-note">${note}</span></span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const plus = '<span class="pic-arrow" aria-hidden="true">＋</span>';
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;
const dot = (color) => sphere(color, { cls: 'pic-dot' });
const name = (color) => COLOR_NAMES[color];

const SCENES = {
    // 保管：場のカード → 保管庫
    file: () => `<div class="pic">
        ${panel(`${labeled(cardHtml(FILE_PICK), '場')}${arrow}${labeled(`<span class="pic-arch">${icon('file', 'arch-ico')}${cardHtml(FILE_PICK, { cls: 'mini' })}</span>`, '保管庫')}`)}
        ${caption([`保管庫ははじめ${START_LIMITS.archive}枚まで`, 'あとで、ここから建てられる'])}
    </div>`,

    // 取る：列の玉を1個
    pick: () => {
        const row = ['blue', 'red', 'black', 'yellow', 'red', 'blue'].slice(0, ROW_SIZE);
        return `<div class="pic pic-stack">
            ${panel(`<div class="row-spheres">${row.map((c, i) => `<span class="row-slot${i === 1 ? ' selected' : ''}">${sphere(c)}</span>`).join('')}</div>`)}
            ${caption([`列の${ROW_SIZE}個のどれか1個を取る（はじめは${START_LIMITS.storage}個まで持てる）`])}
        </div>`;
    },

    // 建てる：カードの色のエネルギーを、右下の数だけ払う
    build: () => `<div class="pic">
        ${panel(`${labeled(dot(CARDS[PICK_RED].color), `${name(CARDS[PICK_RED].color)}${CARDS[PICK_RED].cost}個`)}${arrow}${labeled(cardHtml(PICK_RED), '建てる')}${arrow}${labeled(`<span class="pic-machine">${tileHtml(PICK_RED)}</span>`, '機械')}`)}
        ${caption(['右下の玉の色と数を払う', '左上が種類、右上が点'])}
    </div>`,

    // 研究：山札から何枚か引いて、1枚を選ぶ
    research: () => `<div class="pic">
        ${panel(`${labeled(cardBackHtml(1), '山札')}${arrow}${labeled(`<span class="pic-fan">${[PICK_RED, FILE_PICK, CONVERT_BLACK].slice(0, START_LIMITS.research).map((id, i) => cardHtml(id, { cls: `mini ${i === 0 ? 'selected' : 'pic-dim'}` })).join('')}</span>`, `${START_LIMITS.research}枚引く`)}`)}
        ${caption(['1枚を建てるか保管する', '残りは山札の下へ'])}
    </div>`,

    // 連鎖：赤を取る → 「赤を取ったら1個引く」が働く
    chain: () => `<div class="pic">
        ${panel(`${labeled(sphere('red'), '赤を取る')}${arrow}${labeled(`<span class="pic-machine">${tileHtml(PICK_RED, { cls: 'pic-fire' })}</span>`, '働く')}${arrow}${labeled(sphere('random'), '1個引く')}`)}
        ${caption(['機械の札は「きっかけ → 起きること」', '各ギズモは1巡に1回'])}
    </div>`,

    // 変換：黒1個を黄として払う
    convert: () => `<div class="pic">
        ${panel(`${labeled(`<span class="pic-row">${dot('yellow')}${plus}${dot('black')}</span>`, '黄1＋黒1')}${arrow}${labeled(`<span class="pic-machine">${tileHtml(CONVERT_BLACK)}</span>`, '黒→好きな色')}${arrow}${labeled(cardHtml(YELLOW_COST2, { cls: 'mini' }), `黄${CARDS[YELLOW_COST2].cost}個`)}`)}
        ${caption(['黒を黄として払える'])}
    </div>`,

    // 終わり：16枚か、レベル3を4枚
    end: () => `<div class="pic">
        ${panel(`${labeled(`<span class="pic-big">${icon('build')}${END_GIZMOS}</span>`, `${END_GIZMOS}枚建てる`)}<span class="pic-or">か</span>${labeled(`<span class="pic-row">${Array.from({ length: END_LEVEL3 }, () => cardBackHtml(3)).join('')}</span>`, `レベル3を${END_LEVEL3}枚`)}`)}
        ${caption(['その巡の終わりまで続ける'])}
    </div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const scene = SCENES[node.dataset.pic];
        if (scene) node.innerHTML = scene();
    });
}
