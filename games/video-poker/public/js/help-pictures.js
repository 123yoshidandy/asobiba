/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 役・配当・ダブルアップの勝ち負けは、ルールの関数（game.js の evaluateHand・payout・rankOf）で決める
 *   場面：goal / flow / hands / hands2 / double
 */

import { cardHtml, backHtml, rankLabel } from './art.js';
import { cardOf, evaluateHand, payout, rankOf, HAND_NAMES, MAX_BET, START_CREDITS, DOUBLE_LIMIT } from './game.js';

const S = 0, H = 1, D = 2, C = 3;
const [R2, R3, R4, R5, R6, R7, R8, R9, R10, J, Q, K, A] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const withNote = (body, text) => `<div class="pic-card">${body}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const row = (cards, options = {}) => `<span class="pic-row">${cards.map((card, i) => cardHtml(card, { cls: options.on?.includes(i) ? 'pic-on' : '' })).join('')}</span>`;

// 役の見本（5枚）
const SAMPLES = {
    royal: [cardOf(S, R10), cardOf(S, J), cardOf(S, Q), cardOf(S, K), cardOf(S, A)],
    straightFlush: [cardOf(H, R5), cardOf(H, R6), cardOf(H, R7), cardOf(H, R8), cardOf(H, R9)],
    four: [cardOf(S, R8), cardOf(H, R8), cardOf(D, R8), cardOf(C, R8), cardOf(S, K)],
    fullHouse: [cardOf(S, Q), cardOf(H, Q), cardOf(D, Q), cardOf(C, R4), cardOf(S, R4)],
    flush: [cardOf(D, R2), cardOf(D, R6), cardOf(D, R9), cardOf(D, J), cardOf(D, K)],
    straight: [cardOf(C, R5), cardOf(H, R6), cardOf(D, R7), cardOf(S, R8), cardOf(C, R9)],
    three: [cardOf(S, R7), cardOf(H, R7), cardOf(D, R7), cardOf(C, K), cardOf(S, R2)],
    twoPair: [cardOf(S, J), cardOf(H, J), cardOf(D, R5), cardOf(C, R5), cardOf(S, A)],
    jacks: [cardOf(S, J), cardOf(D, J), cardOf(H, R3), cardOf(C, R8), cardOf(S, K)],
    none: [cardOf(S, R10), cardOf(D, R10), cardOf(H, R3), cardOf(C, R8), cardOf(S, K)]
};

// 役の一覧の1行：札・役の名前・1枚賭けの配当
function handRow(id) {
    const cards = SAMPLES[id];
    const ok = evaluateHand(cards) === id; // 見本が、本当にその役か
    const one = payout(id, 1);
    const text = id === 'royal' ? `${one}（5枚賭けは${payout(id, MAX_BET)}）` : String(one);
    return `<div class="pic-hand">${row(cards)}<span class="pic-hand-name">${HAND_NAMES[id]}${ok ? '' : '（見本が合いません）'}<b>${text}</b></span></div>`;
}

const SCENES = {
    // 目的：5枚を配る → 残す札を選ぶ → 役
    goal: () => {
        const dealt = [cardOf(H, A), cardOf(S, R4), cardOf(D, A), cardOf(C, R9), cardOf(S, R2)];
        return pic(`${withNote(row(dealt), '配られた5枚')}${caption([`初めは <b>${START_CREDITS}</b> クレジット`, '役ができれば、賭けた枚数に応じた配当'])}`);
    },

    // 1回の流れ：A のペアを残して、3枚を引き換える。ペア以上の役ができる
    flow: () => {
        const dealt = [cardOf(H, A), cardOf(S, R4), cardOf(D, A), cardOf(C, R9), cardOf(S, R2)];
        const after = [cardOf(H, A), cardOf(C, K), cardOf(D, A), cardOf(S, A), cardOf(H, R7)];
        const hand = evaluateHand(after);
        return pic(`${withNote(row(dealt, { on: [0, 2] }), '残す札を押す')}${arrow}${withNote(row(after, { on: [0, 2] }), '引き換えた')}${caption([`A のペアを残して、3枚を引き換えると<b>${HAND_NAMES[hand]}</b>`, `配当は ${payout(hand, 1)}（1枚賭け）`])}`);
    },

    hands: () => pic(`<div class="pic-hands">${['royal', 'straightFlush', 'four', 'fullHouse', 'flush'].map(handRow).join('')}</div>`),

    hands2: () => pic(`<div class="pic-hands">${['straight', 'three', 'twoPair', 'jacks', 'none'].map(handRow).join('')}</div>`),

    // ダブルアップ：2枚のうち高い方を選ぶ
    double: () => {
        const left = cardOf(D, R5);
        const right = cardOf(S, Q);
        const win = rankOf(right) > rankOf(left);
        return pic(`${withNote(`<span class="pic-row">${backHtml()}${backHtml()}</span>`, '左右のどちらか')}${arrow}${withNote(`<span class="pic-row">${cardHtml(left, { cls: 'pic-ng' })}${cardHtml(right, { cls: win ? 'pic-on' : 'pic-ng' })}</span>`, `右を選ぶと ${rankLabel(right)} が高い：${mark(win, win ? '2倍' : '0')}`)}${caption(['高い方を当てれば<b>配当が2倍</b>、外れれば0', `続けられるのは${DOUBLE_LIMIT}回まで。同じ数字は引き分け`])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
