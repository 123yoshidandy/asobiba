/**
 * 遊び方の図：画面と同じトランプ（art.js の faceHtml・backHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：end / turn / match / miss / suits / joker / solo
 * そろうかどうかは、ゲームの判定（sameRank）から出す
 */

import { faceHtml, backHtml, rankLabel } from './art.js';
import { sameRank, JOKERS, COUNTS } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const group = (body, text = '') => `<div class="pic-card"><span class="pic-row">${body}</span>${note(text)}</div>`;
// 2枚がそろうかの印（色だけでなく、記号と文字で示す）
const verdict = (a, b) => (sameRank(a, b)
    ? '<span class="pic-mark ok">○ そろう</span>'
    : '<span class="pic-mark ng">✕ そろわない</span>');
const pair = (a, b) => `<div class="pic-card"><span class="pic-row">${faceHtml(a)}${faceHtml(b)}</span>${verdict(a, b)}</div>`;

const SCENES = {
    // 終わり：取った組が一番多い人の勝ち
    end: () => {
        const pairs = [11, 9, 6];
        const best = Math.max(...pairs);
        return pic(`${pairs.map(n => `<div class="pic-card"><span class="pic-score ${n === best ? 'best' : ''}">${n}<small>組</small></span>${note(n === best ? '勝ち' : '')}</div>`).join('')}${caption(['取った組が一番多い人の勝ち', '同じ数なら、その全員の勝ち'])}`);
    },

    // 手番：伏せたカードから2枚めくる
    turn: () => pic(`${group(backHtml().repeat(4), '伏せたカード')}${arrow}${group(`${faceHtml('7S')}${backHtml()}${backHtml()}${faceHtml('KD')}`, '2枚めくる')}`),

    // そろった：2枚とも取って、もう1回
    match: () => {
        const [a, b] = ['7S', '7H'];
        return pic(`${pair(a, b)}${arrow}${caption([`${rankLabel(a)} と ${rankLabel(b)} で同じ数字`, '2枚とも取って、もう1回めくる'])}`);
    },

    // 違った：伏せて、次の人へ
    miss: () => {
        const [a, b] = ['7S', 'KD'];
        return pic(`${pair(a, b)}${arrow}${group(backHtml().repeat(2), '伏せる')}${caption([`${rankLabel(a)} と ${rankLabel(b)} は違う数字`, '次の人の番になる'])}`);
    },

    // マークと色は関係ない
    suits: () => pic(`${pair('9C', '9D')}${pair('9C', 'TC')}${caption(['黒と赤でも、数字が同じならそろう', 'マークが同じでも、数字が違えばそろわない'])}`),

    // ジョーカーどうし
    joker: () => pic(`${pair(JOKERS[0], JOKERS[1])}${pair(JOKERS[0], 'AS')}${caption([`${COUNTS.at(-1)}枚のときだけ、ジョーカーが${JOKERS.length}枚入る`])}`),

    // 1人：手数とタイム
    solo: () => pic(`<div class="pic-card"><span class="pic-score best">38<small>手</small></span>${note('手数')}</div><div class="pic-card"><span class="pic-score">2:14</span>${note('タイム')}</div>${caption(['2枚めくるたびに、手数が1つ増える', '手数が少ないほど、よい記録'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
