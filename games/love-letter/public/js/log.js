/**
 * 記録（ログ）の文：ビューのイベントから、日本語の 1 行を作る。DOM に依存しない
 * 自分だけが知っている中身（secret）は「（あなただけ）」を付けて書く
 */

import { cardName, BARON, PRINCE, PRINCESS } from './cards.js';
import { currentUser } from './netplay/user-stats.js';

const ONLY_YOU = '（あなただけ）';

// ラウンドの結果の説明。全員に見えた情報（出した札・捨てた札・公開した手札）だけで作る
// end は roundEnd のイベント。返す値：{ how: 決まり方, sums: 合計を見せる席ごとの値（なければ null）, outs: { 席: 脱落の理由 } }
export function summarizeRound(view, end) {
    const name = seat => (seat === view.seat ? (currentUser() || 'あなた') : view.players[seat].name);
    const outs = {};
    let play = null;
    for (const e of view.events) {
        if (e.round !== end.round) continue;
        if (e.type === 'play') play = e;
        if (e.type !== 'out') continue;
        const left = e.cards.length ? `（持っていた札：${e.cards.map(cardName).join('・')}）` : '';
        if (e.reason === 'guard' && play) outs[e.seat] = `${name(play.seat)}の兵士で当てられた${left}`;
        else if (e.reason === 'baron' && play?.card === BARON) outs[e.seat] = `${name(play.seat === e.seat ? play.target : play.seat)}と騎士で比べて負けた${left}`;
        else if (e.reason === 'princess') {
            const by = play?.card !== PRINCE ? '姫を出した' : play.seat === e.seat ? '自分の魔術師で姫を捨てた' : `${name(play.seat)}の魔術師で姫を捨てた`;
            outs[e.seat] = `${by}${play?.card === PRINCESS ? left : ''}`;
        }
    }
    if (end.byElimination) return { how: 'ほかの全員が脱落した', sums: null, outs };
    const values = Object.values(end.reveal);
    const tied = values.filter(v => v === Math.max(...values)).length > 1;
    return {
        how: tied ? '山札がなくなった。同じ数なので、出した札の合計で比べた' : '山札がなくなり、手札を比べた',
        sums: tied ? end.sums ?? null : null,
        outs
    };
}

export function describeEvent(event, view) {
    const name = seat => (seat === view.seat ? (currentUser() || 'あなた') : view.players[seat].name);
    const c = value => `「${cardName(value)}」`;
    const s = event.secret;
    switch (event.type) {
        case 'round':
            return `ラウンド ${event.round} 開始（${name(event.starter)}から）${event.faceUp.length ? `。表で除外：${event.faceUp.map(cardName).join('・')}` : ''}`;
        case 'draw':
            return s ? `あなたは${c(s.card)}を引いた` : null;
        case 'play': {
            const target = event.target === null ? '' : event.target === event.seat ? '（自分）' : `（→ ${name(event.target)}）`;
            const guess = event.guess !== null && event.guess !== undefined ? `、${c(event.guess)}と言った` : '';
            return `${name(event.seat)}が${c(event.card)}を出した${target}${guess}`;
        }
        case 'noEffect':
            return '選べる人がいないので、効果なし';
        case 'guard':
            return event.hit ? '当たり' : 'はずれ';
        case 'priest':
            return s ? `${name(event.target)}の手札は${c(s.card)}${ONLY_YOU}` : `${name(event.seat)}が${name(event.target)}の手札を見た`;
        case 'baron': {
            const cards = s ? `：${name(event.seat)} ${cardName(s.cards[event.seat])}、${name(event.target)} ${cardName(s.cards[event.target])}${ONLY_YOU}` : '';
            if (event.loser === null) return `${name(event.seat)}と${name(event.target)}が手札を比べて、同じ数${cards}`;
            return `${name(event.seat)}と${name(event.target)}が手札を比べた${cards}`;
        }
        case 'prince': {
            const drew = s ? `。引いたのは${c(s.card)}${ONLY_YOU}` : '';
            return `${name(event.target)}が${c(event.discarded)}を捨てた${event.fromSetAside ? '（除外したカードを引いた）' : ''}${drew}`;
        }
        case 'chancellor':
            return `${name(event.seat)}が山札から${event.count}枚引いた${s ? `：${s.cards.map(cardName).join('・')}${ONLY_YOU}` : ''}`;
        case 'keep':
            return `${name(event.seat)}が${event.count}枚を山札の下に戻した`;
        case 'king':
            if (s) {
                const gave = event.seat === view.seat ? s.gave : s.got;
                const got = event.seat === view.seat ? s.got : s.gave;
                return `${name(event.seat)}と${name(event.target)}が手札を交換：あなたは${c(gave)}を渡し、${c(got)}を受け取った`;
            }
            return `${name(event.seat)}と${name(event.target)}が手札を交換した`;
        case 'out':
            return `${name(event.seat)}が脱落（${event.cards.map(cardName).join('・') || '手札なし'}）`;
        case 'roundEnd': {
            const winners = event.winners.map(name).join('と');
            const spy = event.spy !== null ? `。スパイで${name(event.spy)}に好意の印` : '';
            return `${winners}がラウンドに勝った${spy}`;
        }
        case 'end':
            return `${name(event.winner)}の勝ち`;
        default:
            return null;
    }
}
