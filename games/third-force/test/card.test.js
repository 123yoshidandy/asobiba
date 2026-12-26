import { describe, it, expect, beforeEach } from 'vitest';
import { CARD_KEY, CARD_MAX, CARD_SEEDS, cardFoes, cardJobs, emptyTally, addGames, rate, weakestFirst, contentOf, previousOf, loadCards, saveCard } from '../public/js/card.js';
import { STAGES } from '../public/js/stages.js';
import { playPair } from '../public/js/league.js';
import { BUILTIN } from '../public/js/cpu-tactics.js';

const data = new Map();
globalThis.localStorage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k)
};
beforeEach(() => data.clear());

const row = (id, wins, losses, draws = 0, no = 1) => ({ id, no, tally: { wins, losses, draws } });

describe('通信簿', () => {
    it('開いている相手だけを調べる。本番のシードは使わない', () => {
        expect(cardFoes({}).map((s) => s.id)).toEqual([STAGES[0].id]);
        const real = new Set(STAGES.flatMap((s) => s.seeds));
        expect(CARD_SEEDS.some((seed) => real.has(seed))).toBe(false);
    });

    it('全員と1シードずつ、順に回す', () => {
        const jobs = cardJobs(3);
        expect(jobs).toHaveLength(CARD_SEEDS.length * 3);
        expect(jobs.slice(0, 3)).toEqual([1, 2, 3].map((j) => [0, j, [CARD_SEEDS[0]]]));
    });

    it('総当たりと同じ対戦から、こちらの勝ち負けを数える', () => {
        const tally = addGames(emptyTally(), playPair(BUILTIN.offense, BUILTIN.random, [CARD_SEEDS[0]]));
        expect(tally.wins + tally.losses + tally.draws).toBe(2);
    });

    it('苦手な順に並べる。まだ戦っていない相手は後ろ', () => {
        expect(rate(row('a', 1, 1, 2).tally)).toBe(50);
        const rows = [row('new', 0, 0, 0, 1), row('good', 9, 1, 0, 2), row('bad', 1, 9, 0, 3)];
        expect(weakestFirst(rows).map((r) => r.id)).toEqual(['bad', 'good', 'new']);
    });

    it('前と中身が違うときだけ、前の成績を返す（名前だけの違いは同じ中身）', () => {
        const before = contentOf(BUILTIN.sample);
        expect(contentOf({ ...BUILTIN.sample, name: 'ほか' })).toBe(before);
        saveCard('ためし', before, [row('wave', 3, 17)]);
        expect(previousOf('ためし', before)).toBe(null);
        expect(previousOf('ためし', contentOf(BUILTIN.offense))).toEqual({ wave: { wins: 3, losses: 17, draws: 0 } });
        expect(previousOf('ほか', before)).toBe(null);
        // 写しは、元の名前の成績と比べる
        expect(previousOf('ためしの写し', contentOf(BUILTIN.offense))).toEqual({ wave: { wins: 3, losses: 17, draws: 0 } });
        expect(previousOf('ためしの写し', before)).toBe(null);
    });

    it('名前は上限まで。壊れた保存でも開ける', () => {
        for (let i = 0; i < CARD_MAX + 3; i++) saveCard(`t${i}`, 'x', [row('wave', 1, 1)]);
        expect(loadCards()).toHaveLength(CARD_MAX);
        for (const broken of ['{', '1', '{"list":5}', '{"list":[null,3,{"name":"a"}]}']) {
            data.set(CARD_KEY, broken);
            expect(loadCards()).toEqual([]);
        }
        data.set(CARD_KEY, JSON.stringify({ list: [{ name: 'a', content: 'x', rates: { wave: 'bad', edge: [1, -1, 0] } }] }));
        expect(previousOf('a', 'y')).toEqual({});
    });
});
