/**
 * 遊び方の図：画面と同じ札（ui.js の cardHtml）で描く。勝ち負けと点は game.js の関数で出す
 * index.html の [data-pic] の中に描く。場面：beats（強さ）/ score（点数の例）
 */
import { winnerIndex, bonusOf, roundPoints, cardName } from './game.js';

// 左が右に勝つ組（どちらを先に出しても同じ）
export const BEATS = [['P1', 'M1'], ['K', 'P1'], ['M1', 'K'], ['k2', 'g14']];
// 2回と宣言して2回取り、この回を人魚で大頭領から取った例
export const TRICK = [{ seat: 0, card: 'K' }, { seat: 1, card: 'M1' }, { seat: 2, card: 'E1' }];
export const SCORE = { bid: 2, won: 2, round: 3 };

export const SCENES = {
    beats: (cardHtml) => `<div class="pic"><div class="pic-panel pic-pairs">${BEATS.map(([a, b]) =>
        `<span class="pic-row" role="img" aria-label="${cardName(a)}は${cardName(b)}に勝つ">${cardHtml(a)}<b class="pic-arrow">＞</b>${cardHtml(b)}</span>`).join('')}</div>
        <div class="pic-cap">左が勝ちます。海賊・大頭領・人魚は<b>三すくみ</b>。黒旗は、ほかの色のどの数にも勝ちます</div></div>`,
    score: (cardHtml) => {
        const bonus = bonusOf(TRICK);
        const winner = winnerIndex(TRICK);
        const total = roundPoints(SCORE.bid, SCORE.won, SCORE.round, bonus);
        return `<div class="pic"><div class="pic-panel" role="img" aria-label="大頭領、人魚、白旗の順に出して、人魚が取る">${TRICK.map((p, i) =>
            `<span class="pic-group">${cardHtml(p.card)}<span class="pic-note">${i === winner ? '★取る' : '　'}</span></span>`).join('')}</div>
            <div class="pic-cap">${SCORE.bid}回と宣言して、ぴったり${SCORE.won}回。宣言×20＝${SCORE.bid * 20}に足し点${bonus}で<b>${total}点</b></div></div>`;
    }
};

export function renderHelpPictures(root, cardHtml) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw(cardHtml);
    });
}
