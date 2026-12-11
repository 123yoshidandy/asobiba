/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：end / deal / exchange / point / sequence / set / compare / trick / lead / majority
 * 点・勝ち負けは、ゲームの判定の関数（analyzeHand・compareDeclarations・trickWinner）と定数から計算する
 */

import { cardHtml, backHtml } from './art.js';
import { DEALS, HAND_SIZE, TALON_SIZE, ELDER_MAX, MAJORITY_POINTS, CAPOT_POINTS, SEQUENCE_POINTS, SET_POINTS, analyzeHand, compareDeclarations, trickWinner } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '') => `<div class="pic-card">${cardHtml(c, { cls })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const score = (value, text = '', best = false) => `<div class="pic-card"><span class="pic-score ${best ? 'best' : ''}">${value}</span>${note(text)}</div>`;
const row = (cards, cls = '') => `<span class="pic-row">${cards.map(c => cardHtml(c, { cls })).join('')}</span>`;

const SCENES = {
    // 終わり：ディールの点を重ねる
    end: () => pic(`${score('宣言', '交換のあと')}<span class="pic-arrow" aria-hidden="true">＋</span>${score('トリック', '12回')}${arrow}${score(`${DEALS[1]}回`, '点が高い人の勝ち', true)}${caption([`1回の配りが<b>1ディール</b>。<b>${DEALS.join('・')}回</b>から選ぶ`, 'ディールごとに、宣言とトリックで点を取る'])}`),

    // 配り：12枚ずつと、山札8枚
    deal: () => pic(`<div class="pic-card">${row(['AH', 'KH', 'QH', 'JH', 'TH', 'AS', 'KS', 'QS', 'AD', 'KD', '9C', '7C'].slice(0, 6))}${note(`手札 ${HAND_SIZE}枚ずつ`)}</div>${arrow}<div class="pic-card"><span class="pic-row">${backHtml()}${backHtml()}${backHtml()}</span>${note(`山札 ${TALON_SIZE}枚`)}</div>${caption([`各自に<b>${HAND_SIZE}枚</b>、残りの<b>${TALON_SIZE}枚</b>が山札`, '親でない人が<b>エルダー</b>（先に交換して、先に出す）'])}`),

    // 交換：弱い札を捨てて引く
    exchange: () => pic(`${card('9C', '捨てる', 'pic-ng')}${card('7D', '捨てる', 'pic-ng')}${arrow}${card('QH', '引く', 'pic-win')}${card('TH', '引く', 'pic-win')}${caption([`エルダーは<b>1〜${ELDER_MAX}枚</b>、ヤンガーは<b>残りの山札まで</b>（0枚でもよい）`, '長いスート・連続・同じ数を残して、ほかを替える'])}`),

    // ポイント：いちばん長いスート
    point: () => {
        const hand = ['AH', 'KH', 'JH', '9H', '8H', 'QS', '7S', 'TD', '9D', 'KC', 'JC', '8C'];
        const { point } = analyzeHand(hand);
        return pic(`${row(point.cards.reverse())}${arrow}${score(point.count, 'ハート5枚', true)}${caption([`手札でいちばん<b>枚数の多いスート</b>の枚数が点（ここでは<b>${point.count}点</b>）`, '同数なら、札の数の合計（A は11、K・Q・J・10 は10）が大きいほうが勝つ'])}`);
    },

    // シークエンス：同じスートの連続
    sequence: () => pic(`${row(['TS', 'JS', 'QS'])}${arrow}${score(SEQUENCE_POINTS[3], '3枚', true)}<span class="pic-gap"></span>${row(['9H', 'TH', 'JH', 'QH', 'KH'])}${arrow}${score(SEQUENCE_POINTS[5], '5枚', true)}${caption([`同じスートの<b>3枚以上の連続</b>。3枚 <b>${SEQUENCE_POINTS[3]}</b>・4枚 <b>${SEQUENCE_POINTS[4]}</b>・5枚 <b>${SEQUENCE_POINTS[5]}</b>・6枚 <b>${SEQUENCE_POINTS[6]}</b>`, '並びは 7-8-9-10-J-Q-K-A'])}`),

    // セット：同じ数の3枚以上
    set: () => pic(`${row(['KC', 'KD', 'KH'])}${arrow}${score(SET_POINTS[3], '3枚', true)}<span class="pic-gap"></span>${row(['AC', 'AD', 'AS', 'AH'])}${arrow}${score(SET_POINTS[4], '4枚', true)}${caption(['<b>A・K・Q・J・10</b> のどれかの同じ数', `3枚 <b>${SET_POINTS[3]}</b>・4枚 <b>${SET_POINTS[4]}</b>`])}`),

    // 宣言の比べ方：勝った人だけが得点する
    compare: () => {
        const mine = ['AH', 'KH', 'QH', 'JH', '9H', 'KS', 'KD', 'KC', '8S', '7D', '9C', '7C'];
        const theirs = ['AS', 'QS', 'JS', 'TS', '9S', '8S', 'AD', 'QD', 'AC', 'TC', '8H', '7H'];
        const { results } = compareDeclarations([mine, theirs]);
        const label = { point: 'ポイント', sequence: 'シークエンス', set: 'セット' };
        const rows = results.map(r => `<div class="pic-card"><span class="pic-score ${r.winner === 0 ? 'best' : ''}">${r.winner === null ? '—' : r.winner === 0 ? `+${r.points}` : '0'}</span>${note(`${label[r.cat]}${r.winner === 1 ? '：負け' : ''}`)}</div>`).join('');
        return pic(`${rows}${caption(['種類ごとに、<b>勝った人だけ</b>が得点（左が「あなた」の例）', '勝った種類の札は、相手にも見える'])}`);
    },

    // トリック：同じスートの高いほうが取る
    trick: () => {
        const a = [{ seat: 0, card: '9S' }, { seat: 1, card: 'KS' }];
        const b = [{ seat: 0, card: 'AS' }, { seat: 1, card: 'KH' }];
        const mark = (t, trick, i) => card(t.card, trickWinner(trick) === t.seat ? '取る' : `${i + 1}枚目`, trickWinner(trick) === t.seat ? 'pic-win' : '');
        return pic(`${a.map((t, i) => mark(t, a, i)).join('')}<span class="pic-gap"></span>${b.map((t, i) => mark(t, b, i)).join('')}${caption(['同じスートの高いほうが取る', '2枚目が別のスート（スートを持っていないとき）なら、先に出した人が取る', '持っているなら、先に出されたスートを出す'])}`);
    },

    // トリックの点：先に出す・高い札で取る・最後
    lead: () => pic(`${card('KD', '先に出す', 'pic-win')}${arrow}${score('+1', '10以上', true)}<span class="pic-gap"></span>${card('9D', '1枚目')}${card('QD', '10以上で取る', 'pic-win')}${arrow}${score('+1', '取った人', true)}${caption(['<b>10以上の札</b>（10・J・Q・K・A）を先に出すと<b>+1</b>', '後から出して、10以上の札でトリックを取ると<b>+1</b>', '<b>最後のトリック</b>を取ると<b>+1</b>'])}`),

    // 多数
    majority: () => pic(`${score('7回以上', '', true)}${arrow}${score(`+${MAJORITY_POINTS}`, 'トリックの多数', true)}<span class="pic-gap"></span>${score(`${HAND_SIZE}回`, '全部')}${arrow}${score(`+${CAPOT_POINTS}`, '', true)}${caption([`トリックを<b>7回以上</b>取ると <b>+${MAJORITY_POINTS}</b>`, `12回<b>全部</b>取ると <b>+${CAPOT_POINTS}</b>`, '6回ずつなら、だれにも入らない'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
