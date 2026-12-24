/**
 * 記録（ログ）の文：ビューのイベントから、日本語の 1 行を作る。DOM に依存しない
 * 自分だけが知っている中身（secret）は「（あなただけ）」を付けて書く
 */

import { cardName, BARON, DOWAGER, PRINCE, PRINCESS } from './cards.js';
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
        else if (e.reason === 'dowager' && play?.card === DOWAGER) outs[e.seat] = `${name(play.seat === e.seat ? play.target : play.seat)}と王太后で比べて負けた${left}`;
        else if (e.reason === 'assassin') outs[e.seat] = `兵士で刺客を指した${left}`;
        else if (e.reason === 'princess') {
            const by = play?.card !== PRINCE ? (play?.card === PRINCESS ? '姫を出した' : '引き直しで姫を捨てた') : play.seat === e.seat ? '自分の魔術師で姫を捨てた' : `${name(play.seat)}の魔術師で姫を捨てた`;
            outs[e.seat] = `${by}${play?.card === PRINCESS ? left : ''}`;
        }
    }
    if (end.midRound) return { how: 'ラウンドの途中で、好意の印がそろった', sums: null, outs };
    if (end.byElimination) return { how: 'ほかの全員が脱落した', sums: null, outs };
    // 追加の役では、伯爵などを入れた数で比べる
    const values = Object.values(end.scores ?? end.reveal);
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
            const to = event.target2 === undefined ? name(event.target ?? event.seat) : `${name(event.target)}・${name(event.target2)}`;
            const target = event.target === null ? '' : event.target === event.seat && event.target2 === undefined ? '（自分）' : `（→ ${to}）`;
            // 今の10種類だけなら札の名前、追加の役があれば数で言う
            const said = view.premium ? `「${event.guess}」` : c(event.guess);
            const guess = event.guess !== null && event.guess !== undefined ? `、${said}と言った` : '';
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
        case 'dowager': {
            const cards = s ? `：${name(event.seat)} ${cardName(s.cards[event.seat])}、${name(event.target)} ${cardName(s.cards[event.target])}${ONLY_YOU}` : '';
            return `${name(event.seat)}と${name(event.target)}が手札を比べた${event.loser === null ? '（同じ数）' : ''}${cards}`;
        }
        case 'baroness':
            return s ? `${event.targets.map(t => `${name(t)}の手札は${c(s.cards[t])}`).join('、')}${ONLY_YOU}` : `${name(event.seat)}が${event.targets.map(name).join('と')}の手札を見た`;
        case 'cardinal':
            return `${event.targets.map(name).join('と')}が手札を交換した${s ? `。${name(event.look)}の手札は${c(s.card)}${ONLY_YOU}` : ''}`;
        case 'assassin':
            return `${name(event.seat)}は刺客を持っていた。${name(event.by)}が脱落`;
        case 'redrawn': {
            const drew = s?.card !== undefined && s.card !== null ? `。引いたのは${c(s.card)}${ONLY_YOU}` : '';
            return `${name(event.seat)}が${c(event.discarded)}を捨てて引き直した${event.fromSetAside ? '（除外したカード）' : ''}${drew}`;
        }
        case 'kept':
            return `${name(event.seat)}は引き直さなかった`;
        case 'bishop':
            return event.hit ? `当たり。${name(event.seat)}に好意の印` : 'はずれ';
        case 'sycophant':
            return `次の指名先は${name(event.target)}`;
        case 'jester':
            return `${name(event.seat)}は${name(event.target)}の勝ちに期待した`;
        case 'constable':
            return `${name(event.seat)}の衛兵長で好意の印`;
        case 'out':
            return `${name(event.seat)}が脱落（${event.cards.map(cardName).join('・') || '手札なし'}）`;
        case 'roundEnd': {
            if (event.midRound) return null;
            const winners = event.winners.map(name).join('と');
            const spy = event.spy !== null ? `。スパイで${name(event.spy)}に好意の印` : '';
            const jester = event.jester !== null && event.jester !== undefined ? `。吟遊詩人で${name(event.jester)}に好意の印` : '';
            return `${winners}がラウンドに勝った${spy}${jester}`;
        }
        case 'end':
            return `${name(event.winner)}の勝ち`;
        default:
            return null;
    }
}
