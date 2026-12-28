/**
 * 遊び方の図：画面と同じ部品（行動スペース・農場のマス・図柄）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：place / harvest / house / sow / fence / score
 * 農場は farm-view.js の farmHtml だと15マス全部とボタンになるので、同じクラスのマスを数マスだけ組み立てる
 */

import { sym, amountHtml } from './art.js';
import { SCORE, BEGGING_PENALTY, SHORT } from './cards.js';
import { pastureCapacity } from './farm.js';

// ui.js の COLORS と同じ（ui.js は読み込むと画面を作り始めるので、ここに写す）
const RED = '#d9473b';
const BLUE = '#3d7dd8';

// ui.js の renderBoard と同じ形の行動スペース（押せない div にする）
const space = (id, goods, by = null, extra = '') => `<div class="space${by ? ' taken' : ''}${extra ? ` ${extra}` : ''}"><span class="sp-name">${SHORT[id]}</span><span class="sp-goods">${goods}</span>${by ? `<span class="tok" style="color:${by}">${sym('person')}</span>` : ''}</div>`;

// farm-view.js の farmHtml と同じクラスのマス。kind：room / field / pasture / grass、fences：'trbl' の向き
function cell({ kind = 'grass', fences = '', news = '', crop = null, n = 0, planned = false, animal = null, count = 0, stable = false, who = 0, extra = '' }) {
    const sides = { t: 'top', r: 'right', b: 'bottom', l: 'left' };
    const cls = [`cell k-${kind}`, kind === 'room' ? 'h-wood' : '', ...[...fences].map(s => `f-${sides[s]}`), ...[...news].map(s => `n-${sides[s]}`), extra].filter(Boolean).join(' ');
    let inner = '';
    if (who) inner += `<span class="who" style="color:${RED}">${sym('person')}${who > 1 ? `<b>${who}</b>` : ''}</span>`;
    if (crop) inner += `<span class="crop${planned ? ' planned' : ''}">${sym(crop)}<b>${n}</b></span>`;
    if (stable) inner += `<span class="stable">${sym('stable')}</span>`;
    if (animal) inner += `<span class="animal">${sym(animal)}${count > 1 ? `<b>${count}</b>` : ''}</span>`;
    return `<div class="${cls}">${inner}</div>`;
}
// マスを横1列に並べた農場の切れ端
const strip = (cells) => `<div class="farm pic-farm" style="grid-template-columns:repeat(${cells.length}, 38px)">${cells.map(cell).join('')}</div>`;

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const panel = (body, note = '') => `<div class="pic-labeled"><div class="pic-panel">${body}</div>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const NG = '<span class="pic-mark ng" aria-label="できない">✕</span>';

// 収穫の食事（家族1人に食料2）。help.js の文と同じ数
const FOOD_PER_PERSON = 2;
// 牧場の収容数（farm.js の pastureCapacity で数える）
const TWO_CELLS = pastureCapacity({ stables: [] }, [0, 1]);
const WITH_STABLE = pastureCapacity({ stables: [0] }, [0]);

// 得点の表：それぞれの点になる最小の数（SCORE の関数から逆に引く）
const SCORE_ROWS = [['fields', 'field', '畑'], ['pastures', 'fence', '牧場'], ['grain', 'grain', '穀物'], ['veg', 'veg', '野菜'], ['sheep', 'sheep', '羊'], ['boar', 'boar', '猪'], ['cattle', 'cattle', '牛']];
const minFor = (key, points) => { for (let n = 0; n < 30; n++) if (SCORE[key](n) === points) return n; return null; };
function scoreTable() {
    const head = `<tr><th></th>${[-1, 1, 2, 3, 4].map(p => `<th>${p > 0 ? `+${p}` : `−${-p}`}</th>`).join('')}</tr>`;
    const body = SCORE_ROWS.map(([key, icon, name]) => {
        const cells = [1, 2, 3, 4].map(p => {
            const min = minFor(key, p);
            const next = p < 4 ? minFor(key, p + 1) : null;
            return `<td>${next !== null && next - 1 > min ? `${min}〜${next - 1}` : (p === 4 ? `${min}〜` : min)}</td>`;
        }).join('');
        return `<tr><th>${sym(icon)}${name}</th><td>0</td>${cells}</tr>`;
    }).join('');
    return `<table class="pic-score"><thead>${head}</thead><tbody>${body}</tbody></table>`;
}

const SCENES = {
    // 行動に1人置き、すぐ行う。置かれた行動には置けない
    place: () => row(`${panel(`${space('forest', amountHtml('wood', 3), RED)}<span class="pic-ng">${space('plow', sym('field'), BLUE)}${NG}</span>`, '置いた所')}${arrow}${panel(amountHtml('wood', 3), '赤の手元')}${caption([
        '赤が森に置き、すぐ木3を取る',
        `ほかの人が置いた行動には置けない ${NG}`
    ])}`),

    // 収穫：畑から1つ → 食事 → 動物が増える
    harvest: () => row(`${panel(`${strip([{ kind: 'field', crop: 'grain', n: 3 }])}${arrow}${strip([{ kind: 'field', crop: 'grain', n: 2 }])}<span class="pic-plus">＋</span>${amountHtml('grain', 1)}`, '① 畑から1つ')}${caption([
        `② 家族1人に ${amountHtml('food', FOOD_PER_PERSON)}（2人なら ${amountHtml('food', FOOD_PER_PERSON * 2)}）`,
        `足りなければ ${sym('beg')} 1枚 −${BEGGING_PENALTY}点`,
        `③ ${amountHtml('sheep', 2)} 2頭以上なら ${arrow} ${amountHtml('sheep', 3)}`
    ])}`),

    // 増築と家族を増やす：部屋が家族より多いときだけ
    house: () => row(`${panel(strip([{ kind: 'room', who: 1 }, { kind: 'room', who: 1 }, { kind: 'room', extra: 'new' }]), '部屋3・家族2')}${caption([
        `増築：${amountHtml('wood', 5)} ${amountHtml('reed', 2)} で、となりに部屋`,
        '部屋が家族より多いので、家族を増やせる'
    ])}`),

    // 耕す → 種まき
    sow: () => row(`${panel(`${strip([{ kind: 'field' }, { kind: 'field' }])}${arrow}${strip([{ kind: 'field', crop: 'grain', n: 3, planned: true }, { kind: 'field', crop: 'veg', n: 2, planned: true }])}`, '空いた畑にまく')}${caption([
        `${amountHtml('grain', 1)} をまく ${arrow} ${amountHtml('grain', 3)}`,
        `${amountHtml('veg', 1)} をまく ${arrow} ${amountHtml('veg', 2)}`
    ])}`),

    // 柵で囲って牧場。1マスに同じ種類2頭、厩で倍
    fence: () => row(`${panel(strip([{ kind: 'pasture', fences: 'tbl', animal: 'sheep', count: TWO_CELLS }, { kind: 'pasture', fences: 'tbr' }]), `2マスで ${TWO_CELLS}頭`)}${panel(strip([{ kind: 'pasture', fences: 'tblr', animal: 'boar', count: WITH_STABLE, stable: true }]), `厩で ${WITH_STABLE}頭`)}${caption([
        '柵（茶色の線）で囲うと牧場',
        '1マスに同じ種類2頭、厩1つごとに倍'
    ])}`),

    // 終わりの得点の表（数 → 点）
    score: () => row(`${scoreTable()}${caption([
        `例：羊5頭 ${arrow} +${SCORE.sheep(5)}点、畑なし ${arrow} ${SCORE.fields(0)}点`
    ])}`, 'pic-stack')
};

export const pic = (name) => SCENES[name]();
