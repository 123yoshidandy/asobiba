import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, normalizeLevel, LEVELS, PROFILES } from '../public/js/cpu-player.js';
import { basicCommand, candidates, sampleHidden, unseenCards } from '../public/js/cpu-search.js';
import { createRandom } from '../public/js/random.js';
import { players, setup, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const playOut = (game, profile) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 20000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};
const viewOf = (game, seat) => createGameView(game, seat, { events: false });

describe('CPU', () => {
    it('2人とも CPU の試合が、どの強さでも最後まで進み、記録から再現できる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong, PROFILES.random]) {
            for (let seed = 1; seed <= 2; seed++) {
                const game = playOut(new Game(players(true), { seed, target: 500 }), profile);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    it('相手の手札と山札の中身で、手を変えない（のぞかない）', () => {
        const a = new Game(players(true), { seed: 7 });
        const b = new Game(players(true), { seed: 7 });
        const me = a.turn;
        const opp = 1 - me;
        // 相手の手札と、山札の中身（表向きの切り札以外の8枚）を入れ替える。自分の手札と表向きの切り札は同じ
        const swapped = b.stock.slice(0, 8);
        b.stock.splice(0, 8, ...b.players[opp].hand);
        b.players[opp].hand = swapped;
        expect(b.players[opp].hand).not.toEqual(a.players[opp].hand);
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, me, profile)).toEqual(chooseCpuCommand(b, me, profile));
    });

    it('同じ状態なら同じ手を返す（乱数はシードから作る）', () => {
        const game = new Game(players(true), { seed: 5 });
        const seat = game.turn;
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(game, seat, profile)).toEqual(chooseCpuCommand(game, seat, profile));
    });

    it('メルドを宣言できるなら、一番点の高いものを宣言する（ふつう）', () => {
        const game = new Game(players(true), { seed: 1 });
        setup(game, { hands: [['KH', 'QH', 'KS', 'QS', '8C', '9C', 'JC', '7D'], ['9S', '8S', '7S', 'JD', 'QC', 'KC', 'AC', 'TC']], stock: ['7C', '8D', '9D', 'KD'], turn: 0 });
        game.trick = [];
        game.phase = 'meld';
        game.lastWinner = 0;
        expect(basicCommand(viewOf(game, 0))).toEqual({ type: 'meld', id: 'marriage:H' });
    });

    it('切り札の7は、真っ先に出す（出せば10点）', () => {
        const game = new Game(players(true), { seed: 1 });
        setup(game, { hands: [['7H', 'AS', 'TS', 'KC', 'QC', '9C', 'JC', '7D'], ['9S', '8S', '7S', 'JD', 'QD', 'KD', 'AD', 'TD']], stock: ['7C', '8D', '9D', 'KD'], turn: 0 });
        expect(basicCommand(viewOf(game, 0))).toEqual({ type: 'play', card: '7H' });
    });

    it('受ける側：ブリスクは勝てる札で取る。取るほどでなければ、一番いらない札を出す（山札があるあいだ）', () => {
        const game = new Game(players(true), { seed: 1 });
        setup(game, { hands: [['AS', '7C', '8C', '9C', 'JD', '7D', '8D', '9D'], ['TS', 'KC', 'QC', 'AD', 'JD', '9D', '7S', '8S']], stock: ['7C', '8D', '9D', 'KD'], turn: 1 });
        game.trick = [{ seat: 0, card: 'AS' }];
        game.turn = 1;
        game.phase = 'play';
        // TS は AS に勝てない。ほかに勝てる札がなければ、いらない札（7S・8S などの低い札）を出す
        const command = basicCommand(viewOf(game, 1));
        expect(command.type).toBe('play');
        expect(['7S', '8S', '9D']).toContain(command.card);
        // 切り札で取れる
        game.players[1].hand = ['7H', 'KC', '8C', '9C', 'JD', '7D', '8D', '9D'];
        game.players[1].table = [];
        const take = basicCommand(viewOf(game, 1));
        expect(take.card).toBe('7H');
    });

    it('見えていない札の配り直し：自分の手札・場の札・出た札・表向きの札は使わず、枚数が合う', () => {
        const game = new Game(players(true), { seed: 4 });
        // 何手か進める
        for (let i = 0; i < 9; i++) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
        const seat = game.actors()[0];
        const view = viewOf(game, seat);
        const opp = 1 - seat;
        const unseen = unseenCards(view);
        expect(unseen.length).toBe(game.players[opp].hand.length + game.stock.length - (view.trumpCard ? 1 : 0));
        for (let k = 0; k < 5; k++) {
            const { hands, stock } = sampleHidden(view, createRandom(k + 1));
            expect(hands[opp].length).toBe(game.players[opp].hand.length);
            expect(stock.length).toBe(game.stock.length);
            expect(hands[seat]).toEqual(view.hand);
            expect(stock.at(-1)).toBe(game.stock.at(-1));
            expect([...hands[opp], ...stock.slice(0, -1)].sort()).toEqual([...unseen].sort());
        }
    });

    it('候補の手：メルドの宣言・見送り・各札', () => {
        const game = new Game(players(true), { seed: 1 });
        setup(game, { hands: [['KH', 'QH', 'KS', 'QS', '8C', '9C', 'JC', '7D'], ['9S', '8S', '7S', 'JD', 'QC', 'KC', 'AC', 'TC']], stock: ['7C', '8D', '9D', 'KD'], turn: 0, phase: 'meld', lastWinner: 0 });
        expect(candidates(viewOf(game, 0)).map(c => c.id ?? c.type)).toEqual(['marriage:S', 'marriage:H', 'skip']);
        game.phase = 'play';
        const plays = candidates(viewOf(game, 0));
        expect(plays.every(c => c.type === 'play')).toBe(true);
        expect(plays.length).toBe(8);
    });

    it('強さは3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        ['easy', 'practice', 'novice', '見習い'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        ['normal', 'random', 'unknown', undefined, null].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
        ['strong', 'hard', 'expert', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
    });

    it('強さの順：つよいはふつうに勝ち越し、ふつうはやさしいに大きく勝ち越し、やさしいはでたらめに勝ち越す', () => {
        const s = runMatches({ games: 14, profiles: ['strong', 'normal'], target: 500 });
        expect(s.finished).toBe(14);
        expect(s.wins[0] / s.finished).toBeGreaterThan(0.5);
        const a = runMatches({ games: 40, profiles: ['normal', 'easy'], target: 500 });
        expect(a.finished).toBe(40);
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.8);
        const b = runMatches({ games: 60, profiles: ['easy', 'random'], target: 500 });
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.5);
    });
}, 120000);
