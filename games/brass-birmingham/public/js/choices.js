/**
 * 画面の案内に使う小さな関数（DOM に依存しない。公開の情報と自分の手札だけを使う）
 */

import { LOCATIONS, INDUSTRY_ORDER, INDUSTRIES } from './data.js';
import {
    trial, buildBlocker, canBuildWithCard, merchantAccepts, networkOf, nextLevel, townsInPlay, linksInPlay, canLoan, canScout
} from './rules.js';

// 理由の中で、先に出すもの（足りないもの）
const SHORTAGE = [/お金/, /石炭/, /鉄が/, /ビール/];
const rank = (text) => {
    const i = SHORTAGE.findIndex(re => re.test(text));
    return i < 0 ? SHORTAGE.length : i;
};

function summarize(errors, fallback) {
    let list = [...new Set(errors)];
    // つながりの理由は、ほかに理由があれば出さない（離れた場所の分が必ず混ざるため）
    const other = list.filter(e => !e.startsWith('自分のネットワーク'));
    if (other.length) list = other;
    return list.sort((a, b) => rank(a) - rank(b)).slice(0, 2).join('／') || fallback;
}

// アクション type を選べない理由（自分の番に呼ぶ）
export function blockReason(state, seat, type) {
    const player = state.players[seat];
    const card = player.hand[0]?.id;
    if (type === 'loan') return canLoan(state, seat) ? '' : '収入が −10 より下がるので、借りられません';
    if (type === 'scout') {
        if (canScout(state, seat)) return '';
        if (player.hand.some(c => c.kind === 'wildLoc' || c.kind === 'wildInd')) return 'ワイルドカードを持っている間は偵察できません';
        return player.hand.length < 3 ? '偵察には手札が3枚要ります' : 'ワイルドカードが残っていません';
    }
    if (!card) return '手札がありません';
    const errors = [];
    let possible = false;
    const attempt = (command) => {
        const result = trial(state, seat, command);
        if (result.ok) possible = true;
        else errors.push(result.error);
    };
    const answer = (fallback) => (possible ? '' : summarize(errors, fallback));
    if (type === 'build') {
        const net = networkOf(state, seat);
        let noCard = false;
        for (const loc of townsInPlay(state)) {
            LOCATIONS[loc].slots.forEach((allowed, idx) => {
                const slot = `${loc}:${idx}`;
                for (const industry of allowed) {
                    if (buildBlocker(state, seat, slot, industry)) continue;
                    const usable = player.hand.find(c => canBuildWithCard(state, seat, c, loc, industry, net));
                    if (usable) attempt({ type, card: usable.id, slot, industry });
                    else noCard = true;
                }
            });
        }
        return answer(noCard ? '手札のカードで建てられる場所がありません' : '建てられる場所がありません');
    }
    if (type === 'network') {
        const era = state.era;
        linksInPlay(state).filter(l => state.links[l.id] === undefined && l[era === 'canal' ? 'canal' : 'rail'])
            .forEach(l => attempt({ type, card, links: [l.id] }));
        return answer(era === 'canal' ? '引ける運河がありません' : '引ける鉄道がありません');
    }
    if (type === 'sell') {
        const goods = Object.entries(state.board).filter(([, t]) => t.owner === seat && !t.flipped && INDUSTRIES[t.industry].sell);
        if (!goods.length) return '売れるタイル（まだ売っていない綿工場・製造所・陶器）がありません';
        goods.forEach(([slot, tile]) => Object.keys(state.merchants).filter(m => merchantAccepts(state, m, tile.industry))
            .forEach(merchant => attempt({ type, card, sales: [{ slot, merchant }] })));
        return answer('その品を買う商人がいません');
    }
    if (type === 'develop') {
        INDUSTRY_ORDER.filter(ind => nextLevel(player, ind)).forEach(ind => attempt({ type, card, industries: [ind] }));
        return answer('開発できるタイルがありません');
    }
    return '';
}

// 前に自分がアクションをしてからの出来事（自分の番の欄に出す）。新しい方から count 行
export function sinceMyTurn(logs, seat, count = 2) {
    let start = 0;
    for (let i = logs.length - 1; i >= 0; i--) {
        // 収入の支払いなど、自動の行は marks を持たないので区切りにしない
        if (logs[i].seat === seat && logs[i].marks) {
            start = i + 1;
            break;
        }
    }
    return logs.slice(start).filter(l => l.text).slice(-count);
}

// 結果の点のうち、時代の終わりの得点ではない分（商人のおまけ・払えなかった失点）
export const otherVp = (result) => result.vp - result.eras.reduce((sum, e) => sum + e.links + e.tiles, 0);

// 同じ点の人がいて順位が違うときの決め手
export function tieNote(results, mine) {
    const others = results.filter(r => r.seat !== mine.seat && r.vp === mine.vp && r.rank !== mine.rank);
    if (!others.length) return '';
    return others.some(r => r.income !== mine.income) ? '同点は収入の多い順' : '同点・同収入はお金の多い順';
}
