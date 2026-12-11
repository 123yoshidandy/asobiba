/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：end / values / trick / draw / declare / marriage / bezique / four / brisque / strict
 */

import { cardHtml, backHtml } from './art.js';
import { TARGETS, trickWinner, meldDefs, DIX_POINTS, BRISQUE_POINTS, LAST_TRICK_POINTS } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '', trump = null) => `<div class="pic-card">${cardHtml(c, { cls, trump })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const score = (value, text = '', best = false) => `<div class="pic-card"><span class="pic-score ${best ? 'best' : ''}">${value}</span>${note(text)}</div>`;
const points = (id, trump = 'H') => meldDefs(trump).find(d => d.id === id).points;

const SCENES = {
    // 終わり：目標の点に先に着いた人の勝ち
    end: () => pic(`${score('メルド', 'トリックを取って宣言')}<span class="pic-arrow" aria-hidden="true">＋</span>${score('ブリスク', 'A・10')}${arrow}${score(`${TARGETS[1]}点`, '先に着く', true)}${caption([`点が目標（<b>${TARGETS.join('・')}点</b>から選ぶ）に先に着いた人の勝ち`])}`),

    // 札の強さ
    values: () => pic(`${['AS', 'TS', 'KS', 'QS', 'JS', '9S', '8S', '7S'].map((c, i) => card(c, i === 0 ? '強い' : i === 7 ? '弱い' : '')).join('')}${caption(['強い順に <b>A・10・K・Q・J・9・8・7</b>', '同じ札が2枚ずつ（2組）ある', 'A と 10 は<b>ブリスク</b>（左下の10）'])}`),

    // トリック：同じスートなら高いほう、切り札が出ていれば切り札
    trick: () => {
        const a = [{ seat: 0, card: '9S' }, { seat: 1, card: 'KS' }];
        const b = [{ seat: 0, card: 'AS' }, { seat: 1, card: '7H' }];
        return pic(`${a.map((t, i) => card(t.card, trickWinner(a, 'H') === t.seat ? '取る' : `${i + 1}枚目`, trickWinner(a, 'H') === t.seat ? 'pic-win' : '', 'H')).join('')}<span class="pic-gap"></span>${b.map((t, i) => card(t.card, trickWinner(b, 'H') === t.seat ? '取る' : `${i + 1}枚目`, trickWinner(b, 'H') === t.seat ? 'pic-win' : '', 'H')).join('')}${caption(['同じスートなら、強いほうが取る', 'ハートが切り札なら、切り札の 7 でも、ほかのスートの A に勝つ', '山札があるうちは、スートについていかなくてよい'])}`);
    },

    // 引く：取った人が先に引く
    draw: () => pic(`<div class="pic-card"><span class="pic-row">${backHtml()}${cardHtml('KH', { trump: 'H' })}</span>${note('山札と、表向きの切り札')}</div>${arrow}${score('メルド', '取った人だけ', true)}${arrow}${score('先に引く', '取った人', true)}${score('次を引く', '負けた人')}${caption(['トリックのあと、取った人は<b>メルド</b>を宣言できる', '続けて<b>取った人が先に</b>1枚、負けた人が次の1枚を引く'])}`),

    // 宣言：場に出した札は残り、使い回せる
    declare: () => pic(`${card('KH', '場に残る', '', 'H')}${card('QH', '', '', 'H')}${arrow}${score(`+${points('marriage:H')}`, 'ロイヤルマリッジ', true)}<span class="pic-gap"></span>${card('AH', '手札から', 'pic-win', 'H')}${card('TH', '', 'pic-win', 'H')}${card('JH', '', 'pic-win', 'H')}${arrow}${score(`+${points('sequence')}`, 'シークエンス', true)}${caption(['1回のトリックで宣言できるのは<b>1つだけ</b>', '手札から<b>1枚以上</b>新しく使う', '場の K と Q を、あとのシークエンスに使い回せる'])}`),

    // マリッジ
    marriage: () => pic(`${card('KS', '', 'pic-win')}${card('QS')}${arrow}${score(`${points('marriage:S')}点`, 'ふつうのスート', true)}${score(`${points('marriage:H')}点`, '切り札（ハート）', true)}${caption(['同じスートの <b>K と Q</b>：20点', '切り札のスートなら<b>40点</b>', '切り札の A・10・K・Q・J なら<b>シークエンス 250点</b>'])}`),

    // ベジーク
    bezique: () => pic(`${card('QS', '', 'pic-win')}${card('JD', '', 'pic-win')}${arrow}${score(`${points('bezique')}点`, 'ベジーク', true)}<span class="pic-gap"></span>${card('QS')}${card('QS')}${card('JD')}${card('JD')}${arrow}${score(`${points('double')}点`, 'ダブルベジーク', true)}${caption(['<b>スペードの Q とダイヤの J</b>：40点', 'その2組（2組のカードの全部）で<b>500点</b>'])}`),

    // 同じ数の4枚
    four: () => pic(`${['AC', 'AD', 'AS', 'AH'].map(c => card(c)).join('')}${arrow}${score(`${points('four:A')}`, '', true)}<span class="pic-gap"></span>${caption(['同じ数を<b>4つのスート</b>でそろえる', `A <b>${points('four:A')}</b>点・K <b>${points('four:K')}</b>点・Q <b>${points('four:Q')}</b>点・J <b>${points('four:J')}</b>点`])}`),

    // 切り札の7・ブリスク
    brisque: () => pic(`${card('7H', '出すと', 'pic-win', 'H')}${arrow}${score(`+${DIX_POINTS}`, 'すぐに', true)}<span class="pic-gap"></span>${card('AS', 'ブリスク')}${card('TD', 'ブリスク')}${arrow}${score(`+${BRISQUE_POINTS}`, '1枚につき', true)}${caption([`切り札の7を出すと、すぐに<b>${DIX_POINTS}点</b>`, `取った A・10 は、配りの終わりに1枚<b>${BRISQUE_POINTS}点</b>`, `最後のトリックを取ると<b>${LAST_TRICK_POINTS}点</b>`])}`),

    // 山札がなくなったあと：決まりが厳しくなる
    strict: () => pic(`<div class="pic-card"><span class="pic-row">${backHtml('pic-ng')}</span>${note('山札がなくなる')}</div>${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('QS', { trump: 'H' })}${cardHtml('AS', { trump: 'H' })}${cardHtml('9S', { cls: 'pic-ng', trump: 'H' })}</span>${ngMark('9は出せない')}</div>${caption(['もう引かない。メルドもできない', '同じスートで<b>勝てる札</b>があれば、それを出す。なければ同じスート、それもなければ切り札'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
