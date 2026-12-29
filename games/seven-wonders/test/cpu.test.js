import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuRound, chooseCommand, scoreCandidates, normalizeLevel, LEVELS } from '../public/js/cpu-player.js';
import { setupGame, city, snapshot, players, id } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const cpus = n => players(n).map(p => ({ ...p, isCPU: true }));

describe('CPU', () => {
    it('CPU だけの試合が、3〜7 人・強さ・面を変えても最後まで進み、記録から再現できる', () => {
        const levels = ['easy', 'normal', 'strong'];
        for (let n = 3; n <= 7; n++) {
            for (let seed = 1; seed <= 3; seed++) {
                const game = new Game(cpus(n), { seed: seed * 13 + n, sides: ['A', 'B', 'random'][seed % 3] });
                let steps = 0;
                while (!game.isOver()) {
                    expect(runCpuRound(game, seat => levels[(seat + seed) % 3])).toBe(true);
                    if (++steps > 100) throw new Error('終わらない');
                }
                expect(snapshot(Game.replay(cpus(n), game.options, game.commands))).toBe(snapshot(game));
            }
        }
    });

    it('旧い強さの id を、やさしい・ふつう・つよいに読み替える', () => {
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy']);
        expect([undefined, null, 'ふしぎ', 'random'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal']);
    });

    it('やさしい < ふつう < つよい：固定シードの3人戦で、平均点がこの順になる', () => {
        const levels = ['easy', 'normal', 'strong'];
        const total = Object.fromEntries(levels.map(l => [l, 0]));
        const games = 12;
        for (let g = 0; g < games; g++) {
            const seatLevels = levels.map((_, i) => levels[(i + g) % 3]);
            const game = new Game(cpus(3), { seed: 9000 + g });
            let steps = 0;
            while (!game.isOver() && steps++ < 100) runCpuRound(game, seat => seatLevels[seat]);
            expect(game.isOver()).toBe(true);
            game.scores.forEach((s, seat) => { total[seatLevels[seat]] += s.total; });
        }
        expect(total.easy).toBeLessThan(total.normal * 0.7);
        expect(total.normal).toBeLessThan(total.strong);
    });

    it('ほかの人の手札をのぞかない（ビューが同じなら、隠れた手札が違っても同じ手）', () => {
        const cities = () => [city('giza'), city('rhodes'), city('alexandria')];
        const a = setupGame({ cities: cities(), hands: [['altar', 'barracks'], ['baths', 'theater'], ['stockade', 'tavern#4']] });
        const b = setupGame({ cities: cities(), hands: [['altar', 'barracks'], ['pawnshop#4', 'loom1'], ['press1', 'workshop']] });
        expect(JSON.stringify(createGameView(a, 0))).toBe(JSON.stringify(createGameView(b, 0)));
        Object.values(LEVELS).forEach(cfg => {
            expect(chooseCommand(createGameView(a, 0), cfg)).toEqual(chooseCommand(createGameView(b, 0), cfg));
        });
    });

    it('候補の手は、どれもルールで通る', () => {
        const game = new Game(cpus(5), { seed: 4 });
        for (let seat = 0; seat < 5; seat++) {
            scoreCandidates(createGameView(game, seat), LEVELS.strong).forEach(({ command }) => {
                expect(game.validate(seat, command), JSON.stringify(command)).toBeNull();
            });
        }
    });

    it('同じ記号の科学を 3 つ目にできるなら、見落としのない CPU はそれを高く見る', () => {
        const game = setupGame({
            cities: [city('giza', 'A', ['apothecary', 'dispensary#3', 'loom1', 'press1']), city('rhodes'), city('alexandria')],
            hands: [['lodge', 'pantheon'], ['altar', 'baths'], ['stockade', 'theater']], age: 3
        });
        game.cities[0].coins = 10;
        const best = chooseCommand(createGameView(game, 0), LEVELS.strong);
        expect(best).toMatchObject({ card: id('lodge'), action: 'build' });
    });
});

describe('人数ごとのつよい', () => {
    it.each([[3, 210, 0.5], [4, 160, 0.37]])('%i人：つよい1人は、ふつうに大きく勝ち越す（固定シード）', (count, games, least) => {
        const r = runMatches({ games, levels: ['strong', ...Array(count - 1).fill('normal')] });
        expect(r.stuck).toBe(0);
        expect(r.wins[0] / r.finished).toBeGreaterThan(least);
    });
});
