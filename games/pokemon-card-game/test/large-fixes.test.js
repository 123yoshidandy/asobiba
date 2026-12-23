import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { COMMAND_FIELDS } from '../server/src/game-definition.js';
import { minimalAnswer } from '../public/js/cpu-player.js';
import { paysExactly } from '../public/js/game.js';
import { C, arrange, startedGame } from './helpers.js';

const read = file => readFileSync(path.join(import.meta.dirname, '..', 'public', 'js', file), 'utf8');

describe('オンラインで受け付ける操作', () => {
    it('本体が操作から読む項目が、サーバーの一覧にすべてある', () => {
        const cases = [...read('game.js').matchAll(/^\s*case '(\w+)': accepted = (.*)$/gm)].filter(([, type]) => type !== 'proxy');
        expect(cases.length).toBeGreaterThan(10);
        for (const [, type, body] of cases) {
            const fields = new Set([...body.matchAll(/command\.(\w+)/g)].map(m => m[1]));
            expect(COMMAND_FIELDS, type).toHaveProperty(type);
            expect([...COMMAND_FIELDS[type]].sort(), type).toEqual(expect.arrayContaining([...fields].sort()));
        }
    });

    it('画面が送る操作の種類と項目が、サーバーの一覧にすべてある', () => {
        const sources = ['ui/game-screen.js', 'main.js', 'online-extras.js'].map(read).join('\n');
        const sent = [...sources.matchAll(/send\(\{ type: '(\w+)'([^}]*)\}/g)];
        expect(sent.length).toBeGreaterThan(8);
        for (const [, type, rest] of sent) {
            expect(COMMAND_FIELDS, type).toHaveProperty(type);
            for (const [, field] of rest.matchAll(/, (\w+)/g)) expect(COMMAND_FIELDS[type], type).toContain(field);
        }
    });
});

describe('にげるエネルギー', () => {
    // にげる2のポケモンに、基本（炎）・2個ぶん・基本（水）をつける
    function retreating(energies) {
        const game = startedGame(3);
        const player = game.players[game.current];
        game.turn = Math.max(game.turn, 3);
        arrange(game, player.id, { active: { id: C.charmander, energies }, bench: [C.charmander] });
        return { game, player };
    }

    it('1枚外しても足りる選び方は払いすぎとして扱う', () => {
        expect(paysExactly([1, 2, 1], [1], 2)).toBe(true);
        expect(paysExactly([1, 2, 1], [0, 2], 2)).toBe(true);
        expect(paysExactly([1, 2, 1], [0, 1], 2)).toBe(false);
        expect(paysExactly([1, 2, 1], [0], 2)).toBe(false);
    });

    it('2個ぶん1枚でも、基本2枚でも払える', () => {
        const { game, player } = retreating(['basic-fire-energy', 'S9-100', 'basic-water-energy']);
        game.retreatCost = () => 2;
        const retreat = () => game.applyCommand(player.id, { type: 'retreat', target: player.bench[0].id });
        expect(retreat()).toBe(true);
        expect(game.pendingPrompt.min).toBe(1);
        expect(game.pendingPrompt.max).toBe(2);
        expect(minimalAnswer(game.pendingPrompt)).toEqual([1]);
        expect(game.applyCommand(player.id, { type: 'answer', answer: [0, 1] })).toBe(false);
        expect(game.applyCommand(player.id, { type: 'answer', answer: [1] })).toBe(true);
        expect(player.discard).toHaveLength(1);
    });
});

describe('マリガンと同時の決着', () => {
    it('追加で引けるのは、相手が自分より多く引き直した回数まで（版のない記録は、相手の回数まで）', () => {
        const options = (rules) => {
            const game = startedGame(3);
            game.rules = rules;
            game.players[0].mulligans = 2;
            game.players[1].mulligans = 1;
            game.promptMulliganDraws();
            game.effectQueue.shift()();
            return [game.pendingPrompt.player.id, game.pendingPrompt.options.length - 1];
        };
        expect(options(2)).toEqual([1, 1]);
        expect(options(1)).toEqual([0, 1]);
    });

    it('両者が同時に満たしたら、条件の多い側の勝ち（版のない記録は引き分け）', () => {
        const winner = (rules) => {
            const game = startedGame(3);
            game.rules = rules;
            const [a, b] = game.players;
            a.prizes = [];
            b.prizes = [];
            b.active = null;
            b.bench = [];
            expect(game.checkWinner()).toBe(true);
            return game.winner;
        };
        expect(winner(2)).toBe(0);
        expect(winner(1)).toBe('draw');
    });
});
