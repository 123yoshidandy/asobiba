/**
 * 遊び方の図：画面と同じ材料の札（chipSvg）と鍋（potSvg を viewBox でまん中だけ切り取る）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の <div data-pic="名前"> に renderHelpPictures(root) で中身を入れる
 *   場面：draw / boom / flask / score / buy / rat / red / spider
 */

import { chipSvg, potSvg, icon, rubyMark, starMark, flaskMark } from './art.js';
import { WHITE_LIMIT, INGREDIENTS, chipCost, chipValue, space } from './data.js';

// 鍋のまん中（1〜9 のマス）だけを切り取る。id はグラデーションの id がほかの鍋とぶつからないように
function pot(id, { droplet = 0, chips = [], brew = null, freshFrom = Infinity, scoring = false } = {}) {
    let pos = droplet;
    const placed = chips.map(chip => ({ chip, pos: (pos += chipValue(chip)) }));
    const svg = potSvg({ id: `help-${id}`, droplet, brew, pot: placed }, { newFrom: freshFrom });
    return (scoring ? svg : svg.replace(/ scoring/g, ''))
        .replace(/viewBox="[^"]*"/, 'viewBox="104 124 180 170" width="160" height="151"');
}

const chip = (c, note = '', extra = '') => `<div class="pic-chip${extra ? ` ${extra}` : ''}">${chipSvg(c)}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const chips = (body) => `<div class="pic-chips">${body}</div>`;
const ng = '<span class="pic-mark ng" aria-hidden="true">✕</span>';

const BREW = ['W1', 'O1', 'W2', 'G2'];
const end = BREW.reduce((s, c) => s + chipValue(c), 0);
const next = space(end + 1);
const BOOM = ['W3', 'W2', 'W1', 'W2'];
const boomSum = BOOM.reduce((s, c) => s + chipValue(c), 0);
const COINS = 15;
const BUY = ['B1', 'R1'];

const SCENES = {
    // 調合：引いた材料を、値の数だけ先のマスに置く
    draw: () => row(`${pot(1, { chips: BREW, freshFrom: BREW.length - 1 })}${caption([
        `${chipSvg('G2')} 緑2を引いたら、`,
        '前の札から2つ先のマスに置く',
        '何度でも引け、好きなときに止める'
    ])}`, 'pic-pot'),

    // 爆発：白の合計が 7 を超える
    boom: () => row(`${chips(BOOM.map(c => chip(c)).join(''))}${caption([
        `白の合計 ${BOOM.map(chipValue).join('+')}=${boomSum}`,
        `${WHITE_LIMIT}を超えたので<span class="pic-tag out">爆発</span>`
    ])}`),

    // フラスコ：引いた白を袋に戻す
    flask: () => row(`<span class="pic-big">${flaskMark(true)}</span>${chip('W2', '引いた')}${arrow}<span class="pic-big">${icon('bag')}</span>${caption([
        '満ちたフラスコで、',
        '引いた白を袋に戻せる'
    ])}`),

    // 評価：最後の札の次のマス
    score: () => row(`${pot(2, { chips: BREW, brew: { start: 0, pos: end, exploded: false }, scoring: true })}${caption([
        `最後の札の次のマス（${end + 1}）を見る`,
        `お金 ${next.coins}・${starMark()} ${next.points}点`,
        'お金で材料を買う'
    ])}`, 'pic-pot'),

    // 買い物：違う色を2つまで
    buy: () => row(`${chips(`${BUY.map(c => chip(c, `${chipCost(c)}`)).join('')}`)}<span class="pic-ok">○</span>${chips(`${chip('G1', '', 'pic-dim')}${chip('G1', '', 'pic-dim')}`)}${ng}${caption([
        `お金 ${COINS}：${BUY.map(chipCost).join(' + ')} = ${BUY.reduce((s, c) => s + chipCost(c), 0)} で2つ買える`,
        '同じ色を2つは買えない'
    ])}`),

    // ネズミ：しっぽの数だけ先から置き始める
    rat: () => row(`${pot(3, { droplet: 2, brew: { start: 5, pos: 5, exploded: false } })}${caption([
        '点の差の間にしっぽが3本',
        'しずくの3マス先にネズミ',
        'そこから置き始める'
    ])}`, 'pic-pot'),

    // ベニテングダケ：カボチャの数で余分に進む
    red: () => row(`${chips(`${chip('O1', 'カボチャ')}${chip('O1')}${arrow}${chip('R1', '+1マス', 'pic-hot')}`)}${caption([
        `${INGREDIENTS.R.name}：鍋のカボチャが1〜2つなら1マス、3つ以上なら2マス余分に`
    ])}`),

    // クモ：最後と最後から2番目でルビー
    spider: () => row(`${chips(`${chip('W1')}${chip('G1', '', 'pic-hot')}${chip('G1', '最後', 'pic-hot')}`)}${caption([
        `${INGREDIENTS.G.name}：最後と最後から2番目のクモ1つにつき ${rubyMark()}1つ（ここでは2つ）`
    ])}`)
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.innerHTML = SCENES[el.dataset.pic]?.() ?? '';
    });
}
