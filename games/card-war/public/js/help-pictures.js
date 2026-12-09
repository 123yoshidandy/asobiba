/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml・backHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / compare / war / basic / strategy / end
 * 勝ち負けは、ゲームの判定（strengthOf）で決める
 */

import { cardHtml, backHtml } from './art.js';
import { RANKS, MAX_ROUNDS, WAR_DOWN, PEEK, strengthOf, rankText } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const row = (cards, text = '', cls = '') => `<div class="pic-card"><span class="pic-row ${cls}">${cards.join('')}</span>${note(text)}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const backs = (count) => Array.from({ length: count }, () => backHtml());
const faces = (cards, pick = -1) => cards.map((c, i) => cardHtml(c, { cls: i === pick ? 'pic-pick' : '' }));

// 強いほうの席（同じなら -1）
const winnerOf = (a, b) => (strengthOf(a) === strengthOf(b) ? -1 : strengthOf(a) > strengthOf(b) ? 0 : 1);

const SCENES = {
    // 目的：26枚ずつ配り、相手の札をすべて取る
    goal: () => pic(`${row(backs(3), 'あなた 26枚', 'tight')}<span class="pic-vs" aria-hidden="true">VS</span>${row(backs(3), '相手 26枚', 'tight')}${caption(['52枚を<b>26枚ずつ</b>配る', '相手の札を<b>すべて取れば</b>勝ち'])}`),

    // めくる：強いほうが両方を取る。強さの順は 2 が最弱、A が最強
    compare: () => {
        const [mine, theirs] = ['KH', '7S'];
        const winner = winnerOf(mine, theirs);
        return pic(`${row(faces([mine], winner === 0 ? 0 : -1), 'あなた')}${row(faces([theirs]), '相手')}${arrow}${row(backs(2), '2枚とも取る', 'tight')}${caption([`${rankText(mine)} は ${rankText(theirs)} より強い`, `強さ：${RANKS.map(r => (r === 'T' ? '10' : r)).join(' ＜ ')}`])}`);
    },

    // 戦争：同じ強さなら、伏せた札3枚と、表の1枚で決める
    war: () => {
        const tie = ['9H', '9S'];
        const final = ['QD', '4C'];
        const winner = winnerOf(final[0], final[1]);
        const total = tie.length + WAR_DOWN * 2 + final.length;
        return pic(`${row(faces(tie), '同じ強さ')}${arrow}${row([...backs(WAR_DOWN), ...faces([final[0]], winner === 0 ? 0 : -1)], 'あなた', 'tight')}${row([...backs(WAR_DOWN), ...faces([final[1]])], '相手', 'tight')}${caption([`伏せ札${WAR_DOWN}枚と、表の1枚を出す`, `Q が強いので、場の<b>${total}枚</b>を取る`])}`);
    },

    // 基本モード：山の一番上を出す
    basic: () => pic(`${row(backs(3), '山の一番上', 'tight')}${arrow}${row(faces(['8D']), 'めくる')}${caption(['選ぶ札はない', '進め方は、<b>手動</b>か<b>自動</b>（速さを選べる）'])}`),

    // 戦略モード：上から3枚のうち、1枚を選ぶ
    strategy: () => {
        const top = ['5C', 'KD', '9H'];
        return pic(`${row(faces(top, 1), `上の${PEEK}枚から選ぶ`)}${arrow}${row(faces([top[1]]), '出す')}${caption(['選ばなかった2枚は、上に残る', mark(true, '強い札は、強い札の相手に') + ' ' + mark(false, '弱い札を捨てる手も')])}`);
    },

    // 終わり：手札がなくなったら負け。200回で札の多いほう
    end: () => pic(`<span class="pic-score worst">0枚</span>${arrow}<span class="pic-score best">52枚</span>${caption(['手札がなくなった人の負け', `<b>${MAX_ROUNDS}回</b>めくったら、札が多いほうの勝ち`])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
