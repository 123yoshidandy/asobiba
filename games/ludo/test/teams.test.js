import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { createState, legalMoves, capturesAt, hasWon, GOAL } from '../public/js/rules.js';

const players = Array.from({ length: 4 }, (_, i) => ({ name: `P${i}`, isCPU: true }));

describe('チーム戦', () => {
    it('味方の駒は取らない。自分が上がったら味方の駒を動かし、組の8つで勝ち', () => {
        const state = createState({ n: 4, first: 0, teams: true });
        state.pieces[2][0] = 5 + 26; // 席0の p=5 と同じ外周ではない
        state.pieces[2][0] = (5 + 26) % 52; // 黄の p=31 は赤の p=5 と同じマス
        expect(capturesAt(state, 0, 5)).toEqual([]);
        expect(capturesAt({ ...state, teams: false }, 0, 5)).toHaveLength(1);
        state.pieces[0] = [GOAL, GOAL, GOAL, GOAL];
        expect(legalMoves(state, 0, 2).map(m => m.owner)).toEqual([2]);
        expect(hasWon(state, 0)).toBe(false);
        state.pieces[2] = [GOAL, GOAL, GOAL, GOAL];
        expect(hasWon(state, 0)).toBe(true);
    });

    it('CPU どうしで終局まで進み、記録から同じ対局になる', () => {
        const game = new Game(players, { seed: 7, teams: true });
        for (let i = 0; i < 20000 && !game.isOver(); i++) expect(runCpuStep(game, PROFILES.normal)).toBe(true);
        expect(game.winners).toHaveLength(2);
        const saved = game.persist();
        const back = Game.replay(saved.players, saved.options, saved.commands);
        expect(createGameView(back, 0)).toEqual(createGameView(game, 0));
    });

    it('4人でないときと、設定のないときは個人戦', () => {
        expect(new Game(players.slice(0, 3), { seed: 1, teams: true }).options.teams).toBeUndefined();
        expect(new Game(players, { seed: 1 }).options.teams).toBeUndefined();
    });

    it('部屋：チーム戦は4人そろわないと始められない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('setSettings', { settings: { teams: true } });
        await a.send('start');
        expect(a.last('error').message).toContain('4人');
        await a.send('addCpu');
        await a.send('addCpu');
        await a.send('start');
        expect(b.last('state').view.options.teams).toBe(true);
    });
});
