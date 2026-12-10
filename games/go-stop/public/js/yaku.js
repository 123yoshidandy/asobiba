/**
 * 役の判定と点（DOM に依存しない）
 * - 光の役は、一番高いもの1つだけ（五光 > 四光 > 三光 / 雨三光）
 * - タネ・短冊は5枚、カスは10枚（双ピは2枚分）から1点、1枚増えるごとに +1点
 * - 菊に盃は、タネとしても、カス2枚分としても数えられる。点が高くなるほうで数える（同じならタネ）
 * - 上がるときの点：役の合計 + ゴーの加点、ゴー3回目からは倍々、光バク・ピバク・ゴーバクで2倍ずつ
 */

import { CARDS, DECK, idByTag } from './cards.js';

export const HIKARI = CARDS.filter(card => card.kind === 'hikari').map(card => card.id);
export const RAIN = idByTag('rain')[0];
export const SAKE = idByTag('sake')[0];
export const GODO = [...idByTag('warbler'), ...idByTag('cuckoo'), ...idByTag('geese')];
export const HONGDAN = idByTag('red');
export const CHEONGDAN = idByTag('blue');
export const CHODAN = CARDS.filter(card => card.kind === 'tan' && [4, 5, 7].includes(card.month)).map(card => card.id);

export const THRESHOLDS = [3, 5, 7];
export const DEFAULT_THRESHOLD = 5;
export const PI_BAK_MAX = 5; // 相手のカスがこの枚数以下（1枚以上）なら、ピバク

// 数で決まる役の、役になる枚数
export const COUNT_NEED = { tane: 5, tan: 5, kasu: 10 };

// 決まった札の役：[id, 名前, 点, 札]
const SET_YAKU = [
    ['godo', 'ゴド', 5, GODO],
    ['hongdan', 'ホンダン', 3, HONGDAN],
    ['cheongdan', 'チョンダン', 3, CHEONGDAN],
    ['chodan', 'チョダン', 3, CHODAN]
];

// 遊び方と役の一覧に出す表（点と、例の札）
export const YAKU_TABLE = [
    { id: 'goko', name: '五光', points: 15, cards: HIKARI, note: '光5枚' },
    { id: 'shiko', name: '四光', points: 4, cards: HIKARI.filter(id => id !== RAIN), note: '光4枚（柳が入ってもよい）' },
    { id: 'sanko', name: '三光', points: 3, cards: HIKARI.filter(id => id !== RAIN).slice(0, 3), note: '柳をのぞく光3枚' },
    { id: 'amesanko', name: '雨三光', points: 2, cards: [RAIN, ...HIKARI.filter(id => id !== RAIN).slice(0, 2)], note: '柳を含む光3枚' },
    ...SET_YAKU.map(([id, name, points, cards]) => ({ id, name, points, cards })),
    ...[['tane', 'タネ', 'tane'], ['tan', '短冊', 'tan'], ['kasu', 'カス', 'kasu']].map(([id, name, kind]) => ({
        id, name, points: 1, cards: CARDS.filter(card => card.kind === kind).slice(0, 5).map(card => card.id),
        note: `${COUNT_NEED[id]}${id === 'kasu' ? '枚分' : '枚'}。1枚増えるごとに +1点`, count: COUNT_NEED[id]
    }))
];

const sum = (list) => list.reduce((total, n) => total + n, 0);

