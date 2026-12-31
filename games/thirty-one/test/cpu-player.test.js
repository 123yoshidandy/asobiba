import { describe, it, expect } from 'vitest';
import Game, { handScore } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { PROFILES, LEVELS, normalizeLevel, chooseCpuCommand, runCpuStep, suggest, movesOf, patienceOf } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { makeGame, players, setup, snapshot } from './helpers.js';

describe('CPU', () => {
    it('どの強さも、全員 CPU で最後まで進む（止まらない）。人数も2〜4人', () => {
        for (const level of ['easy', 'normal', 'strong', 'random']) {
            for (const count of [2, 3, 4]) {
                const result = runMatches({ games: count === 2 ? 4 : 2, profiles: Array(count).fill(level) });
                expect(result.stuck, `${level}・${count}人`).toBe(0);
            }
        }
    });

    it('選ぶのは見えている情報だけ：見えない札（相手の手札）を入れ替えても、同じ手を選ぶ', () => {
        const a = makeGame(7, 3);
        const b = makeGame(7, 3);
        // 席1と席2の手札を入れ替える（席0から見ると、どちらも見えない札）
        [b.players[1].hand, b.players[2].hand] = [b.players[2].hand, b.players[1].hand];
        for (const profile of Object.values(PROFILES)) {
            expect(chooseCpuCommand(a, a.turn, profile)).toEqual(chooseCpuCommand(b, b.turn, profile));
        }
    });

    it('選ぶだけでは状態を変えない', () => {
        const game = makeGame(4, 4);
        const before = snapshot(game);
        chooseCpuCommand(game, game.turn, PROFILES.strong);
        suggest(game, game.turn);
        expect(snapshot(game)).toBe(before);
    });

    it('同じ状況なら、同じ手を選ぶ（決定的）', () => {
        for (const profile of Object.values(PROFILES)) {
            expect(chooseCpuCommand(makeGame(9, 3), 0, profile)).toEqual(chooseCpuCommand(makeGame(9, 3), 0, profile));
        }
    });

    it('ふつう：交換で点が上がる手を選ぶ。点が高ければノックする', () => {
        const game = makeGame(3, 3);
        setup(game, { hands: [['AS', '7H', '8D'], ['KD', 'QH', 'JC'], ['7C', '8C', '9D']], table: ['KS', '9H', '8S'] });
        const command = chooseCpuCommand(game, 0, { ...PROFILES.normal, blunder: 0 });
        expect(command.type).toBe('swap');
        // どの手でも、手札の点が上がる中で最大
        const best = Math.max(...movesOf(game.players[0].hand, game.table).map(m => handScore(m.newHand)));
        const after = game.players[0].hand.map(c => (c === command.hand ? command.table : c));
        expect(handScore(after)).toBe(best);
        setup(game, { hands: [['AS', 'KS', '9S'], ['KD', 'QH', 'JC'], ['7C', '8C', '9D']], table: ['7S', '9H', '8S'] });
        expect(chooseCpuCommand(game, 0, { ...PROFILES.normal, blunder: 0 })).toEqual({ type: 'knock' });
    });

    it('ノックされたあとは、ノックを選ばない（交換だけ）', () => {
        for (const level of ['easy', 'normal', 'strong', 'random']) {
            const game = makeGame(5, 3);
            setup(game, { hands: [['AS', 'KS', '9S'], ['KD', 'QH', 'JC'], ['7C', '8C', '9D']], table: ['7S', '9H', '8S'], turn: 1, knocker: 0, remaining: 2 });
            for (let i = 0; i < 5; i++) {
                const g = makeGame(5 + i, 3);
                setup(g, { hands: [['AS', 'KS', '9S'], ['KD', 'QH', 'JC'], ['7C', '8C', '9D']], table: ['7S', '9H', '8S'], turn: 1, knocker: 0, remaining: 2 });
                expect(['swap', 'swapAll']).toContain(chooseCpuCommand(g, 1, PROFILES[level]).type);
            }
        }
    });

    it('つよい：31点にできる手があるなら、それを選ぶ', () => {
        const game = makeGame(3, 3);
        setup(game, { hands: [['AS', 'KS', '7H'], ['KD', 'QH', 'JC'], ['7C', '8C', '9D']], table: ['QS', '8H', '9H'] });
        expect(chooseCpuCommand(game, 0, PROFILES.strong)).toEqual({ type: 'swap', hand: '7H', table: 'QS' });
    });

    it('ふつうとつよいは、番が続いたらノックする（止まらない）。やさしいも', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = makeGame(2, 2);
            setup(game, { hands: [['7S', '8H', '9D'], ['7C', '8D', '9H']], table: ['7H', '8S', '9C'] });
            game.players[0].turns = 8;
            expect(chooseCpuCommand(game, 0, PROFILES[level])).toEqual({ type: 'knock' });
        }
    });

    it('runCpuStep：番でない席は進めず、番の席は1手進める', () => {
        const game = makeGame(6, 3);
        const other = (game.turn + 1) % 3;
        expect(runCpuStep(game, other, PROFILES.normal)).toBe(false);
        const n = game.commands.length;
        expect(runCpuStep(game, game.turn, PROFILES.normal)).toBe(true);
        expect(game.commands.length).toBe(n + 1);
    });

    it('強さの名前：3つ、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('expert')).toBe('strong');
        expect(normalizeLevel('practice')).toBe('easy');
        expect(normalizeLevel('どれでもない')).toBe('normal');
        expect(normalizeLevel(undefined)).toBe('normal');
        expect(normalizeLevel(3)).toBe('normal');
        expect(normalizeLevel('toString')).toBe('normal');
    });

    // シード付きの小さな試合で、強さの順（やさしい < ふつう < つよい）を確かめる
    it('強さの差：ふつうはやさしいに、つよいはふつうに、勝ち越す', () => {
        const normalVsEasy = runMatches({ games: 40, profiles: ['normal', 'easy'] });
        expect(normalVsEasy.wins[0]).toBeGreaterThan(normalVsEasy.wins[1] * 2);
        const strongVsNormal = runMatches({ games: 40, profiles: ['strong', 'normal'] });
        expect(strongVsNormal.wins[0]).toBeGreaterThan(strongVsNormal.wins[1]);
    });

    it('ゲームの乱数を使わない：CPU が選んでも、ゲームの配りは変わらない', () => {
        const a = new Game(players(3), { seed: 21 });
        const b = new Game(players(3), { seed: 21 });
        chooseCpuCommand(a, a.turn, PROFILES.strong);
        expect(snapshot(a)).toBe(snapshot(b));
        runCpuStep(a, a.turn, PROFILES.strong);
        runCpuStep(b, b.turn, PROFILES.strong);
        expect(snapshot(a)).toBe(snapshot(b));
    });
});

