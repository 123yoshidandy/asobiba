import { describe, it, expect } from 'vitest';
import Game, { KINDS } from '../public/js/game.js';
import { suggest, normalizeLevel, decide, CPU_OPTIONS, PROFILES } from '../public/js/cpu-player.js';
import { runDrag, encodePath, decodePath, LIMIT } from '../public/js/physics.js';
import definition from '../server/src/game-definition.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const people = [{ name: 'a' }, { name: 'b' }];
const piece = (id, x, y, z = id) => ({ id, kind: 'fu', x, y, z, turn: 0, out: false });
const pull = (from, to, step) => encodePath(Array.from({ length: Math.ceil((to - from) / step) }, (_, i) => [Math.min(to, from + step * (i + 1)), 160]));
const playAll = (game) => {
    for (let i = 0; i < 400 && !game.isOver(); i++) expect(game.applyCommand(game.turn, suggest(game, game.turn))).toBe(true);
    return game;
};

describe('物理', () => {
    it('道すじは、差の形にして戻せる', () => {
        const points = [[10, 20], [13, 20], [13, 18]];
        expect(decodePath(encodePath(points))).toEqual(points);
    });

    it('重なっていない駒は動かず、盤の外へ出せば取れる', () => {
        const drag = runDrag([piece(0, 160, 160), piece(1, 160, 60)], 0, pull(160, 330, 3));
        expect(drag.status).toBe('taken');
        expect(drag.max).toBe(0);
    });

    it('下の駒を引くと、上に乗った駒が運ばれて崩れる', () => {
        const drag = runDrag([piece(0, 160, 160), piece(1, 165, 160)], 0, pull(160, 330, 3));
        expect(drag.status).toBe('fail');
        expect(drag.max).toBeGreaterThan(LIMIT);
        expect(drag.shaken).toContain(1);
    });

    it('上の駒は、そっと引けば取れて、乱暴に引くと崩れる', () => {
        const pieces = [piece(0, 150, 160), piece(1, 170, 160)];
        expect(runDrag(pieces, 1, pull(170, 330, 2)).status).toBe('taken');
        expect(runDrag(pieces, 1, pull(170, 330, 40)).status).toBe('fail');
    });

    it('同じ操作なら、同じ結果になる', () => {
        const run = () => {
            const game = new Game(people, { seed: 11 });
            for (let i = 0; i < 20; i++) game.applyCommand(game.turn, decide(game, 'easy'));
            return game.pieces;
        };
        expect(run()).toEqual(run());
    });
});

describe('決まり', () => {
    it('取れたら続けて引き、崩れたら次の人の番', () => {
        const game = new Game(people, { seed: 2 });
        const command = suggest(game, 0);
        game.applyCommand(0, command);
        expect(game.last.status).toBe('taken');
        expect(game.turn).toBe(0);
        expect(game.scores[0]).toBe(KINDS[game.pieces[command.piece].kind].point);
        expect(game.applyCommand(0, command)).toBe(false);
        const next = game.pieces.find(p => !p.out);
        game.applyCommand(0, { type: 'drag', piece: next.id, path: [Math.round(next.x), Math.round(next.y)] });
        expect(game.turn).toBe(1);
    });

    it('おかしな道すじは断る', () => {
        const game = new Game(people, { seed: 2 });
        for (const path of [[], [1], [1, 'a'], [9999, 0], Array(700).fill(0)]) {
            expect(game.applyCommand(0, { type: 'drag', piece: 0, path })).toBe(false);
        }
    });

    it('ヒントの手だけで最後まで進み、記録からの再現ができる', () => {
        for (let seed = 1; seed <= 5; seed++) {
            const game = playAll(new Game(people, { seed }));
            expect(game.isOver()).toBe(true);
            const { players, options, commands } = game.persist();
            const again = Game.replay(players, options, commands);
            expect(again.pieces).toEqual(game.pieces);
            expect(again.scores).toEqual(game.scores);
        }
    });
});

describe('CPU', () => {
    it('画面で選べる強さが、そのまま CPU に渡る', () => {
        for (const { value } of CPU_OPTIONS) {
            expect(normalizeLevel(value)).toBe(value);
            expect(PROFILES[value]).toBeTruthy();
            const settings = definition.settings.validate({ cpuLevel: value }, definition.settings.defaults());
            expect(definition.create({ players: people, settings, random: () => 0.5 }).options.cpuLevel).toBe(value);
        }
        const game = new Game(people, { seed: 3 });
        expect(decide(game, 'easy')).not.toEqual(decide(game, 'strong'));
    });

    it('つよい・ふつう・やさしいの順に勝つ', () => {
        const strong = runMatches({ games: 16, a: 'strong', b: 'normal' });
        const normal = runMatches({ games: 16, a: 'normal', b: 'easy' });
        expect(strong.a).toBeGreaterThan(strong.b);
        expect(normal.a).toBeGreaterThan(normal.b);
        expect(strong.stuck + normal.stuck).toBe(0);
    });
});