// sakeAsPi：菊に盃を、カス2枚分として数えるか
function yakuFor(captured, sakeAsPi) {
    const has = new Set(captured);
    const list = [];
    const lights = HIKARI.filter(id => has.has(id));
    if (lights.length === 5) list.push({ id: 'goko', name: '五光', points: 15, cards: lights });
    else if (lights.length === 4) list.push({ id: 'shiko', name: '四光', points: 4, cards: lights });
    else if (lights.length === 3) {
        list.push(has.has(RAIN) ? { id: 'amesanko', name: '雨三光', points: 2, cards: lights } : { id: 'sanko', name: '三光', points: 3, cards: lights });
    }
    for (const [id, name, points, cards] of SET_YAKU) {
        if (cards.every(card => has.has(card))) list.push({ id, name, points, cards: [...cards] });
    }
    const tane = captured.filter(card => CARDS[card].kind === 'tane' && !(sakeAsPi && card === SAKE));
    const tan = captured.filter(card => CARDS[card].kind === 'tan');
    const pis = captured.filter(card => CARDS[card].kind === 'kasu' || (sakeAsPi && card === SAKE));
    const piCount = sum(pis.map(card => (card === SAKE ? 2 : CARDS[card].pi)));
    if (tane.length >= COUNT_NEED.tane) list.push({ id: 'tane', name: 'タネ', points: tane.length - COUNT_NEED.tane + 1, cards: tane.sort((a, b) => a - b) });
    if (tan.length >= COUNT_NEED.tan) list.push({ id: 'tan', name: '短冊', points: tan.length - COUNT_NEED.tan + 1, cards: tan.sort((a, b) => a - b) });
    if (piCount >= COUNT_NEED.kasu) list.push({ id: 'kasu', name: 'カス', points: piCount - COUNT_NEED.kasu + 1, cards: pis.sort((a, b) => a - b) });
    return { yaku: list, base: sum(list.map(y => y.points)), lights: lights.length, pi: piCount, sakeAsPi };
}

// 取った札の分析：{ yaku, base（役の点の合計）, lights（光の枚数）, pi（カスの枚数分）, sakeAsPi }
export function analyze(captured) {
    const a = yakuFor(captured, false);
    if (!captured.includes(SAKE)) return a;
    const b = yakuFor(captured, true);
    return b.base > a.base ? b : a;
}

export const calcYaku = (captured) => analyze(captured).yaku;
export const basePoints = (captured) => analyze(captured).base;

// カスの枚数分（取った札の中の）
export const piOf = (captured) => sum(captured.filter(id => CARDS[id].kind === 'kasu').map(id => CARDS[id].pi));

// 上がったときの点。winner が上がり、loser は相手。go は、それぞれのゴーの回数
export function settle(winnerCaptured, loserCaptured, winnerGo = 0, loserGo = 0) {
    const w = analyze(winnerCaptured);
    const l = analyze(loserCaptured);
    const goBonus = Math.min(winnerGo, 2);
    const goMult = winnerGo >= 3 ? 2 ** (winnerGo - 2) : 1;
    const baks = [];
    if (w.lights >= 3 && l.lights === 0) baks.push('hikari');
    if (w.pi >= COUNT_NEED.kasu && l.pi >= 1 && l.pi <= PI_BAK_MAX) baks.push('pi');
    if (loserGo > 0) baks.push('go');
    const mult = goMult * 2 ** baks.length;
    return { yaku: w.yaku, base: w.base, goBonus, goMult, baks, mult, points: (w.base + goBonus) * mult };
}

export const BAK_NAMES = { hikari: '光バク', pi: 'ピバク', go: 'ゴーバク' };

// あと1枚でできる（か、点が増える）役。まだだれも取っていない札だけを数える
// 返す形：[{ id, name, cards: [その1枚の候補] }]
export function reachYaku(mine, theirs) {
    const taken = new Set([...mine, ...theirs]);
    const now = new Map(calcYaku(mine).map(yaku => [yaku.id, yaku.points]));
    const reach = new Map();
    for (const card of DECK) {
        if (taken.has(card)) continue;
        for (const yaku of calcYaku([...mine, card])) {
            if (yaku.points <= (now.get(yaku.id) ?? 0)) continue;
            // 数の役は、もうできているなら「あと1枚」に出さない（どの札でも増えるため）
            if (now.has(yaku.id) && COUNT_NEED[yaku.id]) continue;
            if (!reach.has(yaku.id)) reach.set(yaku.id, { id: yaku.id, name: yaku.name, cards: [] });
            reach.get(yaku.id).cards.push(card);
        }
    }
    return [...reach.values()];
}
