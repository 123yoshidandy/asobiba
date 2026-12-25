import { describe, it, expect } from 'vitest';
import { ALL_CARDS, KINGDOM_CARDS, LANDSCAPES, BOONS, HEXES } from '../public/js/card-data.js';
import { CARD_TYPES, CARD_SETS, LANDSCAPE_KINDS } from '../public/js/card-types.js';
import { getCardArt, loadCardArt } from '../public/js/card-art.js';

// 全部の札をまとめて確かめる。失敗したときに札の名前が出るように、当てはまらない札の一覧を空と比べる
const cards = Object.entries(ALL_CARDS);
const landscapes = Object.entries(LANDSCAPES);
const everything = [...cards, ...landscapes];
const broken = (entries, ok) => entries.filter(([key, card]) => !ok(card, key)).map(([key]) => key);
const has = (card, type) => card.types.includes(type);
// 混ぜた山の札そのものは遊ばず、一番上の札を遊ぶ（分捕り品・廃墟・騎士も山）
const isPile = (card) => Boolean(card.pileCards) || ['ruins', 'knights', 'loot'].includes(card.id);
const positive = (n) => Number.isInteger(n) && n > 0;
const bracketsPaired = (text) => ['（）', '「」', '()'].every(([open, close]) => text.split(open).length === text.split(close).length);
const exists = (id) => Boolean(ALL_CARDS[id.toUpperCase()]);

describe('全部の札のデータ', () => {
    it('id はキーを小文字にしたもので、名前は重ならない', () => {
        expect(broken(everything, (card, key) => card.id === key.toLowerCase() && Boolean(card.name))).toEqual([]);
        expect(new Set(everything.map(([, card]) => card.name)).size).toBe(everything.length);
    });

    it('札と横長の札の説明の文があり、かっこが閉じている', () => {
        const readable = (card) => typeof card.description === 'string' && card.description.length > 0
            && !/undefined|NaN|\[object/.test(card.description) && bracketsPaired(card.description);
        expect(broken(everything, readable)).toEqual([]);
        expect(broken([...Object.entries(BOONS), ...Object.entries(HEXES)], readable)).toEqual([]);
    });

    it('札の費用は0以上の整数で、ポーションと負債は正の整数', () => {
        expect(broken(cards, (card) => Number.isInteger(card.cost) && card.cost >= 0)).toEqual([]);
        expect(broken(everything, (card) => ['potionCost', 'debtCost'].every(f => card[f] === undefined || positive(card[f])))).toEqual([]);
    });

    it('横長の札は、イベントとプロジェクトだけが費用を持つ', () => {
        const bought = [LANDSCAPE_KINDS.EVENT, LANDSCAPE_KINDS.PROJECT];
        expect(broken(landscapes, (card) => Object.values(LANDSCAPE_KINDS).includes(card.kind))).toEqual([]);
        expect(broken(landscapes, (card) => bought.includes(card.kind)
            ? Number.isInteger(card.cost) && card.cost >= 0
            : card.cost === undefined)).toEqual([]);
    });

    it('種類と収録セットは定義にあるもので、種類は重ならない', () => {
        const types = Object.values(CARD_TYPES);
        expect(broken(cards, (card) => card.types.length > 0 && new Set(card.types).size === card.types.length
            && card.types.every(type => types.includes(type)))).toEqual([]);
        const sets = Object.values(CARD_SETS);
        expect(broken(everything, (card) => card.set === undefined || sets.includes(card.set))).toEqual([]);
        expect(sets.filter(set => !Object.values(KINGDOM_CARDS).some(card => card.set === set))).toEqual([]);
    });

    it('財宝・勝利点・アクション・夜の札には、それぞれの効果がある', () => {
        expect(broken(cards, (card) => !has(card, CARD_TYPES.TREASURE) || Number.isFinite(card.value) || Boolean(card.onPlay) || isPile(card))).toEqual([]);
        expect(broken(cards, (card) => !has(card, CARD_TYPES.VICTORY) || Number.isFinite(card.points) || Boolean(card.pointsFor) || card.id === 'castles')).toEqual([]);
        expect(broken(cards, (card) => !(has(card, CARD_TYPES.ACTION) || has(card, CARD_TYPES.NIGHT)) || Boolean(card.onPlay) || isPile(card))).toEqual([]);
        expect(broken(cards, (card) => !card.isReaction || Boolean(card.onReact))).toEqual([]);
    });

    it('枚数は正の整数で、枚数のない王国の札は勝利点か混ぜた山だけ', () => {
        expect(broken(cards, (card) => card.count === undefined || positive(card.count))).toEqual([]);
        expect(broken(Object.entries(KINGDOM_CARDS), (card) => card.count !== undefined
            || has(card, CARD_TYPES.VICTORY) || Boolean(card.pileCards))).toEqual([]);
        // 王国の山は10枚（ネズミと港だけ多い）
        expect(Object.entries(KINGDOM_CARDS).filter(([, card]) => card.count !== undefined && card.count !== 10)
            .map(([key, card]) => [key, card.count]).sort()).toEqual([['PORT', 12], ['RATS', 20]]);
    });

    it('混ぜた山・サプライ外の山・家宝・交換先が指す札は、どれも実在する', () => {
        const refs = (card) => [
            ...(Array.isArray(card.pileCards) ? card.pileCards : []),
            ...Object.keys(card.nonSupplyPiles ?? {}),
            ...(card.heirloom ? [card.heirloom] : []),
            ...(card.exchangeFor ? [card.exchangeFor] : [])
        ];
        expect(broken(everything, (card) => refs(card).every(exists))).toEqual([]);
    });
});

describe('札の絵', () => {
    it('すべての札に横長の絵がある（横長の札は絵を出さない）', async () => {
        await loadCardArt();
        expect(broken(cards, (card) => /^<svg viewBox="0 0 48 32"[\s\S]*<\/svg>\s*$/.test(getCardArt(card.id).trim()))).toEqual([]);
    });
});
