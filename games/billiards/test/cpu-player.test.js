import { describe, it, expect } from 'vitest';
import Game, { lowestBall } from '../public/js/game.js';
import {
    chooseCpuCommand, runCpuStep, cpuSeat, isCpuTurn, PROFILES, CPU_LEVELS, normalizeLevel, pocketLines, positionEase, powerFor
} from '../public/js/cpu-player.js';
import { POCKETS, R, HEAD_SPOT } from '../public/js/physics.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const cpuGame = (seed) => new Game([{ name: 'C0', isCPU: true }, { name: 'C1', isCPU: true }], { seed });
const snapshot = (game) => JSON.stringify({ state: game.state, commands: game.commands });

describe('CPU の強さ', () => {
    it('画面で選ぶのは3段階。古い id・知らない値は読み替える（既定はふつう）', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(normalizeLevel('easy')).toBe('easy');
        expect(normalizeLevel('strong')).toBe('strong');
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('expert')).toBe('strong');
        expect(normalizeLevel('practice')).toBe('easy');
        expect(normalizeLevel('見習い')).toBe('easy');
        expect(normalizeLevel(undefined)).toBe('normal');
        expect(normalizeLevel('???')).toBe('normal');
        expect(normalizeLevel(3)).toBe('normal');
    });

    it('強さの順：つよい＞ふつう＞やさしい（決まった種の試合で、勝ち数が多い）', () => {
        const a = runMatches({ games: 16, profiles: ['strong', 'normal'] });
        expect(a.wins[0], `つよい ${a.wins[0]} 対 ふつう ${a.wins[1]}`).toBeGreaterThan(a.wins[1]);
        const b = runMatches({ games: 16, profiles: ['normal', 'easy'] });
        expect(b.wins[0], `ふつう ${b.wins[0]} 対 やさしい ${b.wins[1]}`).toBeGreaterThan(b.wins[1]);
    });

    it('どの強さでも、最後まで進み、止まらない', () => {
        for (const profiles of [['normal', 'easy'], ['easy', 'easy'], ['strong', 'normal'], ['strong', 'strong'], ['random', 'random']]) {
            const r = runMatches({ games: 4, profiles });
            expect(r.long + r.stuck, profiles.join()).toBe(0);
            expect(r.finished).toBe(4);
        }
    });
});

describe('CPU の手', () => {
    it('出す手は必ず受け付けられる（どの強さでも、ブレイク・ファウルのあとの手球の置き場所も）。状態は選ぶだけでは変わらない', () => {
        const game = cpuGame(3);
        for (let i = 0; i < 60 && !game.isOver(); i++) {
            const seat = game.current;
            const level = CPU_LEVELS[i % 3];
            const before = snapshot(game);
            const command = chooseCpuCommand(game, seat, PROFILES[level]);
            expect(snapshot(game)).toBe(before);
            if (game.placement) expect(command.cue, `${i} 打目（${game.placement}）`).toBeTruthy();
            expect(game.applyCommand(seat, command), `${i} 打目 ${level}：${game.lastError}`).toBe(true);
        }
    });

    it('ブレイクはラックの先頭（1番）へ強く打つ。つよいは最大の強さ', () => {
        const game = cpuGame(5);
        const command = chooseCpuCommand(game, game.current, PROFILES.strong);
        expect(command.power).toBe(100);
        expect(command.cue).toEqual(HEAD_SPOT);
        game.applyCommand(game.current, command);
        expect(game.events.find(e => e.type === 'shot').first).toBe(1);
    });

    it('入れられる線があれば、ふつうは手球を最小のボールへ向け、ポケットへの道が空いている', () => {
        const game = cpuGame(9);
        game.state.breakShot = false;
        game.state.balls = Array.from({ length: 10 }, (_, id) => ({ id, x: 0, y: 0, out: true }));
        game.state.balls[0] = { id: 0, x: 80, y: 120, out: false };
        game.state.balls[2] = { id: 2, x: 40, y: 60, out: false };
        const lines = pocketLines(game.state.balls, game.state.balls[0], game.state.balls[2]);
        expect(lines.length).toBeGreaterThan(0);
        expect(lines[0].difficulty).toBeLessThanOrEqual(lines.at(-1).difficulty);
        expect(positionEase(game.state.balls, game.state.balls[0], 2)).toBeGreaterThan(0);
        const command = chooseCpuCommand(game, game.current, { ...PROFILES.normal, noise: 0, powerNoise: 0 });
        expect(game.applyCommand(game.current, command)).toBe(true);
        const e = game.events.at(-1);
        expect(e.first).toBe(2);
        expect(e.potted).toContain(2);
    });

    it('強さの見積もり：遠いほど、的球を深く切るほど、強く打つ', () => {
        expect(powerFor(50, 40, 1)).toBeLessThan(powerFor(150, 120, 1));
        expect(powerFor(80, 60, 1)).toBeLessThan(powerFor(80, 60, 0.5));
        expect(powerFor(10, 10, 1)).toBeGreaterThanOrEqual(1);
        expect(powerFor(400, 300, 0.2)).toBeLessThanOrEqual(100);
    });

    it('ぶれは、ゲームの乱数を使わない（同じ盤面からは同じ手）。CPU の手は記録の通りに再現できる', () => {
        const a = cpuGame(12);
        const b = cpuGame(12);
        for (let i = 0; i < 12 && !a.isOver(); i++) {
            runCpuStep(a, PROFILES.easy);
            runCpuStep(b, PROFILES.easy);
        }
        expect(snapshot(a)).toBe(snapshot(b));
        const copy = Game.replay(a.players, a.options, a.persist().commands);
        expect(JSON.stringify(copy.state)).toBe(JSON.stringify(a.state));
    });

    it('操作できる CPU の席は、人の席を飛ばして数える。終わったゲームでは打たない', () => {
        const human = new Game([{ name: 'h' }, { name: 'c', isCPU: true }], { seed: 2 });
        human.state.current = 1;
        expect(isCpuTurn(human)).toBe(true);
        expect(cpuSeat(human)).toBe(1);
        human.state.current = 0;
        expect(isCpuTurn(human)).toBe(false);
        expect(runCpuStep(human, PROFILES.normal)).toBe(false);
        const over = cpuGame(1);
        over.state.winner = 0;
        expect(cpuSeat(over)).toBe(null);
    });

    it('どのボールも落とせない盤面でも、ファウルせず最小のボールへ当てる（つよい）', () => {
        const game = cpuGame(4);
        game.state.breakShot = false;
        game.state.balls = Array.from({ length: 10 }, (_, id) => ({ id, x: 0, y: 0, out: true }));
        // 手球のすぐ前に最小のボール（壁際）。ポケットへの線がない
        game.state.balls[0] = { id: 0, x: 63.5, y: 150, out: false };
        game.state.balls[1] = { id: 1, x: 63.5, y: 100, out: false };
        game.state.balls[2] = { id: 2, x: 63.5, y: 60, out: false };
        game.state.balls[3] = { id: 3, x: 63.5 + 2 * R, y: 100, out: false };
        const command = chooseCpuCommand(game, game.current, PROFILES.strong);
        expect(game.applyCommand(game.current, command)).toBe(true);
        expect(lowestBall(game.state.balls)).toBeTruthy();
        expect(POCKETS.length).toBe(6);
    });
});