// ほとんどノックしない相手：30点以上か、番が長引くまで、点がいちばん上がる交換を続ける
function waiterStep(game, seat) {
    const me = game.players[seat];
    if (game.knocker === null && (handScore(me.hand) >= 30 || me.turns >= 9)) return game.applyCommand(seat, { type: 'knock' });
    const best = movesOf(me.hand, game.table).reduce((a, b) => (handScore(b.newHand) > handScore(a.newHand) ? b : a));
    return game.applyCommand(seat, best.type === 'swap' ? { type: 'swap', hand: best.hand, table: best.table } : { type: 'swapAll' });
}

describe('つよいの見立て（ノックの少なさ）', () => {
    it('ノックできた番と、ノックした数を数える。再現でも同じで、ビューと保存には入れない', () => {
        const game = makeGame(3, 2);
        const watch = PROFILES.strong.watch;
        expect(patienceOf(game.habits[0], watch)).toBe(0);
        for (let i = 0; i < 40 && !game.isOver(); i++) waiterStep(game, game.turn);
        expect(game.habits[0].chances).toBeGreaterThan(5);
        expect(patienceOf(game.habits[0], watch)).toBeGreaterThan(0);
        const saved = game.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).habits).toEqual(game.habits);
        expect(createGameView(game, 0)).not.toHaveProperty('habits');
        expect(saved).not.toHaveProperty('habits');
    });

    it('ほとんどノックしない相手に、大きく勝ち越す（固定シード）', () => {
        let wins = 0;
        for (let i = 0; i < 40; i++) {
            const game = makeGame(1000 + (i >> 1), 2);
            const me = i % 2;
            while (!game.isOver()) {
                if (game.turn === me) runCpuStep(game, me, PROFILES.strong);
                else waiterStep(game, game.turn);
            }
            if (game.winners.includes(me)) wins++;
        }
        expect(wins).toBeGreaterThan(26);
    });
});
