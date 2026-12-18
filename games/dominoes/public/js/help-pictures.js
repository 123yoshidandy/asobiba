/**
 * 遊び方の図：画面と同じ牌と列（art.js の tileHtml・endHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 出せる牌・列の向きは、ゲームの判定（legalMoves・orient・openingTile）から出す
 *   場面：start / chain / play / ng / both / pass / out / block
 */

import { tileHtml, endHtml } from './art.js';
import { tileOf, endsOf, orient, legalMoves, openingTile, handPoints, tileText } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const item = (body, text = '') => `<div class="pic-card">${body}${note(text)}</div>`;

// 列：[a, b]（左側の目、右側の目）の並び。tile は目から決まる
const line = (...pairs) => pairs.map(([a, b]) => ({ tile: tileOf(a, b), a, b }));

// 列を描く。両端の目の印は、marks に入れた側（L・R）を光らせる。fresh：新しく置いた牌
function chain(table, { marks = [], fresh = [] } = {}) {
    const ends = endsOf(table);
    const end = (side, pip) => endHtml(pip, side, { cls: marks.includes(side) ? 'mine open' : '', attrs: `data-label="${side === 'L' ? '左' : '右'}"` });
    return `<div class="pic-chain">${end('L', ends[0])}${table.map(entry => tileHtml(entry.tile, { a: entry.a, b: entry.b, cls: fresh.includes(entry.tile) ? 'fresh' : '' })).join('')}${end('R', ends[1])}</div>`;
}

const SCENES = {
    // はじめ：7枚ずつ配り、いちばん大きいダブルから
    start: () => {
        const hand = ['01', '66', '35', '24', '55', '13', '46'];
        const first = openingTile(hand);
        return pic(`${item(`<span class="pic-row">${hand.map(t => tileHtml(t, { vertical: true, cls: t === first ? 'pic-win' : '' })).join('')}</span>`, '手札は7枚')}${caption([`持っている中で<b>いちばん大きいダブル</b>（${tileText(first)}）の人から始める`, 'その牌を、最初に出す'])}`);
    },

    // 列：両端の目
    chain: () => {
        const table = line([2, 4], [4, 4], [4, 1]);
        const [l, r] = endsOf(table);
        return pic(`${item(chain(table, { marks: ['L', 'R'] }), '牌は1本の列につなげる')}${caption([`列の両端の目は <b>${l}</b> と <b>${r}</b>`, '同じ目の牌を、その端につなげて出す'])}`);
    },

    // 出す：端と同じ目の牌をつなげる
    play: () => {
        const table = line([2, 4], [4, 4], [4, 1]);
        const entry = orient(table, '15', 'R');
        const after = [...table, entry];
        return pic(`${item(chain(table, { marks: ['R'] }), '右の端は 1')}${item(tileHtml('15', { a: 1, b: 5 }), '1 の目をつなぐ')}<span class="pic-arrow pic-down" aria-hidden="true">↓ 右の端につなぐ</span>${item(chain(after, { fresh: ['15'] }), `新しい右の端は ${endsOf(after)[1]}`)}`);
    },

    // 出せない：どちらの端にもつながらない
    ng: () => {
        const table = line([2, 4], [4, 4], [4, 1]);
        const ok = legalMoves(['36'], table).length > 0;
        return pic(`${item(chain(table))}${item(tileHtml('36', { cls: ok ? '' : 'pic-ng' }), '')}${caption([...(ok ? [] : ['<span class="pic-mark ng">✕ 出せない</span>']), '3-6 は、端の 2 にも 1 にもつながらない'])}`);
    },

    // 両方：どちらの端にも出せるときは、側を選ぶ
    both: () => {
        const table = line([2, 4], [4, 5]);
        const sides = legalMoves(['25'], table).map(m => m.side);
        return pic(`${item(chain(table, { marks: sides }), '両端は 2 と 5')}${item(tileHtml('25'), '')}${caption(['2-5 は、<b>左（2）にも右（5）にも</b>つなげられる', 'どちらの端に出すかは、自分で選ぶ（「左に出す」「右に出す」）'])}`);
    },

    // パス：出せる牌がなければ自動でパス
    pass: () => {
        const table = line([2, 4], [4, 4], [4, 1]);
        const hand = ['33', '56'];
        const stuck = legalMoves(hand, table).length === 0;
        return pic(`${item(chain(table))}${item(`<span class="pic-row">${hand.map(t => tileHtml(t, { cls: stuck ? 'pic-ng' : '' })).join('')}</span>`, stuck ? '出せる牌がない' : '')}${caption(['出せる牌がなければ、<b>自動でパス</b>', '出せる牌があるときは、パスできない'])}`);
    },

    // 出し切り：手札がなくなったら勝ち
    out: () => pic(`${item('<span class="pic-count">0枚</span>', 'あなたの手札')}${caption(['<b>手札を先に出し切った人</b>の勝ち', '出し切った時点で、すぐ終わる'])}`),

    // 詰まり：残りの点が少ない順
    block: () => {
        const players = [['CPU1', ['03', '11']], ['CPU2', ['35']], ['CPU3', ['46', '13']]];
        const sorted = players.map(([name, hand]) => ({ name, hand, points: handPoints(hand) })).sort((x, y) => x.points - y.points);
        return pic(`<div class="pic-stack">${sorted.map((p, i) => `<div class="pic-line"><b class="pic-rank ${i === 0 ? 'best' : ''}">${i + 1}位</b><span class="pic-row">${p.hand.map(t => tileHtml(t, { cls: 'mini' })).join('')}</span><span>${p.name} ${p.points}点</span></div>`).join('')}</div>${caption(['全員が続けてパスして、だれも出せなくなったら<b>詰まり</b>', '残った牌の目の合計（点）が<b>少ない人</b>の勝ち'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
