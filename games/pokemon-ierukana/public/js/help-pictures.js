/**
 * 遊び方の図：図鑑と同じ部品（マス .card・未回答の ???・タイプの色の丸 .card-dot・ヒントの頭文字・タイプ・答えた人）で、小さな場面を描く
 * 画像はネットがないと出ないので、図ではタイプの色の丸（画像が出ないときの見た目）を使う。index.html の [data-pic] の中に描く（docs/help-pictures.md）
 *   場面：answer / hints / shared
 */

import { POKEDEX } from './pokedex.js';
import { TYPE_COLORS } from './gen-info.js';

const mon = (no) => POKEDEX.find(p => p.no === no);
const noText = (no) => `No.${String(no).padStart(4, '0')}`;

// 図鑑のマス（main.js の renderCard と同じ形）
function card(no, { answered = false, player = '', initial = false, types = false } = {}) {
    const p = mon(no);
    if (answered) {
        return `<div class="card answered"><span class="card-no">${noText(no)}</span><div class="card-body">
            <div class="card-dot" style="background:${TYPE_COLORS[p.types[0]]}"></div><div class="card-name">${p.name}</div>
            ${player ? `<div class="card-player">${player}</div>` : ''}</div></div>`;
    }
    return `<div class="card hidden-card${initial ? ' recommended' : ''}"><span class="card-no">${noText(no)}</span><div class="card-body">???
        ${initial ? `<div class="card-initial">「${[...p.name][0]}」\nから・${[...p.name].length}文字</div>` : ''}
        ${types ? `<div class="card-types">${p.types.join(' / ')}</div>` : ''}</div></div>`;
}

const panel = (body) => `<div class="pic-panel" aria-hidden="true">${body}</div>`;
const labeled = (body, note) => `<span class="pic-labeled">${body}<span class="pic-note">${note}</span></span>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(r => `<div>${r}</div>`).join('')}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';

const SCENES = {
    // 名前を入れると、そのマスが開く
    answer: () => `<div class="pic">${panel(`<span class="pic-input">ぴかちゅう</span>${arrow}${card(25)}${arrow}${card(25, { answered: true })}`)}${caption([
        'ひらがなで入れても、そのポケモンのマスが<b>開く</b>'
    ])}</div>`,

    // ヒントは先頭の1匹の頭文字、タイプは未回答のマスにタイプ
    hints: () => `<div class="pic">${panel(labeled(card(1, { initial: true }), 'ヒント') + labeled(card(4, { types: true }), 'タイプ'))}${caption([
        '<b>ヒント</b>：まだ答えていない先頭の1匹の頭文字',
        '同じ1匹でもう一度押すと、1字ずつ増える',
        '<b>タイプ</b>：未回答のマスにタイプを出す'
    ])}</div>`,

    // 共有図鑑：答えた人の名前が載る
    shared: () => `<div class="pic">${panel(card(7, { answered: true, player: 'さとし' }))}${caption([
        '<b>共有図鑑</b>では、答えた人の名前がマスに載る',
        '同じポケモンは、先に答えた人が取る'
    ])}</div>`
};

// root の中の [data-pic] に図を描く
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
