import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { normalizeLevel, LEVELS, PROFILES, chooseCpuCommand, decideCommand, unseenCards, cpuActors, runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, makeGame, setup } from './helpers.js';

const viewFor = (game, seat) => createGameView(game, seat, { since: game.logs.length, events: false });
const RING = { 7: 'AC', 8: 'AD' };
const hands = () => ({ ring: RING, hands: [['5D', '9S'], []], table: ['5H'], turn: 0 });

describe('強さ', () => {
    it('3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['easy', 'practice', 'normal', 'hard', 'expert', 'strong', 'x', undefined].map(normalizeLevel))
            .toEqual(['easy', 'easy', 'normal', 'strong', 'strong', 'strong', 'normal', 'normal']);
    });

    it('やさしい < ふつう < つよい（勝ちの割合で比べる）', () => {
        const games = 800;
        const strong = runMatches({ games, profiles: ['strong', 'normal', 'normal', 'normal'] });
        const normal = runMatches({ games, profiles: ['normal', 'easy', 'easy', 'easy'] });
        expect(strong.stuck + normal.stuck).toBe(0);
        // 公平なら 25%。つよいは、ふつう3人にはっきり勝ち越す。ふつうは、やさしい3人に勝ち越す
        expect(strong.wins[0] / games).toBeGreaterThan(0.38);
        expect(normal.wins[0] / games).toBeGreaterThan(0.38);
        const duel = runMatches({ games, profiles: ['strong', 'normal'] });
        expect(duel.wins[0] / games).toBeGreaterThan(0.65);
    });
});

describe('CPU の決め方', () => {
    it('同じ局面では同じ手を選び、ゲームの状態を変えない', () => {
        const game = new Game(players(4, true), { seed: 9 });
        const before = JSON.stringify(game.persist());
        const a = chooseCpuCommand(game, game.turn, PROFILES.strong);
        const b = chooseCpuCommand(game, game.turn, PROFILES.strong);
        expect(a).toEqual(b);
        expect(JSON.stringify(game.persist())).toBe(before);
    });

    it('輪に残っている札は、場と手元に出ていない札を数えれば分かる。ビューには輪の中身が入らない', () => {
        const game = makeGame(4, 3);
        for (let i = 0; i < 12; i++) game.applyCommand(game.turn, { type: 'flip', slot: game.slots()[0] });
        const view = viewFor(game, 0);
        expect(new Set(unseenCards(view))).toEqual(new Set(game.ring.filter(c => c !== null)));
        expect(JSON.stringify(view.ring)).not.toMatch(/"[A2-9TJQK][SHDC]"/);
    });

    it('ふつう：そろわない札があれば、たいてい出す。そろう札は出さない', () => {
        const game = makeGame(1, 2);
        setup(game, hands());
        const view = viewFor(game, 0);
        const plays = [];
        for (let seed = 1; seed <= 60; seed++) plays.push(decideCommand(view, createRandom(seed), PROFILES.normal));
        const cards = plays.filter(c => c.type === 'play');
        cards.forEach(c => expect(c.card).toBe('9S'));
        expect(cards.length).toBeGreaterThan(30);
    });

    it('つよい：手元の安全な札を出す。そろう札は出さない', () => {
        const game = makeGame(1, 2);
        // 場の一番上は 5H。手元の 9S は安全、5D はそろう
        setup(game, { ring: { 1: '9H', 2: '9D', 3: '9C', 4: 'AC' }, hands: [['5D', '9S'], ['2S']], table: ['5H'], turn: 0 });
        const view = viewFor(game, 0);
        for (let seed = 1; seed <= 20; seed++) expect(decideCommand(view, createRandom(seed), PROFILES.strong)).toEqual({ type: 'play', card: '9S' });
    });

    it('つよい：場が空で手元も空なら、輪をめくる', () => {
        const game = makeGame(2, 3);
        const command = chooseCpuCommand(game, 0, PROFILES.strong);
        expect(command.type).toBe('flip');
        expect(game.ring[command.slot]).not.toBe(null);
    });

    it('やさしい：ときどきそろう札も出すが、いつも合法な手を選ぶ', () => {
        const game = makeGame(1, 2);
        setup(game, hands());
        const view = viewFor(game, 0);
        const commands = Array.from({ length: 80 }, (_, i) => decideCommand(view, createRandom(i + 1), PROFILES.easy));
        expect(commands.some(c => c.type === 'play' && c.card === '5D')).toBe(true);
        commands.forEach(command => {
            setup(game, hands());
            expect(game.applyCommand(0, command), game.lastError).toBe(true);
        });
    });

    it('手番の CPU を動かし、全員 CPU なら、どの強さでも最後まで進む', () => {
        ['easy', 'normal', 'strong', 'random'].forEach((level, i) => {
            const game = new Game(players(4, true), { seed: 20 + i });
            let steps = 0;
            while (!game.isOver() && steps++ < 3000) {
                const seat = cpuActors(game)[0];
                expect(seat).toBe(game.turn);
                expect(runCpuStep(game, seat, PROFILES[level])).toBe(true);
            }
            expect(game.isOver()).toBe(true);
        });
    });

    it('人の番は動かさない', () => {
        const game = new Game([{ name: 'A', isCPU: false }, { name: 'B', isCPU: true }], { seed: 1 });
        expect(cpuActors(game)).toEqual([]);
        expect(runCpuStep(game, 1)).toBe(false);
    });
});
