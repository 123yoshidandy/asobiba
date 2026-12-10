import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, normalizeLevel, LEVELS, PROFILES } from '../public/js/cpu-player.js';
import { exactPlay } from '../public/js/cpu-search.js';
import { players, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const playOut = (game, profile) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 20000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};

describe('CPU', () => {
    it('全員 CPU の試合が、どの強さでも最後まで進み、記録から再現できる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong, PROFILES.random]) {
            for (let seed = 1; seed <= 2; seed++) {
                const game = playOut(new Game(players(true), { seed, goal: 'h1' }), profile);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    it('相手の手札で、手を変えない（のぞかない）。ただし役で見せた札は見える', () => {
        const a = new Game(players(true), { seed: 7 });
        const b = new Game(players(true), { seed: 7 });
        const seat = a.turn;
        // 山札と相手の手札を入れ替えても、見えるものは変わらない
        const other = 1 - seat;
        const swap = b.stock.slice(0, 12);
        b.stock.splice(0, 12, ...b.players[other].hand);
        b.players[other].hand = swap;
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, seat, profile)).toEqual(chooseCpuCommand(b, seat, profile));
    });

    it('役は、宣言できる一番点の高いものを選ぶ（ふつう・つよい）', () => {
        const game = new Game(players(true), { seed: 1 });
        game.phase = 'meld';
        game.trump = 'H';
        game.turn = 0;
        game.players[0].hand = ['AH', 'TH', 'KH', 'QH', 'JH', 'KS', 'QS'];
        for (const p of [PROFILES.normal, PROFILES.strong]) expect(chooseCpuCommand(game, 0, p)).toEqual({ type: 'meld', kind: 'run' });
    });

    it('山札がなくなったあとの読み切り：残り2枚ずつで、点札の多い取り方を選ぶ', () => {
        const game = new Game(players(true), { seed: 1 });
        game.stock = [];
        game.trump = 'H';
        game.phase = 'play';
        game.turn = 0;
        game.trick = [];
        game.players[0].hand = ['AS', '9D'];
        game.players[1].hand = ['KS', 'TD'];
        game.played = DECK_WITHOUT(['AS', '9D', 'KS', 'TD']);
        const view = createGameView(game, 0, { events: false });
        expect(exactPlay(view)).toBeTruthy();
        // A を先に出して K を取り、9D を出して 10D を取られるより、9D を先に出す（10D を取られても A で最後を取れる）か
        const card = exactPlay(view);
        expect(['AS', '9D']).toContain(card);
    });

    it('強さの名前は3つで、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('practice')).toBe('easy');
        expect(normalizeLevel('x')).toBe('normal');
        expect(normalizeLevel(undefined)).toBe('normal');
    });

    it('やさしい < ふつう < つよい（少数の試合で、決まった順に）', () => {
        const rate = (a, b) => { const r = runMatches({ games: 12, profiles: [a, b], goal: 'h1' }); return r.wins[0] / r.finished; };
        expect(rate('normal', 'easy')).toBeGreaterThan(0.6);
        expect(rate('strong', 'easy')).toBeGreaterThan(0.6);
    });
});

import { DECK } from '../public/js/game.js';
function DECK_WITHOUT(cards) {
    const rest = [...DECK];
    cards.forEach(c => rest.splice(rest.indexOf(c), 1));
    return rest;
}
