/**
 * 遊び方の図：画面と同じトランプ・数え上げ・ハート（art.js）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / guess / tie / count / solo / turns
 * 当たり外れと、倍率・順位は、ゲームの判定（strengthOf・multiplierFor・oddsOf）で決める
 */

import { cardHtml, backHtml, rankStripHtml, heartsHtml } from './art.js';
import { RANKS, LIVES, TURNS, BASE_POINTS, STREAK_STEP, MAX_MULTIPLIER, strengthOf, multiplierFor, oddsOf, countRanks, rankText, DECK } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const row = (cards, text = '', cls = '') => `<div class="pic-card"><span class="pic-row ${cls}">${cards.join('')}</span>${note(text)}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const score = (text, cls = '') => `<span class="pic-score ${cls}">${text}</span>`;

// ハイと予想したときの結果（当たり・外れ・引き分け）
const resultOf = (from, card, choice) => {
    const diff = strengthOf(card) - strengthOf(from);
    if (diff === 0) return 'tie';
    return (choice === 'high') === (diff > 0) ? 'hit' : 'miss';
};

// 数え上げの見本：7 の場の札で、いくつか札が出たあとの山札の残り
const sampleCounts = () => countRanks(DECK.filter(card => !['2S', '2H', '3S', '4D', '9C', 'KS', 'KH', 'AD', '7D', 'TC'].includes(card)));

const SCENES = {
    // 目的：場の札と、めくる前の山札
    goal: () => pic(`${row([cardHtml('7H')], '場の札')}${arrow}${row([backHtml()], '次の札')}${caption(['次の札は、場の札より', '<b>高い（ハイ）</b>か<b>低い（ロー）</b>か？'])}`),

    // 予想する：ハイと予想して、高ければ当たり、低ければ外れ
    guess: () => {
        const from = '7H';
        const cases = [['KD', 'ハイ'], ['3S', 'ハイ']];
        const cells = cases.map(([card, text]) => {
            const ok = resultOf(from, card, 'high') === 'hit';
            return `${row([cardHtml(from)], '場の札')}${arrow}${row([cardHtml(card, { cls: ok ? 'pic-pick' : 'pic-ng' })], `${text}と予想`)}${mark(ok, ok ? '当たり' : '外れ')}`;
        });
        return pic(`${cells.join('')}${caption([`強さは ${RANKS.map(r => (r === 'T' ? '10' : r)).join(' ＜ ')}`, '当たると、続けて予想する'])}`);
    },

    // 引き分け：同じ強さなら、当たりでも外れでもない
    tie: () => {
        const from = '9H';
        const card = '9S';
        return pic(`${row([cardHtml(from)], '場の札')}${arrow}${row([cardHtml(card)], `同じ ${rankText(card)}`)}<span class="pic-mark tie">△ 引き分け</span>${caption(['<b>連続はそのまま</b>', 'めくった札が、新しい場の札'])}`);
    },

    // 数えるヒント：場の札より強い札（右）と弱い札（左）の残り
    count: () => {
        const counts = sampleCounts();
        const odds = oddsOf(counts, '7H');
        return pic(`${row([cardHtml('7H')], '場の札')}${rankStripHtml(counts, '7H', { mini: true })}${caption([`ロー側 <b>${odds.low}</b>枚・ハイ側 <b>${odds.high}</b>枚`, `${odds.high > odds.low ? 'ハイ' : 'ロー'}のほうが、残りが多い`])}`);
    },

    // 1人用：ライフと、連続による倍率
    solo: () => {
        const steps = [0, STREAK_STEP, STREAK_STEP * 2, STREAK_STEP * (MAX_MULTIPLIER - 1)];
        return pic(`<span class="hearts">${heartsHtml(LIVES, LIVES)}</span>${arrow}<span class="hearts">${heartsHtml(LIVES - 1, LIVES)}</span>${note('外れると、ライフ −1')}
            <div class="pic-cap">${steps.map(streak => `<div>${streak}連続〜：${BASE_POINTS} × <b>${multiplierFor(streak)}</b> = ${BASE_POINTS * multiplierFor(streak)}点</div>`).join('')}</div>`);
    },

    // 2〜4人：外れたら交代。全員が番を終えたら終わり
    turns: () => pic(`${score('あお 4連続', 'best')}${arrow}${score('みどり 2連続')}${arrow}${score('あお …')}${caption(['外れたら<b>次の人に交代</b>', `全員が${TURNS}回ずつ番を終えたら終わり`, '最高の連続が多い人の勝ち'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
