import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { chooseCpuCommand, runCpuStep } from '../public/js/cpu-player.js';

// 対局の途中の各局面で visit を呼ぶ
function eachPosition(count, seed, visit) {
    const game = new Game(Array.from({ length: count }, (_, i) => ({ name: `P${i}`, isCPU: true })), { seed });
    for (let step = 0; step < 3000 && !game.isOver(); step++) {
        const seat = game.actors()[0];
        visit(game, seat);
        runCpuStep(game, seat, 'strong');
    }
}

describe('CPU は見えない情報を使わない', () => {
    it('味方の席は、ほかの席の役目を入れ替えても、同じ手を選ぶ', () => {
        let checked = 0;
        for (const count of [5, 7, 10]) {
            for (let seed = 1; seed <= 5; seed++) {
                eachPosition(count, seed, (game, seat) => {
                    if (game.spy[seat]) return;
                    const roles = game.spy;
                    const command = chooseCpuCommand(game, seat, 'strong');
                    const others = roles.map((_, i) => i).filter(i => i !== seat);
                    game.spy = [...roles];
                    others.forEach((s, i) => { game.spy[s] = roles[others[(i + 1) % others.length]]; });
                    expect(chooseCpuCommand(game, seat, 'strong')).toEqual(command);
                    game.spy = roles;
                    checked++;
                });
            }
        }
        expect(checked).toBeGreaterThan(100);
    });

    it('まだ明かされていない、ほかの席の投票と任務の札を変えても、同じ手を選ぶ', () => {
        let checked = 0;
        for (const count of [5, 7, 10]) {
            for (let seed = 1; seed <= 5; seed++) {
                eachPosition(count, seed, (game, seat) => {
                    const { votes, plays } = game;
                    const command = chooseCpuCommand(game, seat, 'strong');
                    game.votes = votes.map((v, i) => (v === null || i === seat ? v : !v));
                    game.plays = Object.fromEntries(Object.entries(plays).map(([s, v]) => [s, Number(s) === seat ? v : !v]));
                    expect(chooseCpuCommand(game, seat, 'strong')).toEqual(command);
                    game.votes = votes;
                    game.plays = plays;
                    checked++;
                });
            }
        }
        expect(checked).toBeGreaterThan(100);
    });
});
