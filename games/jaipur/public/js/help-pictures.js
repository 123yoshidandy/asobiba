/**
 * 遊び方の図：画面と同じカード（cardHtml）・トークン（tokenHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：take / camels / exchange / same / sell / precious / end
 */

import { cardHtml, tokenHtml } from './art.js';
import { GOODS_TOKENS, BONUS_TOKENS, CAMEL_BONUS, EMPTY_STACKS_TO_END } from './game.js';

const card = (type, note = '', cls = '') => `<div class="pic-card">${cardHtml(type, { cls })}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const group = (types, note = '', picked = []) => `<div class="pic-card"><div class="pic-row">${
    types.map((t, i) => cardHtml(t, { cls: picked.includes(i) ? 'picked' : '' })).join('')}</div>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const token = (kind, value, note = '', cls = '') => `<div class="pic-card">${tokenHtml(kind, value, cls)}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const arrow = (mark = '→') => `<span class="pic-arrow" aria-hidden="true">${mark}</span>`;
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ng = '<span class="pic-mark ng">✕ 返せない</span>';
const sum = (a) => a.reduce((s, v) => s + v, 0);

const SCENES = {
    // 1枚取る：市場の商品を1枚、手札へ
    take: () => pic(`${group(['diamond', 'cloth', 'leather', 'camel', 'spice'], '市場', [1])}${arrow()}${card('cloth', '手札')}${caption(['市場の商品を<b>1枚</b>取る'])}`),

    // ラクダを全部取る：市場のラクダは全部、群れへ
    camels: () => pic(`${group(['camel', 'gold', 'camel', 'camel', 'silver'], '市場', [0, 2, 3])}${arrow()}${group(['camel', 'camel', 'camel'], '群れ（手札に数えない）')}${caption(['市場のラクダを<b>全部</b>取る'])}`),

    // 交換：2枚以上取り、同じ枚数を手札かラクダから返す
    exchange: () => pic(`${group(['diamond', 'gold'], '市場から取る', [0, 1])}${arrow('⇄')}${group(['leather', 'camel'], '手札・ラクダを返す')}${caption(['<b>2枚以上</b>取り、同じ枚数を返す'])}`),

    // 交換の制限：取った種類と同じ商品は返せない
    same: () => pic(`${card('cloth', '取る', 'picked')}${arrow('⇄')}${card('cloth', '返す')}${caption([`取った種類と同じ商品は${ng}`, '別の商品かラクダなら返せる'])}`),

    // 売る：革3枚 → 山の上から3枚、3枚以上はボーナスも
    sell: () => {
        const top = GOODS_TOKENS.leather.slice(0, 3);
        const [lo, hi] = [Math.min(...BONUS_TOKENS[3]), Math.max(...BONUS_TOKENS[3])];
        return pic(`${group(['leather', 'leather', 'leather'], '売る')}${arrow()}<div class="pic-card"><div class="pic-row">${top.map(v => tokenHtml('leather', v)).join('')}${tokenHtml('bonus b3', null)}</div><span class="pic-note">トークンの山の上から</span></div>${caption([
            `革3枚：${top.join(' + ')} = <b>${sum(top)}点</b>`,
            `3枚以上は伏せたボーナス（3枚なら${lo}〜${hi}点）も1枚`
        ])}`);
    },

    // 高い商品は2枚から
    precious: () => pic(`${card('diamond', '1枚', 'pic-ng')}<span class="pic-mark ng">✕ 売れない</span>${group(['diamond', 'diamond'], '2枚')}${arrow()}<div class="pic-row">${GOODS_TOKENS.diamond.slice(0, 2).map(v => tokenHtml('diamond', v)).join('')}</div>${caption(['ダイヤ・金・銀は<b>2枚以上</b>から'])}`),

    // 終わり：トークンの山が3種類なくなる → ラクダの多い方に5点
    end: () => pic(`<div class="pic-card"><div class="pic-row">${tokenHtml('diamond', '0', '', 'empty')}${tokenHtml('gold', '0', '', 'empty')}${tokenHtml('cloth', '0', '', 'empty')}</div><span class="pic-note">山が${EMPTY_STACKS_TO_END}種類なくなる</span></div>${arrow()}${token('camel', CAMEL_BONUS, 'ラクダの多い方')}${caption(['ラウンドが終わる', `ラクダの多い方に<b>${CAMEL_BONUS}点</b>`])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
