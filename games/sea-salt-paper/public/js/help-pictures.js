/**
 * 遊び方の図：画面と同じカード（cardHtml・cardBackHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：draw / duo / collect / multi / mermaid / stop / last
 */

import { cardHtml, cardBackHtml } from './art.js';
import { CARDS, COLOR_NAMES, COLLECT_POINTS, MULTIPLIERS, TYPES } from './cards.js';
import { END_THRESHOLD, MERMAIDS_TO_WIN } from './game.js';

// 種類と色から、最初に見つかる札を描く（絵だけを出す。名前は説明の文字で添える）
const card = (type, color, extra = 'small') => cardHtml(CARDS.find(c => c.type === type && (!color || c.color === color)).id, { cls: extra });
const back = (extra = 'small') => cardBackHtml({ cls: extra });
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const note = (text) => `<span class="pic-note">${text}</span>`;
const unit = (body, text) => `<div class="pic-unit">${body}${text ? note(text) : ''}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const cards = (...list) => `<div class="pic-cards">${list.join('')}</div>`;
const line = (body) => `<div class="pic-line">${body}</div>`;
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const stack = (lines) => `<div class="pic-stack">${lines.join('')}</div>`;
const chip = (color, n) => `<span class="pic-chip c-${color}">${COLOR_NAMES[color]} <b>${n}</b></span>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(l => `<div>${l}</div>`).join('')}</div>`;

const SCENES = {
    // 引く：山札から2枚を見て1枚を手札へ、もう1枚を捨て札の山へ。または、捨て札の山の一番上
    draw: () => row(stack([
        line(`${unit(back(), '山札')}${arrow}${unit(card('fish', 'darkBlue'), '手札へ')}${unit(card('crab', 'yellow'), '捨て札へ')}`),
        line(`${unit(card('boat', 'black'), '捨て札の一番上')}${arrow}${unit(card('boat', 'black'), '手札へ')}${note('または')}`)
    ])),

    // 2枚組：同じ種類の2枚か、泳ぐ人とサメで1点。ほかの組み合わせは組にならない
    duo: () => row(stack([
        line(`${cards(card('crab', 'darkBlue'), card('crab', 'yellow'))}${mark(true, `${TYPES.crab.name}2枚で1点`)}`),
        line(`${cards(card('swimmer', 'black'), card('shark', 'purple'))}${mark(true, `${TYPES.swimmer.name}とサメで1点`)}`),
        line(`${cards(card('crab', 'darkBlue'), card('boat', 'black'))}${mark(false, '種類がちがうと組にならない')}`)
    ])),

    // 集める：枚数で点が決まる（点は COLLECT_POINTS から引く）
    collect: () => {
        const shell = (n) => COLLECT_POINTS.shell[n];
        const octopus = (n) => COLLECT_POINTS.octopus[n];
        return row(stack([
            line(`${cards(card('shell', 'darkBlue', 'mini'), card('shell', 'yellow', 'mini'), card('shell', 'black', 'mini'))}<b class="pic-pt">${TYPES.shell.name}3枚 ${shell(3)}点</b>`),
            line(`${cards(card('octopus', 'lightBlue', 'mini'), card('octopus', 'yellow', 'mini'))}<b class="pic-pt">${TYPES.octopus.name}2枚 ${octopus(2)}点</b>`),
            line(`${cards(card('shell', 'green', 'mini'))}<b class="pic-pt">${TYPES.shell.name}1枚 ${shell(1)}点</b>${note('1枚だけでは点にならない')}`)
        ]));
    },

    // 倍にする：灯台は、ボート1枚につき1点（灯台自身は数えない）
    multi: () => {
        const m = MULTIPLIERS.lighthouse;
        const boats = 2;
        return row(`${cards(card('lighthouse', null), card('boat', 'darkBlue'), card('boat', 'black'))}${caption([`ボート${boats}枚 × ${m.each}点`, `＝ <b>${boats * m.each}点</b>`])}`);
    },

    // 人魚：1枚目は一番多い色の枚数、2枚目は2番目に多い色の枚数。4枚そろえばその場で勝ち
    mermaid: () => row(`${cards(card('mermaid', null), card('mermaid', null))}${caption([
        `1枚目：一番多い色 ${chip('darkBlue', 5)}`,
        `2枚目：2番目に多い色 ${chip('black', 3)}`,
        '＝ <b>8点</b>'
    ])}${cards(...Array.from({ length: MERMAIDS_TO_WIN }, () => card('mermaid', null, 'mini')))}${caption([`${MERMAIDS_TO_WIN}枚そろえたら、その場で勝ち`])}`),

    // ストップ：7点以上で宣言できる。すぐに終わる
    stop: () => row(`<span class="pic-pill">手札と出した組で ${END_THRESHOLD}点以上</span>${arrow}<span class="pic-pill">ストップ</span>${caption(['すぐに終わり、全員がカードの点を得る'])}`),

    // ラストチャンス：宣言した人の点が一番多ければ（同点を含む）宣言した人が得をする。そうでなければほかの人
    last: () => row(`<table class="pic-table"><thead><tr><th></th><th>宣言した人</th><th>ほかの人</th></tr></thead><tbody>
        <tr><th>一番多い（同点を含む）</th><td class="win">カードの点 ＋ 色</td><td>色だけ</td></tr>
        <tr><th>そうでない</th><td>色だけ</td><td class="win">カードの点</td></tr>
    </tbody></table>${note('色 ＝ 色のボーナス（一番多い色の枚数）')}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
