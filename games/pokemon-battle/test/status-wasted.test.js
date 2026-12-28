import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { bestAction, cpuTeam } from '../public/js/cpu-player.js';
import { RULES_VERSION, SPECIES } from '../public/js/data.js';

// 席0のゲンガー（おにび）が、こんじょうのカイリキーに届く盤面
function facing() {
    const game = new Game([{ name: 'a' }, { name: 'b' }], { seed: 1, rules: RULES_VERSION, first: 0, map: 0 });
    const team = (first) => [first, ...cpuTeam(1, 0, 'normal', RULES_VERSION).map(t => t.id).filter(id => id !== first)]
        .slice(0, 6).map(id => ({ id, moves: [...SPECIES[id].set], rules: [] }));
    game.applyCommand(0, { type: 'team', team: team('gengar') });
    game.applyCommand(1, { type: 'team', team: team('machamp') });
    game.sides[0].units[0].moves = ['willowisp'];
    game.sides[0].units.slice(1).forEach(u => { u.acted = true; });
    game.sides[1].units.slice(1).forEach(u => { u.fainted = true; });
    Object.assign(game.sides[0].units[0], { x: 3, y: 6 });
    Object.assign(game.sides[1].units[0], { x: 3, y: 5 });
    return game;
}

describe('つよい CPU と状態異常', () => {
    it('こんじょうの相手には、おにびを使わない', () => {
        const command = bestAction(facing(), 0);
        expect(command.target).toBeNull();
    });
});
