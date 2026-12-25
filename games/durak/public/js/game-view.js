/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札の中身は本人だけ（ほかの人は枚数だけ）
 * - 場の札・捨て札・めくった切り札は、全員に見せる。山札の並びとシードは入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { cardText } from './game.js';

// 出来事は1件ごとに盤面の写しを持ち重いので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは2件まで）
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: mine ? seat : null,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, mine ? seat : null)) : []
    };
}

// 手札は本人の分だけを見せる
function hideEvent(event, seat) {
    const { hands, ...rest } = event;
    return { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
}

// 席の順位の表示。上がっていなければ空。引き分けで終わったときは、順位を付けない
export function placeText(state, seat) {
    if (!state.out.includes(seat)) return '';
    if (state.phase === 'end' && state.loser === null) return '上がり';
    // 順位の項目がないビューは、上がった順で数える
    return `${state.places?.[seat] ?? state.out.indexOf(seat) + 1}位`;
}

// 1回の攻めが終わったあと、次の札が出るまで場に残す文。cards は場にあった札（全員が見た札）
export function roundText(who, took, cards) {
    const list = cards.map(cardText).join(' ');
    return took ? `${who}が${cards.length}枚を引き取った（${list}）` : `${who}が守りきった（捨て札：${list}）`;
}

// 守る番に手札を押したときにすること。受ける先が1つの札は、1回目で選び、もう一度押して受ける（受け流しもできる札は、選ぶだけ）
export function defendTap({ selected, targets, transfer }) {
    if (selected) return targets === 1 && !transfer ? 'defend' : 'cancel';
    return targets === 0 && !transfer ? 'reject' : 'select';
}
