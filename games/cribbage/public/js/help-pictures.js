/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）と得点盤（board.js）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：board / deal / peg15 / pegrun / go / show / show2
 * 点は、ゲームの判定（pegPoints・scoreHand）から計算する
 */

import { cardHtml, backHtml } from './art.js';
import { boardHtml, renderPegs, renderBoardNames } from './board.js';
import { DEAL_SIZE, KEEP_SIZE, COUNT_LIMIT, KIND_TEXT, cardValue, pegPoints, scoreHand } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const row = (cards, { cls = '' } = {}) => `<span class="pic-row ${cls}">${cards.map(c => cardHtml(c, { cls: 'sm' })).join('')}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const okMark = (text) => `<span class="pic-mark ok">○ ${text}</span>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const block = (inner, text = '') => `<div class="pic-card">${inner}${note(text)}</div>`;

// 場の札の合計と点
const peg = (cards, text) => {
    const r = pegPoints(cards);
    const items = r.items.map(item => (item.kind === 'run' ? `ラン${item.n}枚` : KIND_TEXT[item.kind])).join('・');
    return block(`${row(cards, { cls: 'lap' })}<span class="pic-line"><span class="pic-pts">合計${r.count}</span>${r.total > 0 ? okMark(`${items} +${r.total}`) : ''}</span>`, text);
};

// 数え合わせの内訳：種類ごとの個数と点
const summary = (result) => {
    const groups = new Map();
    result.items.forEach(item => {
        const name = item.kind === 'run' ? `ラン${item.cards.length}枚` : item.kind === 'flush' ? `フラッシュ${item.cards.length}枚` : KIND_TEXT[item.kind];
        const g = groups.get(name) ?? { count: 0, points: 0 };
        g.count++;
        g.points += item.points;
        groups.set(name, g);
    });
    return [...groups].map(([name, g]) => `${name}${g.count > 1 ? ` ×${g.count}` : ''} ＝${g.points}点`);
};

const showScene = (hand, starter, extra = []) => {
    const result = scoreHand(hand, starter);
    return pic(`${block(`<span class="pic-row">${hand.map(c => cardHtml(c, { cls: 'sm' })).join('')}<span class="pic-plus">＋</span>${cardHtml(starter, { cls: 'sm starter' })}</span>`, 'スターターを足した5枚')}${caption([
        ...summary(result), ...extra, `合計 <b>${result.total}点</b>`
    ])}`);
};

const SCENES = {
    // 得点盤：2本のペグ（前が今の点、後ろが直前の点）
    board: () => pic(`<div class="pic-board" data-board>${boardHtml(121)}</div>${caption([
        `溝を、スタートからゴール（121点）まで進める`,
        '点が入るたびに、前のペグが進む。後ろのペグは、直前の位置に残る',
        '短く遊ぶなら、ゴールを61点にする'
    ])}`),

    // 配り方：6枚から2枚をクリブに出して、手札は4枚
    deal: () => {
        const hand = ['3S', '5H', '5D', 'JC', 'KS', '8H'];
        return pic(`${block(row(hand), `${DEAL_SIZE}枚が配られる`)}${arrow}${block(row(hand.slice(0, 4)), `手札 ${KEEP_SIZE}枚`)}${block(`<span class="pic-row">${backHtml('sm')}${backHtml('sm')}</span>`, 'クリブへ2枚')}${caption([
            'クリブは、親の得点になる（親が数える）',
            '自分がクリブを数える親なら、相手に点が入りにくい札を。親でなければ、点が入りにくい札を渡す'
        ])}`);
    },

    // ペギング：15 と 31
    peg15: () => pic(`${peg(['8S', '7H'], '合計15')}${peg(['KS', 'QH', 'JD', 'AC'], '合計31')}${caption([
        `合計が${COUNT_LIMIT}を超えない札を、交代で出す`, '15 ちょうどで2点、31 ちょうどで2点'
    ])}`),

    // ペギング：ペアとラン
    pegrun: () => pic(`${peg(['3C', '9D', '9S'], 'ペア')}${peg(['3C', '9D', '9S', '9H'], 'スリーカード')}${peg(['KS', '4C', '6H', '5D'], 'ラン（順番は問わない）')}${caption([
        '直前の札と同じ数字が続くとペア（2点）。3枚で6点、4枚で12点',
        '直前の3枚以上が連続していれば、枚数の点'
    ])}`),

    // ゴー：出せる札がない
    go: () => {
        const seq = ['KS', '8H', 'QD'];
        const hand = ['4C', '9H'];
        const count = seq.reduce((sum, c) => sum + cardValue(c), 0);
        return pic(`${block(row(seq, { cls: 'lap' }), `合計${count}`)}${block(row(hand, { cls: 'ng' }) + ngMark('出せない'), `${hand.map(c => `${cardValue(c)}`).join('・')}は、${COUNT_LIMIT}を超える`)}${caption([
            '出せない人は自動でゴー（パス）になる',
            '2人とも出せなくなったら、最後に出した人に1点。場を流して続ける'
        ])}`);
    },

    // ショウ：15 とペアとジャック
    show: () => showScene(['5H', '5S', '5D', 'JC'], '5C', ['最高の手。ジャックは、スターターと同じマークなので1点']),

    // ショウ：ラン・フラッシュ・ジャック
    show2: () => pic(`${block(row(['4S', '5H', '6D', '6C']) + `<span class="pic-plus">＋</span>${cardHtml('7S', { cls: 'sm starter' })}`, 'ダブルラン')}${caption([
        ...summary(scoreHand(['4S', '5H', '6D', '6C'], '7S')), `合計 <b>${scoreHand(['4S', '5H', '6D', '6C'], '7S').total}点</b>`,
        `手札4枚が同じマークならフラッシュ4点（スターターも同じなら5点）`
    ])}`)
};

// 遊び方の中の [data-pic] に、場面を入れる
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        const scene = SCENES[el.dataset.pic];
        if (scene) el.innerHTML = scene();
    });
    // 得点盤の見本：2人のペグを置く
    root.querySelectorAll('[data-board] .board-svg').forEach(svg => {
        const players = [{ id: 0, score: 41, back: 33 }, { id: 1, score: 66, back: 59 }];
        renderPegs(svg, players, 121, 0);
        renderBoardNames(svg, players, 0, (seat) => (seat === 0 ? 'あなた' : '相手'));
    });
}
