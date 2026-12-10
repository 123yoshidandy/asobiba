import { describe, it, expect } from 'vitest';
import { calcYaku, analyze, basePoints, settle, reachYaku, YAKU_TABLE, GODO, SAKE, RAIN } from '../public/js/yaku.js';
import { CARDS, DECK, idByTag } from '../public/js/cards.js';
import { c, tagCard } from './helpers.js';

const ids = (cards) => calcYaku(cards).map(y => y.id).sort();
const lights = CARDS.filter(card => card.kind === 'hikari').map(card => card.id);
const kinds = (kind, n) => CARDS.filter(card => card.kind === kind).slice(0, n).map(card => card.id);

describe('札', () => {
    it('48枚で、月ごとに4枚。光5・タネ9・短冊10・カス24（双ピ2枚で、カスは26枚分）', () => {
        expect(DECK.length).toBe(48);
        for (let month = 1; month <= 12; month++) expect(CARDS.filter(card => card.month === month).length).toBe(4);
        const count = (kind) => CARDS.filter(card => card.kind === kind).length;
        expect([count('hikari'), count('tane'), count('tan'), count('kasu')]).toEqual([5, 9, 10, 24]);
        expect(CARDS.filter(card => card.pi === 2).map(card => card.id)).toEqual([c(11, 3), c(12, 3)]);
        expect(CARDS.reduce((sum, card) => sum + card.pi, 0)).toBe(26);
    });
    it('ゴドは鶯・不如帰・雁、ホンダンは1・2・3月、チョンダンは6・9・10月', () => {
        expect(GODO.map(id => CARDS[id].month)).toEqual([2, 4, 8]);
        expect(idByTag('red').map(id => CARDS[id].month)).toEqual([1, 2, 3]);
        expect(idByTag('blue').map(id => CARDS[id].month)).toEqual([6, 9, 10]);
    });
});

describe('役', () => {
    it('光：五光15・四光4・三光3・雨三光2。一番高いもの1つだけ', () => {
        const dry = lights.filter(id => id !== RAIN);
        expect(calcYaku(lights)).toEqual([expect.objectContaining({ id: 'goko', points: 15 })]);
        expect(calcYaku(dry)).toEqual([expect.objectContaining({ id: 'shiko', points: 4 })]);
        expect(calcYaku([RAIN, ...dry.slice(0, 3)])).toEqual([expect.objectContaining({ id: 'shiko', points: 4 })]);
        expect(calcYaku(dry.slice(0, 3))).toEqual([expect.objectContaining({ id: 'sanko', points: 3 })]);
        expect(calcYaku([RAIN, ...dry.slice(0, 2)])).toEqual([expect.objectContaining({ id: 'amesanko', points: 2 })]);
        expect(calcYaku(dry.slice(0, 2))).toEqual([]);
    });
    it('ゴド5点・ホンダン3点・チョンダン3点・チョダン3点', () => {
        expect(ids(GODO)).toEqual(['godo']);
        expect(basePoints(GODO)).toBe(5);
        expect(ids(idByTag('red'))).toEqual(['hongdan']);
        expect(ids(idByTag('blue'))).toEqual(['cheongdan']);
        const chodan = [c(4, 1), c(5, 1), c(7, 1)];
        expect(ids(chodan)).toEqual(['chodan']);
        expect(basePoints(chodan)).toBe(3);
        expect(ids([c(11, 2), c(4, 1), c(5, 1)])).toEqual([]); // 柳の短冊はチョダンではない
    });
    it('タネ5枚・短冊5枚から1点、1枚増えるごとに +1点', () => {
        expect(calcYaku(kinds('tane', 4).filter(id => id !== SAKE))).toEqual([]);
        expect(basePoints(kinds('tane', 5))).toBeGreaterThanOrEqual(1);
        const tane = CARDS.filter(card => card.kind === 'tane' && card.id !== SAKE).map(card => card.id);
        expect(calcYaku(tane.slice(0, 5)).find(y => y.id === 'tane').points).toBe(1);
        expect(calcYaku(tane.slice(0, 7)).find(y => y.id === 'tane').points).toBe(3);
        expect(calcYaku(kinds('tan', 5)).find(y => y.id === 'tan').points).toBe(1);
    });
    it('カスは10枚分から1点。双ピは2枚分', () => {
        const plain = CARDS.filter(card => card.pi === 1).map(card => card.id);
        expect(calcYaku(plain.slice(0, 9))).toEqual([]);
        expect(calcYaku(plain.slice(0, 10)).find(y => y.id === 'kasu').points).toBe(1);
        expect(calcYaku([...plain.slice(0, 8), c(11, 3)]).find(y => y.id === 'kasu').points).toBe(1); // 8 + 2 = 10枚分
        expect(calcYaku([...plain.slice(0, 8), c(11, 3), c(12, 3)]).find(y => y.id === 'kasu').points).toBe(3);
    });
    it('菊に盃は、タネとしてもカス2枚分としても数える（点が高いほう）', () => {
        const plain = CARDS.filter(card => card.pi === 1).map(card => card.id);
        // カス8枚分 + 盃（2枚分）で10枚分になる
        const asPi = analyze([...plain.slice(0, 8), SAKE]);
        expect(asPi.sakeAsPi).toBe(true);
        expect(asPi.base).toBe(1);
        // タネ4枚 + 盃でタネ5枚。カスとして数えるよりタネのほうが高いか同じなら、タネ
        const tane4 = CARDS.filter(card => card.kind === 'tane' && card.id !== SAKE).map(card => card.id).slice(0, 4);
        const asTane = analyze([...tane4, SAKE]);
        expect(asTane.sakeAsPi).toBe(false);
        expect(asTane.yaku.map(y => y.id)).toContain('tane');
    });
    it('役は足し合わせる（ホンダン3点＋短冊5枚1点）', () => {
        const tan = CARDS.filter(card => card.kind === 'tan').slice(0, 5).map(card => card.id);
        expect(tan).toEqual(expect.arrayContaining(idByTag('red')));
        expect(basePoints(tan)).toBe(4);
    });
});

