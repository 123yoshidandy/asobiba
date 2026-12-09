/**
 * 遊び方の図：画面と同じダイス（art.js の dieHtml）・宣言の札・盤のマス（.board・.field）で、小さな場面を描く
 * ui.js の renderHelp の文字列に ${pic('count')} のように入れる（docs/help-pictures.md）
 *   場面：count / star / raise / reroll / challenge
 */

import { dieHtml, faceSvg } from './art.js';
import { STAR, FIELDS, position, isRaise, matches } from './bids.js';

// ui.js の bidHtml と同じ（ui.js は読み込むと画面を作り始めるので、ここに写す）
const bidHtml = (bid) => `<span class="bid">${dieHtml(bid.face, { cls: 'tiny' })}<span class="x">×</span><b>${bid.qty}</b></span>`;

const panel = (body, note = '') => `<div class="pic-panel">${note ? `<span class="pic-note">${note}</span>` : ''}${body}</div>`;
const caption = (rows) => `<div class="pic-cap">${rows.map(r => `<div>${r}</div>`).join('')}</div>`;

// 全員のダイスを見せて、宣言の目に合うダイスに印（合わないダイスは薄く）
function reveal(hands, face) {
    const rows = hands.map(([who, dice]) => `<div class="pic-hand"><span>${who}</span><span class="pic-dice">${dice.map(v =>
        dieHtml(v, { cls: `tiny ${matches(v, face) ? 'hit' : 'miss'}` })).join('')}</span></div>`).join('');
    const count = hands.flatMap(([, dice]) => dice).filter(v => matches(v, face)).length;
    return { rows: `<div class="pic-hands">${rows}</div>`, count };
}

const HANDS = [
    ['あなた', [4, 2, STAR, 5, 1]],
    ['CPU 1', [3, 4, 4, 1, 5]],
    ['CPU 2', [STAR, 2, 3, 3, 4]]
];

const SCENES = {
    // 数の宣言：その目と星を合わせて数える
    count: () => {
        const { rows, count } = reveal(HANDS, 4);
        return `<div class="pic pic-stack">${panel(rows, `${bidHtml({ qty: 5, face: 4 })} の宣言なら`)}${caption([
            `4と${dieHtml(STAR, { cls: 'tiny inline' })}を数えて <b>${count}個</b>`
        ])}</div>`;
    },

    // 星の宣言：星だけを数える
    star: () => {
        const { rows, count } = reveal(HANDS, STAR);
        return `<div class="pic pic-stack">${panel(rows, `${bidHtml({ qty: 2, face: STAR })} の宣言なら`)}${caption([
            `星だけを数えて <b>${count}個</b>`
        ])}</div>`;
    },

    // 上げ方：盤のより先のマスへ、または同じ数のまま目を上げる
    raise: () => {
        const current = { qty: 3, face: 4 };
        const cur = position(current);
        const fields = FIELDS.filter(f => f.pos >= cur - 1 && f.pos <= cur + 5).map(f => {
            const can = f.star ? isRaise(current, { qty: f.qty, face: STAR }) : [1, 2, 3, 4, 5].some(face => isRaise(current, { qty: f.qty, face }));
            const here = f.pos === cur;
            const cls = `field${f.star ? ' star' : ''}${can ? ' can' : ''}${f.pos < cur ? ' past' : ''}${here ? ' has' : ''}`;
            return `<div class="${cls}">${f.star ? `<span class="s">${faceSvg(STAR)}</span>` : ''}<span class="q">${f.qty}</span>${here ? dieHtml(current.face, { cls: 'marker' }) : ''}</div>`;
        }).join('');
        return `<div class="pic pic-stack">${panel(`<div class="board pic-board">${fields}</div>`, `今の宣言 ${bidHtml(current)}（赤のマス）`)}${caption([
            '白い枠のマスへ上げる（目は自由）',
            `同じ数のままなら目を上げる：${bidHtml(current)} → ${bidHtml({ qty: 3, face: 5 })}`
        ])}</div>`;
    },

    // 振り直し：宣言に合うダイスを見せ、残りを振り直す（1個はカップに残す）
    reroll: () => {
        const dice = [4, 2, STAR, 4, 1];
        const row = dice.map(v => dieHtml(v, { cls: matches(v, 4) ? 'sel' : '' })).join('');
        return `<div class="pic">${panel(`<div class="pic-dice pic-lift">${row}</div>`, `${bidHtml({ qty: 6, face: 4 })} と宣言して`)}${caption([
            '合う3個を見せ、残りの2個を振り直す',
            '1個はカップに残す'
        ])}</div>`;
    },

    // ブラフ！の結果（宣言 4×7）
    challenge: () => {
        const bid = { qty: 7, face: 4 };
        const row = (count, text) => `<div class="pic-result"><span>実際 <b>${count}個</b></span><span>${text}</span></div>`;
        return `<div class="pic">${panel(`${row(5, `宣言した人が <b class="pic-loss">−${bid.qty - 5}</b>`)}${row(9, `疑った人が <b class="pic-loss">−${9 - bid.qty}</b>`)}${row(7, `宣言した人以外が <b class="pic-loss">−1</b>`)}`, `${bidHtml(bid)} に「ブラフ！」`)}</div>`;
    }
};

export const pic = (name) => SCENES[name]();
