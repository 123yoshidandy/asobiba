import { describe, it, expect, beforeEach } from 'vitest';
import Game, { legalCategories, nextInOrder, emptyScores, CATEGORIES } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { blockedReason } from '../public/js/reasons.js';
import { addRecord, loadRecords } from '../public/js/records.js';
import definition from '../server/src/game-definition.js';
import { players, setDice, snapshot } from './helpers.js';

const store = new Map();
globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: (key) => { store.delete(key); }
};

describe('上から順', () => {
    beforeEach(() => store.clear());

    it('記入できるのは、最初の空いている欄だけ。ジョーカーでも広がらない', () => {
        expect(nextInOrder(emptyScores())).toBe('ones');
        expect(legalCategories({ ...emptyScores(), ones: 0 }, [6, 6, 6, 6, 6], true)).toEqual(['twos']);
        expect(legalCategories({ ...emptyScores(), yahtzee: 50 }, [6, 6, 6, 6, 6], true)).toEqual(['ones']);
    });

    it('ほかの欄は断り、理由を出す', () => {
        const game = new Game(players(1), { seed: 1, inOrder: true });
        setDice(game, [2, 2, 2, 3, 3]);
        expect(game.applyCommand(0, { type: 'score', category: 'fullHouse' })).toBe(false);
        expect(game.lastError).toContain('1の目');
        expect(blockedReason(createGameView(game, 0), 'fullHouse')).toContain('1の目');
        expect(game.applyCommand(0, { type: 'score', category: 'ones' }), game.lastError).toBe(true);
    });

    it('CPU 同士で最後まで進み、上から順に埋まり、記録から再現できる。古い保存は自由な順', () => {
        for (const triple of [false, true]) {
            for (const level of ['easy', 'normal', 'strong']) {
                const game = new Game(players(2, true), { seed: 5, triple, inOrder: true });
                for (let i = 0; i < 1000 && !game.isOver(); i++) runCpuStep(game, game.turn, PROFILES[level]);
                expect(game.isOver()).toBe(true);
                const written = game.events.filter(e => e.type === 'score' && e.seat === 0 && !e.column).map(e => e.category);
                expect(written).toEqual(CATEGORIES.slice(CATEGORIES.length - written.length));
                const saved = JSON.parse(JSON.stringify(game.persist()));
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
        expect(new Game(players(1), { seed: 5 }).options.inOrder).toBeUndefined();
    });

    it('部屋の設定と観戦のビュー', () => {
        const game = definition.create({ players: players(2), random: () => 0.5, settings: { level: 'easy', inOrder: true } });
        expect(definition.restore(JSON.parse(JSON.stringify(definition.persist(game)))).options.inOrder).toBe(true);
        expect(definition.spectatorView(game, {}).inOrder).toBe(true);
    });

    it('記録は自由な順と分ける', () => {
        addRecord({ score: 100, inOrder: true });
        expect(loadRecords().plays).toBe(0);
        expect(loadRecords(true, true).plays).toBe(0);
        expect(loadRecords(false, true).plays).toBe(1);
    });
});