describe('点', () => {
    const three = [c(1, 0), c(3, 0), c(8, 0)]; // 三光（3点）
    const opp = [RAIN];
    it('ゴーの加点：1回 +1、2回 +2。3回目から倍々', () => {
        expect(settle(three, opp, 0, 0)).toMatchObject({ points: 3, goBonus: 0, mult: 1, baks: [] });
        expect(settle(three, opp, 1, 0).points).toBe(4);
        expect(settle(three, opp, 2, 0).points).toBe(5);
        expect(settle(three, opp, 3, 0)).toMatchObject({ points: 10, goMult: 2 });
        expect(settle(three, opp, 4, 0).points).toBe(20);
    });
    it('光バク：上がった人が光の役で、相手に光が0枚なら2倍', () => {
        expect(settle(three, [], 0, 0)).toMatchObject({ points: 6, baks: ['hikari'] });
        expect(settle(three, opp, 0, 0).baks).toEqual([]);
    });
    it('ゴーバク：ゴーをした側が先に上がられたら2倍', () => {
        expect(settle(three, opp, 0, 1)).toMatchObject({ points: 6, baks: ['go'] });
    });
    it('ピバク：上がった人にカスの役があり、相手のカスが1〜5枚なら2倍', () => {
        const plain = CARDS.filter(card => card.pi === 1).map(card => card.id);
        const mine = plain.slice(0, 10);
        expect(settle(mine, [plain[10], RAIN], 0, 0)).toMatchObject({ baks: ['pi'], points: 2 });
        expect(settle(mine, [RAIN], 0, 0).baks).toEqual([]); // 相手のカスが0枚ならピバクにならない
        expect(settle(mine, [...plain.slice(10, 17), RAIN], 0, 0).baks).toEqual([]); // 6枚以上
    });
    it('バクは重なる（2倍ずつ）', () => {
        expect(settle(three, [], 1, 1)).toMatchObject({ baks: ['hikari', 'go'], mult: 4, points: 16 });
    });
});

describe('あと1枚', () => {
    it('ホンダンが2枚そろっていれば、あと1枚の札が出る。相手が取った札は出ない', () => {
        const [a, b, third] = idByTag('red');
        expect(reachYaku([a, b], []).find(y => y.id === 'hongdan').cards).toEqual([third]);
        expect(reachYaku([a, b], [third]).find(y => y.id === 'hongdan')).toBeUndefined();
    });
    it('役の一覧の表が、計算と合う', () => {
        YAKU_TABLE.filter(row => !row.count).forEach(row => {
            expect(basePoints(row.cards), row.id).toBe(row.points);
        });
        expect(tagCard('sake')).toBe(SAKE);
    });
});
