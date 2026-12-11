import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, normalizeLevel, LEVELS, PROFILES } from '../public/js/cpu-player.js';
import { basicPlay, basicExchange, keepValues, unseenCards, voidSuits, sampleOpponentHand } from '../public/js/cpu-search.js';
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
                const game = playOut(new Game(players(true), { seed, deals: 2 }), profile);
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
        // 相手の手札と、山札の中身（8枚）を入れ替える。自分の手札は同じ
        const swapped = b.stock.slice(0, 8);
        b.stock.splice(0, 8, ...b.players[opp].hand.slice(0, 8));
        b.players[opp].hand.splice(0, 8, ...swapped);
        expect(b.players[opp].hand).not.toEqual(a.players[opp].hand);
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, me, profile)).toEqual(chooseCpuCommand(b, me, profile));
    });

    it('同じ状態なら同じ手を返す（乱数はシードから作る）', () => {
        const game = new Game(players(true), { seed: 5 });
        const seat = game.turn;
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(game, seat, profile)).toEqual(chooseCpuCommand(game, seat, profile));
    });

    it('交換（ふつう）：長いスートと連続の札は残し、いらない札から捨てる。エルダーは必ず1枚以上', () => {
        const game = new Game(players(true), { seed: 1 });
        game.players[0].hand = ['AH', 'KH', 'QH', 'JH', 'TH', '9H', 'AS', 'KD', '7C', '8C', '7D', '9S'].sort();
        const view = viewOf(game, 0);
        const command = basicExchange(view);
        expect(command.type).toBe('exchange');
        expect(command.cards.length).toBeGreaterThanOrEqual(1);
        expect(command.cards.length).toBeLessThanOrEqual(5);
        ['AH', 'KH', 'QH', 'JH', 'TH', '9H'].forEach(c => expect(command.cards).not.toContain(c));
        expect(keepValues(view.hand)[0].value).toBeLessThanOrEqual(keepValues(view.hand).at(-1).value);
        // 全部よい手札でも、エルダーは1枚は替える
        game.players[0].hand = ['AH', 'KH', 'QH', 'JH', 'TH', '9H', 'AS', 'KS', 'QS', 'AD', 'KD', 'QD'];
        expect(basicExchange(viewOf(game, 0)).cards.length).toBe(1);
    });

    it('トリック（ふつう）：先に出す札は、取れる札。受ける側は取れる札のうち一番低い札、取れなければ低い札を捨てる', () => {
        const game = new Game(players(true), { seed: 1 });
        // 席0：エルダー。A のスペードは確実に取れる
        setup(game, { hands: [['AS', '7H', '8C'], ['KS', '9H', 'QC']], turn: 0 });
        expect(basicPlay(viewOf(game, 0))).toEqual({ type: 'play', card: 'AS' });
        // 受ける側：9S に対して K と A があれば、低い K で取る
        setup(game, { hands: [['9S', '7H', '8C'], ['KS', 'AS', 'QC']], turn: 1 });
        game.trick = [{ seat: 0, card: '9S' }];
        expect(basicPlay(viewOf(game, 1))).toEqual({ type: 'play', card: 'KS' });
        // 取れない（スペードが低い）なら、低い札
        setup(game, { hands: [['AS', '7H', '8C'], ['7S', '9H', 'QC']], turn: 1 });
        game.trick = [{ seat: 0, card: 'AS' }];
        expect(basicPlay(viewOf(game, 1))).toEqual({ type: 'play', card: '7S' });
    });

    it('見えていない札と、持っていないスートの読み', () => {
        const game = new Game(players(true), { seed: 4 });
        for (let i = 0; i < 6; i++) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
        const seat = game.actors()[0];
        const view = viewOf(game, seat);
        const opp = 1 - seat;
        // 見えていない札は、相手の手札・山札・相手が捨てた札
        const unseen = unseenCards(view);
        const seenByMe = new Set([...view.hand, ...view.discards, ...view.history.flatMap(h => h.cards.map(t => t.card)), ...view.trick.map(t => t.card)]);
        expect(unseen.length).toBe(32 - seenByMe.size);
        for (let k = 0; k < 5; k++) {
            const hand = sampleOpponentHand(view, createRandom(k + 1));
            expect(hand.length).toBe(game.players[opp].hand.length);
            expect(new Set(hand).size).toBe(hand.length);
            hand.forEach(c => expect(unseen).toContain(c));
            view.known[opp].forEach(c => expect(hand).toContain(c));
        }
        // 相手が最初のスートに続かなかったら、そのスートは持っていない
        const g2 = new Game(players(true), { seed: 1 });
        setup(g2, { hands: [['7S', '8S', '9S'], ['AH', 'KH', 'QH']], turn: 0 });
        g2.trick = [{ seat: 0, card: 'TS' }, { seat: 1, card: 'AH' }];
        expect([...voidSuits(viewOf(g2, 0), 1)]).toEqual(['S']);
    });

    it('強さは3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        ['easy', 'practice', 'novice', '見習い'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        ['normal', 'random', 'unknown', undefined, null].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
        ['strong', 'hard', 'expert', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
    });

    it('強さの順：つよいはふつうに勝ち越し、ふつうはやさしいに大きく勝ち越し、やさしいはでたらめに勝ち越す', () => {
        const s = runMatches({ games: 24, profiles: ['strong', 'normal'], deals: 2 });
        expect(s.finished).toBe(24);
        expect(s.wins[0] / s.finished).toBeGreaterThan(0.5);
        const a = runMatches({ games: 60, profiles: ['normal', 'easy'], deals: 2 });
        expect(a.finished).toBe(60);
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.8);
        const b = runMatches({ games: 100, profiles: ['easy', 'random'], deals: 2 });
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.5);
    });
}, 120000);
