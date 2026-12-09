/**
 * 遊び方の図：画面と同じカード・課題・順番のトークン・通信の●で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、[data-pic] の中に renderHelpPictures(root) で描く
 *   場面：follow / trick / rocket / task / tokens / comm
 */

import { TOKEN_NAMES, parseCard } from './missions.js';
import { trickWinner } from './game.js';

// main.js の cardHtml・tokenHtml・taskHtml・commHtml と同じ（main.js は読み込むと画面を作り始めるので、ここに写す）
function cardHtml(card, cls = '') {
    if (!card) return `<span class="card back ${cls}"></span>`;
    const { suit, rank } = parseCard(card);
    return `<span class="card ${suit} ${cls}"><span class="rank">${rank}</span><svg class="sym" aria-hidden="true"><use href="#sym-${suit}"/></svg><svg class="big" aria-hidden="true"><use href="#sym-${suit}"/></svg></span>`;
}
const tokenHtml = (token) => (token ? `<span class="token${token === 'omega' ? ' omega' : ''}">${TOKEN_NAMES[token]}</span>` : '');
const taskHtml = (card, { token = null, done = false } = {}) => {
    const check = done ? '<span class="check"><svg aria-hidden="true"><use href="#sym-check"/></svg></span>' : '';
    return `<span class="task${done ? ' done' : ''}">${cardHtml(card)}${tokenHtml(token)}${check}</span>`;
};
const commHtml = (card, position) => `<span class="comm">${cardHtml(card)}<span class="dot ${position}"></span></span>`;

// 部品と、その下の注記
const item = (body, note = '') => `<div class="pic-item">${body}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ng = '<span class="pic-tag ng">✕</span>';

// 1つのトリック：出した順に並べ、勝ったカードに金の枠（勝ちは game.js の trickWinner で決める）
function trick(cards, names) {
    const win = trickWinner(cards.map(card => ({ card }))).card;
    return cards.map((card, i) => item(cardHtml(card, card === win ? 'pic-win' : ''), card === win ? `${names[i]}・勝ち` : names[i])).join('');
}

const SCENES = {
    // 最初に出された色を持っていれば、その色を出す
    follow: () => row(`${item(cardHtml('pink5'), '最初')}${arrow}${item(cardHtml('pink2', 'pic-new'), '出す')}${item(cardHtml('blue9', 'dim'), `${ng} 出せない`)}${caption(['桃を持っていれば、桃を出す'])}`),

    // 出された色で一番大きいカードが勝つ（ほかの色は大きくても勝てない）
    trick: () => row(`${trick(['pink5', 'pink8', 'blue9'], ['1番', '2番', '3番'])}${caption(['青の9は色が違うので勝てない'])}`),

    // ロケットは切り札
    rocket: () => row(`${trick(['green6', 'green9', 'rocket1'], ['1番', '2番', '3番'])}${caption(['ロケットは切り札。小さくても勝つ'])}`),

    // 課題：持ち主が取れば達成
    task: () => row(`${item(taskHtml('yellow7'), 'あなたの課題')}${arrow}${item(taskHtml('yellow7', { done: true }), '取った')}${caption([
        'あなたが取れば達成',
        `ほかの人が取ったら ${ng} 失敗`
    ])}`),

    // 順番のトークン
    tokens: () => row(`${item(taskHtml('blue3', { token: 1 }), '1番目')}${item(taskHtml('green8', { token: 2 }), '2番目')}${item(taskHtml('pink4', { token: '>' }), '先')}${item(taskHtml('yellow2', { token: '>>' }), 'あと')}${item(taskHtml('blue6', { token: 'omega' }), '最後')}`),

    // 通信：●の位置で、その色の一番上・唯一・一番下
    comm: () => row(`${item(commHtml('pink9', 'top'), '一番上')}${item(commHtml('green4', 'single'), '唯一')}${item(commHtml('blue2', 'bottom'), '一番下')}${caption(['手札のその色の中での位置を●で伝える'])}`)
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
