import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, chooseCommand, normalizeLevel, LEVEL_IDS, LEVELS } from '../public/js/cpu-player.js';
import { gameAt, resolveWith, snapshot, players } from './helpers.js';

const cpus = n => players(n).map(p => ({ ...p, isCPU: true }));

describe('CPU', () => {
    it('CPU だけの試合が、2〜6 人・強さを変えても最後まで進み、記録から再現できる', () => {
        const levels = ['easy', 'normal', 'strong'];
        for (let n = 2; n <= 6; n++) {
            for (let seed = 1; seed <= 6; seed++) {
                const game = new Game(cpus(n), { seed: seed * 23 + n });
                let steps = 0;
                while (!game.isOver()) {
                    expect(runCpuStep(game, seat => levels[(seat + seed) % 3])).toBe(true);
                    if (++steps > 20000) throw new Error('終わらない');
                }
                expect(snapshot(Game.replay(cpus(n), game.options, game.commands))).toBe(snapshot(game));
            }
        }
    });

    it('山札の並び（見えない情報）が違っても、ビューが同じなら同じ手', () => {
        const a = gameAt(3, 0, { seed: 4 });
        const b = gameAt(3, 0, { seed: 4 });
        b.deck.reverse();
        expect(JSON.stringify(createGameView(a, 0))).toBe(JSON.stringify(createGameView(b, 0)));
        Object.values(LEVELS).forEach(cfg => expect(chooseCommand(createGameView(a, 0), cfg)).toEqual(chooseCommand(createGameView(b, 0), cfg)));
    });

    it('20 勝利点に届くカードは買う', () => {
        const g = gameAt(3, 0, { setup: g2 => { g2.tokyo.city = 1; g2.players[0].vp = 17; g2.players[0].energy = 6; g2.market[0] = 'apartmentBuilding'; } });
        resolveWith(g, ['1', '2', '3', '1', '2', '3']);
        expect(chooseCommand(createGameView(g, 0), LEVELS.normal)).toEqual({ type: 'buy', card: 'apartmentBuilding' });
    });

    it('攻撃のあとの体力が少なければ、東京を明け渡す', () => {
        const g = gameAt(3, 0, { setup: g2 => { g2.tokyo.city = 1; g2.players[1].health = 6; } });
        resolveWith(g, ['claw', 'claw', 'claw', '1', '2', '3']);
        expect(g.decision).toMatchObject({ seat: 1, kind: 'yield' });
        expect(chooseCommand(createGameView(g, 1), LEVELS.hint)).toEqual({ type: 'yield', yes: true });
    });

    it('体力が多ければ、東京に残る', () => {
        const g = gameAt(3, 0, { setup: g2 => { g2.tokyo.city = 1; } });
        resolveWith(g, ['claw', '1', '2', '3', '1', '2']);
        expect(chooseCommand(createGameView(g, 1), LEVELS.hint)).toEqual({ type: 'yield', yes: false });
    });

    it('強さは3段階で、古い名前は読み替える', () => {
        expect(LEVEL_IDS).toEqual(['easy', 'normal', 'strong']);
        ['easy', 'practice', 'novice', '見習い'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        ['normal', 'random', 'unknown', undefined, null].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
        ['strong', 'hard', 'expert', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
    });

    it('強さの順：つよい > ふつう > やさしい（2人で席を入れ替え、決まったシードで）', () => {
        const winRate = (a, b, games) => {
            let wins = 0;
            for (let g = 0; g < games; g++) {
                const seatLevels = g % 2 === 0 ? [a, b] : [b, a];
                const game = new Game(seatLevels.map((l, i) => ({ name: `${l}${i}`, isCPU: true })), { seed: 7000 + g });
                let steps = 0;
                while (!game.isOver() && steps++ < 20000) expect(runCpuStep(game, seat => seatLevels[seat])).toBe(true);
                if (seatLevels[game.winner] === a) wins++;
            }
            return wins / games;
        };
        expect(winRate('strong', 'normal', 200)).toBeGreaterThan(0.6);
        expect(winRate('normal', 'easy', 100)).toBeGreaterThan(0.7);
    });

    it('4人でも、つよい1人がふつう3人より多く勝つ（席を回し、決まったシードで80試合。均等なら25%）', () => {
        const levels = ['strong', 'normal', 'normal', 'normal'];
        let wins = 0;
        for (let g = 0; g < 80; g++) {
            const seatLevels = levels.map((_, i) => levels[(i + g) % 4]);
            const game = new Game(seatLevels.map((l, i) => ({ name: `${l}${i}`, isCPU: true })), { seed: 7000 + g });
            let steps = 0;
            while (!game.isOver() && steps++ < 20000) expect(runCpuStep(game, seat => seatLevels[seat])).toBe(true);
            if (game.winner !== null && seatLevels[game.winner] === 'strong') wins++;
        }
        expect(wins / 80).toBeGreaterThan(0.35);
    });
});
