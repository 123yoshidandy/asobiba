import { describe, it, expect } from 'vitest';
import { calcYaku, basePoints, finalPoints, reachYaku, YAKU_TABLE } from '../public/js/yaku.js';
import { CARDS, DECK, idByTag } from '../public/js/cards.js';
import { c, tagCard } from './helpers.js';

const names = (cards, options) => calcYaku(cards, options).map(y => y.id).sort();
const lights = CARDS.filter(card => card.kind === 'hikari').map(card => card.id);
const rain = tagCard('rain');

describe('札', () => {
    it('48枚で、月ごとに4枚。光5・タネ9・短冊10・カス24', () => {
        expect(DECK.length).toBe(48);
        for (let month = 1; month <= 12; month++) expect(CARDS.filter(card => card.month === month).length).toBe(4);
        const count = (kind) => CARDS.filter(card => card.kind === kind).length;
        expect([count('hikari'), count('tane'), count('tan'), count('kasu')]).toEqual([5, 9, 10, 24]);
    });
    it('赤短は3枚（松・梅・桜）、青短は3枚（牡丹・菊・紅葉）、猪鹿蝶は3枚', () => {
        expect(idByTag('red').map(id => CARDS[id].month)).toEqual([1, 2, 3]);
        expect(idByTag('blue').map(id => CARDS[id].month)).toEqual([6, 9, 10]);
        expect([...idByTag('boar'), ...idByTag('deer'), ...idByTag('butterfly')].map(id => CARDS[id].month)).toEqual([7, 10, 6]);
    });
});

describe('役', () => {
    it('光：五光10・四光8・雨四光7・三光5。一番高いもの1つだけ', () => {
        const dry = lights.filter(id => id !== rain);
        expect(calcYaku(lights)).toEqual([expect.objectContaining({ id: 'goko', points: 10 })]);
        expect(calcYaku(dry)).toEqual([expect.objectContaining({ id: 'shiko', points: 8 })]);
        expect(calcYaku([rain, ...dry.slice(0, 3)])).toEqual([expect.objectContaining({ id: 'ameshiko', points: 7 })]);
        expect(calcYaku(dry.slice(0, 3))).toEqual([expect.objectContaining({ id: 'sanko', points: 5 })]);
        expect(calcYaku([rain, ...dry.slice(0, 2)])).toEqual([]); // 柳を入れた光3枚は役にならない
    });
    it('猪鹿蝶・赤短・青短は5点', () => {
        expect(basePoints([c(7, 0), c(10, 0), c(6, 0)].map(() => 0))).toBe(0);
        expect(names([...idByTag('boar'), ...idByTag('deer'), ...idByTag('butterfly')])).toEqual(['inoshikacho']);
        expect(names(idByTag('red'))).toEqual(['akatan']);
        expect(names(idByTag('blue'))).toEqual(['aotan']);
        expect(basePoints(idByTag('red'))).toBe(5);
    });
    it('花見で一杯・月見で一杯は、設定で外せる。菊に盃はタネとして数える', () => {
        const hanami = [tagCard('curtain'), tagCard('sake')];
        const tsukimi = [tagCard('moon'), tagCard('sake')];
        expect(names(hanami)).toEqual(['hanami']);
        expect(names(tsukimi)).toEqual(['tsukimi']);
        expect(names(hanami, { sake: false })).toEqual([]);
        expect(names([...hanami, tagCard('moon')])).toEqual(['hanami', 'tsukimi']);
        expect(CARDS[tagCard('sake')].kind).toBe('tane');
        expect(CARDS.filter(card => card.kind === 'kasu' && card.month === 9).length).toBe(2); // 菊のカスは2枚だけ
    });
    it('タネ・タン・カスは、5・5・10枚から1点、1枚増えるごとに +1点', () => {
        const kinds = (kind, n) => CARDS.filter(card => card.kind === kind).slice(0, n).map(card => card.id);
        expect(calcYaku(kinds('tane', 4))).toEqual([]);
        expect(calcYaku(kinds('tane', 5))[0].points).toBe(1);
        expect(calcYaku(kinds('tane', 7))[0].points).toBe(3);
        const plainTan = CARDS.filter(card => card.kind === 'tan' && card.tag === 'plain').map(card => card.id);
        expect(calcYaku(plainTan.slice(0, 4))).toEqual([]);
        expect(calcYaku([...plainTan, ...idByTag('blue').slice(0, 1)].slice(0, 5))[0].points).toBe(1); // 赤短・青短がそろっていなければタンだけ
        expect(calcYaku(kinds('kasu', 9))).toEqual([]);
        expect(calcYaku(kinds('kasu', 10))[0].points).toBe(1);
        expect(calcYaku(kinds('kasu', 12))[0].points).toBe(3);
    });
    it('役は足し合わせる（赤短5点＋タン5枚1点）', () => {
        const tan = CARDS.filter(card => card.kind === 'tan').slice(0, 5).map(card => card.id);
        expect(tan).toEqual(expect.arrayContaining(idByTag('red')));
        expect(basePoints(tan)).toBe(6);
    });
});

describe('点', () => {
    it('7点以上で2倍、相手がこいこいをしていたらさらに2倍', () => {
        expect(finalPoints(6, false)).toMatchObject({ points: 6, mult: 1 });
        expect(finalPoints(7, false)).toMatchObject({ points: 14, mult: 2, seven: true });
        expect(finalPoints(3, true)).toMatchObject({ points: 6, mult: 2, koiBack: true });
        expect(finalPoints(8, true)).toMatchObject({ points: 32, mult: 4 });
    });
});

describe('あと1枚', () => {
    it('赤短が2枚そろっていれば、あと1枚の札が出る。相手が取った札は出ない', () => {
        const [a, b, third] = idByTag('red');
        const reach = reachYaku([a, b], [], {});
        expect(reach.find(y => y.id === 'akatan').cards).toEqual([third]);
        expect(reachYaku([a, b], [third], {}).find(y => y.id === 'akatan')).toBeUndefined();
    });
    it('花見で一杯をなしにすると、花見の見込みは出ない', () => {
        expect(reachYaku([tagCard('curtain')], [], { sake: false }).find(y => y.id === 'hanami')).toBeUndefined();
        expect(reachYaku([tagCard('curtain')], [], { sake: true }).find(y => y.id === 'hanami')).toBeTruthy();
    });
    it('役の一覧の表が、計算と合う', () => {
        YAKU_TABLE.filter(row => !row.count).forEach(row => {
            expect(basePoints(row.cards), row.id).toBe(row.points);
        });
    });
});
