/**
 * 役の判定と点（DOM に依存しない）
 * - 光の役は、一番高いもの1つだけ（五光 > 四光 > 雨四光 > 三光）
 * - タネ・タン・カスは、決まった枚数から1点、1枚増えるごとに +1点
 * - 菊に盃は、タネとしてだけ数える（カスとしては数えない）
 * - 役は、光の4種・猪鹿蝶・赤短・青短・花見で一杯・月見で一杯・三光・タネ・タン・カスの12種類と、配札の手四
 */

import { CARDS, DECK, idByTag, kindOf } from './cards.js';

export const HIKARI = CARDS.filter(card => card.kind === 'hikari').map(card => card.id);
export const RAIN = idByTag('rain')[0];
export const SAKE = idByTag('sake')[0];
export const INOSHIKACHO = [...idByTag('boar'), ...idByTag('deer'), ...idByTag('butterfly')];
export const AKATAN = idByTag('red');
export const AOTAN = idByTag('blue');
export const HANAMI = [...idByTag('curtain'), SAKE];
export const TSUKIMI = [...idByTag('moon'), SAKE];

export const DOUBLE_FROM = 7;   // この点以上で上がると2倍
export const SPECIAL_POINTS = 6; // 手四の点

// 数で決まる役：[id, 名前, 種類, 役になる枚数]
const COUNT_YAKU = [['tane', 'タネ', 'tane', 5], ['tan', 'タン', 'tan', 5], ['kasu', 'カス', 'kasu', 10]];
export const COUNT_NEED = Object.fromEntries(COUNT_YAKU.map(([id, , , need]) => [id, need]));

// 決まった札の役：[id, 名前, 点, 札]
const SET_YAKU = [
    ['inoshikacho', '猪鹿蝶', 5, INOSHIKACHO],
    ['akatan', '赤短', 5, AKATAN],
    ['aotan', '青短', 5, AOTAN]
];
const SAKE_YAKU = [
    ['hanami', '花見で一杯', 5, HANAMI],
    ['tsukimi', '月見で一杯', 5, TSUKIMI]
];

// 遊び方と役の一覧に出す表（点と、例の札）
export const YAKU_TABLE = [
    { id: 'goko', name: '五光', points: 10, cards: HIKARI, note: '光5枚' },
    { id: 'shiko', name: '四光', points: 8, cards: HIKARI.filter(id => id !== RAIN), note: '柳をのぞく光4枚' },
    { id: 'ameshiko', name: '雨四光', points: 7, cards: [RAIN, ...HIKARI.filter(id => id !== RAIN).slice(0, 3)], note: '柳と、ほかの光3枚' },
    { id: 'sanko', name: '三光', points: 5, cards: HIKARI.filter(id => id !== RAIN).slice(0, 3), note: '柳をのぞく光3枚' },
    ...SET_YAKU.map(([id, name, points, cards]) => ({ id, name, points, cards })),
    ...SAKE_YAKU.map(([id, name, points, cards]) => ({ id, name, points, cards })),
    ...COUNT_YAKU.map(([id, name, kind, need]) => ({
        id, name, points: 1, cards: CARDS.filter(card => card.kind === kind).slice(0, need).map(card => card.id),
        note: `${need}枚。1枚増えるごとに +1点`, count: need
    }))
];

// 取った札からできている役の一覧：[{ id, name, points, cards }]
export function calcYaku(captured) {
    const has = new Set(captured);
    const list = [];
    const lights = HIKARI.filter(id => has.has(id));
    const dry = lights.filter(id => id !== RAIN);
    if (lights.length === 5) list.push({ id: 'goko', name: '五光', points: 10, cards: lights });
    else if (dry.length === 4) list.push({ id: 'shiko', name: '四光', points: 8, cards: dry });
    else if (lights.length === 4) list.push({ id: 'ameshiko', name: '雨四光', points: 7, cards: lights });
    else if (dry.length === 3) list.push({ id: 'sanko', name: '三光', points: 5, cards: dry });
    for (const [id, name, points, cards] of [...SET_YAKU, ...SAKE_YAKU]) {
        if (cards.every(card => has.has(card))) list.push({ id, name, points, cards: [...cards] });
    }
    for (const [id, name, kind, need] of COUNT_YAKU) {
        const cards = captured.filter(card => kindOf(card) === kind);
        if (cards.length >= need) list.push({ id, name, points: cards.length - need + 1, cards: cards.sort((a, b) => a - b) });
    }
    return list;
}

export const basePoints = (captured) => calcYaku(captured).reduce((sum, yaku) => sum + yaku.points, 0);

// 上がったときの点：7点以上で2倍、ほかの人が「続ける」を選んでいたらさらに2倍
export function finalPoints(base, opponentContinued) {
    const seven = base >= DOUBLE_FROM;
    const koiBack = Boolean(opponentContinued);
    return { base, seven, koiBack, mult: (seven ? 2 : 1) * (koiBack ? 2 : 1), points: base * (seven ? 2 : 1) * (koiBack ? 2 : 1) };
}

// あと1枚でできる（か、点が増える）役。theirs は、ほかの人が取った札（まとめて渡す）。まだだれも取っていない札だけを数える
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
