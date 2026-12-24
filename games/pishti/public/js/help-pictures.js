/**
 * 遊び方の図：画面と同じカード（art.js の cardHtml・backHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：start / match / miss / jack / pishti / jackpishti / points / score
 * 取れるか・ピシュティの点・札の点・得点は、ゲームの判定（captures・pishtiPoints・cardPoints・scoreRound）から計算する
 */

import { cardHtml, backHtml } from './art.js';
import { rankOf, captures, pishtiPoints, cardPoints, scoreRound, POINTS, TWO_CLUBS, TEN_DIAMONDS } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const row = (cards, { cls = '' } = {}) => `<span class="pic-row ${cls}">${cards.map(c => cardHtml(c)).join('')}</span>`;
const group = (cards, text = '', options) => `<div class="pic-card">${row(cards, options)}${note(text)}</div>`;
// 場：いちばん上の札だけが表。下に伏せた札を、count - 1 枚（3枚まで）重ねる
const pile = (top, count, text = '', { win = false } = {}) => {
    const backs = Math.min(3, Math.max(0, count - 1));
    return `<div class="pic-card"><span class="pic-pile ${win ? 'pic-win' : ''}" style="--back:${backs}">${Array.from({ length: backs }, (_, i) => `<span class="under" style="--i:${i + 1}">${backHtml()}</span>`).join('')}${cardHtml(top, { cls: 'top' })}</span>${note(text)}</div>`;
};
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const plus = '<span class="pic-arrow" aria-hidden="true">＋</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;

