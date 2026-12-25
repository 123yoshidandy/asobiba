/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：end / order / follow / ruff / rank / points / belote / score
 */

import { cardHtml, suitIcon } from './art.js';
import { TARGETS, handResult, CONTRACT } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '') => `<div class="pic-card">${cardHtml(c, { cls })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const suitChip = (suit, text = '') => `<div class="pic-card"><span class="pic-chip">${suitIcon(suit)}</span>${note(text)}</div>`;
const score = (value, text = '', best = false) => `<div class="pic-card"><span class="pic-score ${best ? 'best' : ''}">${value}</span>${note(text)}</div>`;
const row = (cards, text = '') => `<div class="pic-card"><span class="pic-row small">${cards.map(c => cardHtml(c)).join('')}</span>${note(text)}</div>`;

const SCENES = {
    // 終わり：先に目標の点に着いた組の勝ち
    end: () => pic(`${score(TARGETS[1], '味方', true)}${score(388, '相手')}${caption([`先に<b>${TARGETS.join('・')}点</b>のどれかに着いた組の勝ち`, '向かい合う2人が組'])}`),

    // 切り札を決める：表向きの札のスートで取るか、パス
    order: () => pic(`${card('QH', '表向きの札')}${arrow}${suitChip('H', '切り札')}${caption(['<b>取る</b>か<b>パス</b>', '取る人が表向きの札を手札に加え、残りが配られて全員8枚になる', '全員パスなら2周目：ほかのスートから選ぶ'])}`),

    // 出す：最初のスートを持っていれば、それを出す
    follow: () => pic(`${card('9S', '最初のスート')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('TS')}${cardHtml('KS')}${cardHtml('AD', { cls: 'pic-ng' })}</span>${ngMark('ダイヤは出せない')}</div>${caption(['スペードがあるなら、スペードを出す', '持っていなければ、下の図のように切り札を出す'])}`),

    // 持っていないスート：切り札を出す。強い切り札があれば、それを
    ruff: () => pic(`${card('KS', '相手が取っている')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('8H')}${cardHtml('AD', { cls: 'pic-ng' })}</span>${ngMark('切り札を出す')}</div>${caption(['スペードがなければ、<b>切り札</b>（ハート）を出す', '味方が取っているときは、何を出してもよい'])}`)
        + pic(`${card('9H', '場の切り札')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('JH')}${cardHtml('8H', { cls: 'pic-ng' })}</span>${ngMark('弱い切り札')}</div>${caption(['場に切り札があれば、それより<b>強い切り札</b>を出す', '強いものがなければ、どの切り札でもよい'])}`),

    // 札の強さ：切り札は J・9 が強い
    rank: () => pic(`${row(['JH', '9H', 'AH', 'TH', 'KH', 'QH', '8H', '7H'], '切り札の強さ（強い順）')}${row(['AS', 'TS', 'KS', 'QS', 'JS', '9S', '8S', '7S'], 'そのほかのスート（強い順）')}${caption(['切り札は<b>J が最強</b>、次が 9'])}`),

    // 札の点
    points: () => pic(`${[['JH', '20'], ['9H', '14'], ['AH', '11'], ['TH', '10'], ['KH', '4'], ['QH', '3']].map(([c, p]) => card(c, p)).join('')}${caption(['切り札の点（ハートが切り札のとき）', '切り札以外：A=11・10=10・K=4・Q=3・J=2', '最後のトリックに10点。合計<b>162点</b>'])}`),

    // ベロット
    belote: () => pic(`${card('KH', 'ベロット')}${card('QH', 'ルベロット')}${arrow}${score('20点', '', true)}${caption(['切り札の<b>K と Q の両方</b>を持っていると、出すときに言って20点', 'このゲームでは自動で数える'])}`),

    // 得点：82点以上で成功
    score: () => {
        const win = handResult({ takerTeam: 0, trickPts: [95, 67], tricks: [5, 3], beloteTeam: null });
        const lose = handResult({ takerTeam: 0, trickPts: [70, 92], tricks: [3, 5], beloteTeam: null });
        return pic(`${score('95', 'テイカーの組', true)}${arrow}${score(`${win.gained[0]}／${win.gained[1]}`, '成功：取った点')}${caption([`テイカーの組が<b>${CONTRACT}点以上</b>なら成功`, '取った点がそのまま得点になる'])}`)
            + pic(`${score('70', 'テイカーの組')}${arrow}${score(`${lose.gained[0]}／${lose.gained[1]}`, '失敗：相手に162点')}${caption([`${CONTRACT}点に届かなければ失敗（ドゥダン）`, '相手の組に162点、テイカーの組は0点（ベロットの20点は持ち主の組）', '8トリック全部取ると、カペで90点を足す'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
