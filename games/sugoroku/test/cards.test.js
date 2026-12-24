import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, suggest, PROFILES } from '../public/js/cpu-player.js';
import { addRecord, loadRecords } from '../public/js/records.js';
import { players, snapshot } from './helpers.js';

const make = (options = {}, cpu = false) => new Game(players(2, cpu), { seed: 3, move: 'cards', ...options });

describe('1〜6の札で進む', () => {
    it('選んだ数だけ進み、使った札はなくなる。サイコロは振れない', () => {
        const game = make();
        expect(game.applyCommand(0, { type: 'roll' })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', value: 2 })).toBe(true);
        expect(game.commands.at(-1).command).toEqual({ type: 'play', value: 2 });
        expect(game.players[0].hand).toEqual([1, 3, 4, 5, 6]);
        expect(createGameView(game, 1).players[0].hand).toEqual([1, 3, 4, 5, 6]);
    });

    it('持っていない札は断り、使い切ると6枚が戻る', () => {
        const game = make();
        game.players[0].hand = [4];
        expect(game.applyCommand(0, { type: 'play', value: 2 })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', value: 4 })).toBe(true);
        expect(game.players[0].hand).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it('指定がなければサイコロ。ビューにも札はなく、札の操作は断る', () => {
        const game = new Game(players(2), { seed: 3 });
        expect(game.options.move).toBeUndefined();
        expect(createGameView(game, 0).players[0].hand).toBeUndefined();
        expect(game.applyCommand(0, { type: 'play', value: 1 })).toBe(false);
    });

    it('どの盤・ゴール・強さでも最後まで進み、記録から再現できる。ヒントは持っている札', () => {
        for (const board of ['tokaido', 'sweets', 'space']) {
            for (const goalRule of ['bounce', 'exact']) {
                for (const level of ['easy', 'normal', 'strong']) {
                    const game = make({ board, goalRule }, true);
                    let steps = 0;
                    while (!game.isOver() && steps++ < 2000) {
                        const seat = cpuActors(game)[0];
                        const hint = suggest(game, seat);
                        if (hint.type === 'play') expect(game.players[seat].hand).toContain(hint.value);
                        expect(runCpuStep(game, seat, PROFILES[level])).toBe(true);
                    }
                    expect(game.isOver(), `${board} ${goalRule} ${level}`).toBe(true);
                    const data = game.persist();
                    expect(snapshot(Game.replay(data.players, data.options, data.commands))).toBe(snapshot(game));
                }
            }
        }
    });

    it('記録は、さいころと別に残す', () => {
        const store = new Map();
        globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
        addRecord({ turns: 4, won: true, move: 'cards' });
        expect(loadRecords('cards').plays).toBe(1);
        expect(loadRecords().plays).toBe(0);
    });
});