const SCENES = {
    // 最初の場：4枚を重ねて、いちばん上だけ表。手札は4枚
    start: () => pic(`${pile('7H', 4, '場（4枚）')}${plus}${group(['AS', '4D', '9C', 'KH'], '手札4枚')}
        ${caption(['場は、いちばん上の1枚だけ表', '下の3枚は伏せたまま'])}`),

    // 同じ数字で、場を全部取る
    match: () => {
        const top = '6D';
        const card = '6S';
        const ok = captures(card, top);
        return pic(`${pile(top, 3, '場（3枚）', { win: ok })}${plus}${group([card], '出す')}${arrow}${taken(top, card)}
            ${caption([`場のいちばん上が ${rankOf(top)}、出した札も ${rankOf(card)}`, '同じ数字なので、場の札を全部取る'])}`);
    },

    // 違う数字なら、場に重なる
    miss: () => {
        const top = '6D';
        const card = '9C';
        return pic(`${pile(top, 3, '場（3枚）')}${plus}${group([card], '出す')}${arrow}${pile(card, 4, '場（4枚）')}
            <div class="pic-card">${ngMark(`${rankOf(top)} と ${rankOf(card)} は違う`)}</div>
            ${caption(['違う数字は取れない', '出した札が、場のいちばん上になる'])}`);
    },

    // J は、どんな札の上でも取れる
    jack: () => {
        const top = '4C';
        const card = 'JH';
        return pic(`${pile(top, 3, '場（3枚）', { win: captures(card, top) })}${plus}${group([card], 'J を出す')}${arrow}${taken(top, card)}
            ${caption(['J は、どんな札の上でも、場を全部取れる', '場が空のときは、取るものがない'])}`);
    },

    // ピシュティ：場が1枚のときに取る
    pishti: () => {
        const top = '8S';
        const card = '8H';
        const pts = pishtiPoints(card, top, 1);
        return pic(`${pile(top, 1, '場（1枚）', { win: true })}${plus}${group([card], '出す')}${arrow}${group([top, card], 'ピシュティ！')}
            ${caption([`場に1枚だけのとき、同じ数字で取ると <b>${pts}点</b>`])}`);
    },

    // J のピシュティ
    jackpishti: () => {
        const top = 'JD';
        const card = 'JC';
        const pts = pishtiPoints(card, top, 1);
        return pic(`${pile(top, 1, '場（1枚）', { win: true })}${plus}${group([card], 'J を出す')}${arrow}${group([top, card], 'J ピシュティ！')}
            ${caption([`場の1枚が J で、J で取ると <b>${pts}点</b>`, 'ほかの1枚を J で取っても、ピシュティにはならない'])}`);
    },

    // 札の点：A と J は1点、クラブの2は2点、ダイヤの10は3点
    points: () => {
        const line = (cards, label, pts) => `<div class="pic-line"><span class="pic-item">${label}</span><span class="pic-row">${cards.map(c => cardHtml(c, { cls: 'pic-mini' })).join('')}</span><span class="pic-pts">${pts}</span></div>`;
        return pic(`<div class="pic-stack">
            ${line(['AS', 'AH', 'AD', 'AC'], 'A', `1枚 ${cardPoints('AS')}点`)}
            ${line(['JS', 'JH', 'JD', 'JC'], 'J', `1枚 ${cardPoints('JS')}点`)}
            ${line([TWO_CLUBS], 'クラブの2', `${cardPoints(TWO_CLUBS)}点`)}
            ${line([TEN_DIAMONDS], 'ダイヤの10', `${cardPoints(TEN_DIAMONDS)}点`)}
            <div class="pic-line"><span class="pic-item">札の枚数</span><span class="pic-pts">一番多い人 ${POINTS.cards}点</span></div>
        </div>${caption(['札の点は、全部で16点（枚数の3点を除く）', 'ピシュティの点は、ほかに足す'])}`);
    },

    // 得点の例。例のラウンドを scoreRound で数える
    score: () => {
        const captured = [['10D', '2C', 'AC', 'JS', '3S', 'AH', 'KD', 'QD', 'JC', '4S', '9H', '3H', '9S', '8D', '7C', '5C', '5S', '8H', 'QS', '6C', '4C', '2H', '7H', '9D', 'KH', '6S', '3D', '5H'],
            ['5D', '7S', '6H', '4D', 'AD', 'AS', 'JD', 'JH', '2S', '8S', '10C', '10H', 'KS', 'QH', '3C', '2D', 'KC', '6D', '9C', '4H', '7D', '8C', 'QC', '10S']];
        const d = scoreRound(captured, [{ normal: 0, jack: 0 }, { normal: 1, jack: 0 }]);
        const mark = (seat, pts) => (seat === 0 ? `<b class="mine">あなた</b> +${pts}` : seat === 1 ? `相手 +${pts}` : '－');
        const both = (counts, each) => `<b class="mine">あなた</b> +${counts[0] * each}・相手 +${counts[1] * each}`;
        return pic(`<div class="pic-stack">
            <div class="pic-line"><span class="pic-item">札の枚数</span>${mark(d.cards.winner, POINTS.cards)}<span class="pic-pts">${d.cards.counts.join(' 対 ')}枚</span></div>
            <div class="pic-line"><span class="pic-item">クラブの2</span>${mark(d.twoClubs, POINTS.twoClubs)}<span class="pic-pts">${cardHtml(TWO_CLUBS, { cls: 'pic-mini' })}</span></div>
            <div class="pic-line"><span class="pic-item">ダイヤの10</span>${mark(d.tenDiamonds, POINTS.tenDiamonds)}<span class="pic-pts">${cardHtml(TEN_DIAMONDS, { cls: 'pic-mini' })}</span></div>
            <div class="pic-line"><span class="pic-item">A</span>${both(d.aces.counts, POINTS.ace)}</div>
            <div class="pic-line"><span class="pic-item">J</span>${both(d.jacks.counts, POINTS.jack)}</div>
            <div class="pic-line"><span class="pic-item">ピシュティ</span>${both(d.pishti.normal, POINTS.pishti)}</div>
        </div>${caption([`この例は あなた ${d.points[0]}点・相手 ${d.points[1]}点`, '札の枚数は、同数だとだれにも入らない'])}`);
    }
};

// 取る図の右側（場のいちばん上の札と、出した札）
function taken(top, card) {
    return group([top, card], '全部取る');
}

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
