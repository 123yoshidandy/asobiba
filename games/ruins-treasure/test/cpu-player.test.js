import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { chooseCpuCommand, runCpuStep, cpuActors, normalizeLevel, bustRisk, unseen, decideStrong, PROFILES } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { players, makeGame, snapshot, hazard, treasure } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

describe('CPU', () => {
    it.each([3, 4, 5, 6])('全員 CPU の%i人戦が、どの強さでも最後まで進み、記録から再現できる', (n) => {
        for (const profile of Object.values(PROFILES)) {
            for (let seed = 1; seed <= 10; seed++) {
                const game = new Game(players(n, true), { seed });
                for (let i = 0; i < 3000 && !game.isOver(); i++) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    it('山札の並びや、ほかの人が先に決めた中身で、手を変えない（のぞかない）', () => {
        const a = makeGame(4, 7);
        const b = makeGame(4, 7);
        b.deck.reverse();
        a.applyCommand(1, { type: 'choose', go: true });
        b.applyCommand(1, { type: 'choose', go: false });
        for (const profile of Object.values(PROFILES)) {
            expect(chooseCpuCommand(a, 0, profile)).toEqual(chooseCpuCommand(b, 0, profile));
        }
    });

    it('残りの札と危ない割合を、見えている札から数える', () => {
        const game = makeGame(3);
        game.path = [hazard('rock'), treasure(5)];
        game.removed = ['bat'];
        const view = createGameView(game, 0);
        expect(unseen(view)).toHaveLength(30 - 3);
        expect(bustRisk(view)).toBeCloseTo(2 / 27);
    });

    it('最後の探検でひとり残り、戻れば同点の1位になるときは、戻る', () => {
        const game = makeGame(3);
        game.round = game.rounds;
        game.path = [treasure(5)];
        game.pool = 0;
        game.players[0].held = 4;
        game.players[0].saved = 6;
        game.players[1].saved = 10;
        game.players[1].inside = false;
        game.players[2].inside = false;
        expect(decideStrong(createGameView(game, 0))).toBe(false);
    });

    it('古い名前は3段階に読み替え、知らない名前はふつうにする', () => {
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('random')).toBe('normal');
    });

    it('つよいは、ふつうに勝ち越し、ふつうは、やさしいに勝ち越す（4人）', () => {
        const a = runMatches({ games: 600, profiles: ['strong', 'normal', 'normal', 'normal'] });
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.33);
        const b = runMatches({ games: 300, profiles: ['normal', 'easy', 'easy', 'easy'] });
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.5);
    });
});
