/**
 * 遊び方の図：画面と同じ札（.tile）とサイコロ（art.js の dieSvg と .die）で、小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：box / shut / bust / perfect / one
 */

import { dieSvg } from './art.js';
import { TILES, combosFor, penaltyOf } from './game.js';

const sum = (list) => list.reduce((s, n) => s + n, 0);

// 札1枚（state：open 起きている / shut 伏せてある / selected 選んでいる / unusable 使えない）
const tile = (n, state = 'open') => `<span class="tile ${state}">${n}</span>`;
// 9枚の箱。shut：伏せてある札、selected：選んでいる札
const box = ({ shut = [], selected = [] } = {}) => `<span class="pic-tiles">${TILES.map(n =>
    tile(n, shut.includes(n) ? 'shut' : selected.includes(n) ? 'selected' : 'open')).join('')}</span>`;
const dice = (values) => `<span class="pic-dice">${values.map(v => `<span class="die">${dieSvg(v)}</span>`).join('')}<span class="pic-eq">＝<b>${sum(values)}</b></span></span>`;

const panel = (body, note = '') => `<div class="pic-panel">${note ? `<span class="pic-note">${note}</span>` : ''}${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(row => `<div>${row}</div>`).join('')}</div>`;

const SCENES = {
    // 手番の最初：9枚とも起きている
    box: () => `<div class="pic">${panel(box(), '手番の最初は、9枚とも起きている')}${caption([
        '札の数字を足した数が、そのまま<b>点数</b>',
        '9枚とも残ると 45点'
    ])}</div>`,

    // 3＋5＝8：8の作り方はいくつもある
    shut: () => {
        const total = 8;
        const combos = combosFor(TILES, total);
        const pick = [3, 5];
        return `<div class="pic">${panel(`${dice([3, 5])}${box({ selected: pick })}`, '合計8：3と5を選んで伏せる')}
            ${panel(`<div class="pic-combos">${combos.map(c => `<span class="${c.join() === pick.join() ? 'pic-chosen' : ''}">${c.join('＋')}</span>`).join('')}</div>`, '合計8の作り方')}
            ${caption(['どれでもよい。何枚使ってもよい', '伏せたら、また振る'])}</div>`;
    },

    // 作れなくなったら手番の終わり。残りの札の合計が点数
    bust: () => {
        const shut = [1, 2, 3, 5, 6, 7, 8];
        const open = TILES.filter(n => !shut.includes(n));
        return `<div class="pic">${panel(`${dice([6, 6])}${box({ shut })}`, '残りは4と9。合計12は作れない')}${caption([
            `手番の終わり。残りの札 ${open.join('＋')} ＝ <b>${penaltyOf(open)}点</b>`
        ])}</div>`;
    },

    // 9枚とも伏せたら0点
    perfect: () => `<div class="pic">${panel(box({ shut: TILES }), '9枚とも伏せた')}${caption(['箱を閉じた！ <b>0点</b>（一番よい）'])}</div>`,

    // 7・8・9が伏せてあれば、サイコロ1個にできる
    one: () => {
        const shut = [7, 8, 9];
        return `<div class="pic">${panel(`${dice([4])}${box({ shut })}`, '7・8・9が伏せてある')}${caption([
            'サイコロを<b>1個</b>振ってもよい',
            '残りが小さい札だけなら、1個のほうが作りやすい'
        ])}</div>`;
    }
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
