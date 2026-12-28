import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { suggest, normalizeLevel, CPU_OPTIONS, PROFILES } from '../public/js/cpu-player.js';
import { hasFeature, question, QUESTIONS, FACE_COUNT } from '../public/js/faces.js';
import definition from '../server/src/game-definition.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const people = [{ name: 'a' }, { name: 'b' }];
const playAll = (game) => {
    for (let i = 0; i < 200 && !game.isOver(); i++) expect(game.applyCommand(game.turn, suggest(game, game.turn))).toBe(true);
    return game;
};

describe('決まり', () => {
    it('24人の顔は、どれも2か所以上違う', () => {
        const { faces } = new Game(people, { seed: 4 });
        expect(faces).toHaveLength(FACE_COUNT);
        const key = (f) => [f.color, f.style, f.hat, f.glasses, f.shirt, f.item];
        faces.forEach((a, i) => faces.slice(i + 1).forEach(b => expect(key(a).filter((v, k) => v !== key(b)[k]).length).toBeGreaterThanOrEqual(2)));
    });

    it('肌の色や性別は、質問にしない', () => {
        expect(QUESTIONS.some(q => q.attr === 'skin' || /男|女|肌/.test(q.text))).toBe(false);
    });

    it('質問の答えは相手の顔のとおりで、合わない顔は候補から外れる', () => {
        const game = new Game(people, { seed: 5 });
        const seat = game.turn;
        expect(game.applyCommand(seat, { type: 'ask', q: 'glasses' })).toBe(true);
        const yes = hasFeature(game.faces[game.secrets[1 - seat]], 'glasses');
        expect(game.asked[seat]).toEqual([{ q: 'glasses', yes }]);
        expect(game.candidates(seat).every(i => hasFeature(game.faces[i], 'glasses') === yes)).toBe(true);
        expect(question('nothing')).toBeNull();
    });

    it('先に始めた人が当てたら、相手も1回だけ言い当てられて、当たれば引き分け', () => {
        const game = new Game(people, { seed: 6 });
        const first = game.turn;
        game.applyCommand(first, { type: 'guess', face: game.secrets[1 - first] });
        expect(game.isOver()).toBe(false);
        expect(game.applyCommand(1 - first, { type: 'ask', q: 'hat' })).toBe(false);
        game.applyCommand(1 - first, { type: 'guess', face: game.secrets[first] });
        expect(game.winner).toBe('draw');
    });

    it('外れたら、その顔を伏せて番が移る', () => {
        const game = new Game(people, { seed: 7 });
        const seat = game.turn;
        const wrong = game.candidates(seat).find(i => i !== game.secrets[1 - seat]);
        game.applyCommand(seat, { type: 'guess', face: wrong });
        expect(game.turn).toBe(1 - seat);
        expect(game.candidates(seat)).not.toContain(wrong);
    });

    it('ヒントの手だけで最後まで進み、記録からの再現ができる', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const game = playAll(new Game(people, { seed }));
            expect(game.isOver()).toBe(true);
            const { players, options, commands } = game.persist();
            expect(Game.replay(players, options, commands).winner).toBe(game.winner);
        }
    });

    it('相手の顔だけが違う卓では、ビューに差がない', () => {
        const game = new Game(people, { seed: 8 });
        game.applyCommand(game.turn, { type: 'ask', q: 'hat' });
        game.applyCommand(game.turn, { type: 'ask', q: 'red' });
        for (const seat of [0, 1, null]) {
            const hidden = seat === null ? [0, 1] : [1 - seat];
            const other = Game.replay(game.persist().players, game.options, game.commands);
            hidden.forEach(s => { other.secrets[s] = other.candidates(1 - s).find(i => i !== other.secrets[s]) ?? other.secrets[s]; });
            expect(createGameView(other, seat)).toEqual(createGameView(game, seat));
        }
        expect(JSON.stringify(createGameView(game, 0))).not.toContain('seed');
        expect(createGameView(game, null).mine).toBeNull();
        expect(createGameView(game, 0).secrets).toBeNull();
    });
});

describe('CPU', () => {
    it('画面で選べる強さが、そのまま CPU に渡る', () => {
        for (const { value } of CPU_OPTIONS) {
            expect(normalizeLevel(value)).toBe(value);
            expect(PROFILES[value]).toBeTruthy();
            const settings = definition.settings.validate({ cpuLevel: value }, definition.settings.defaults());
            const game = definition.create({ players: people, settings, random: () => 0.5 });
            expect(game.options.cpuLevel).toBe(value);
        }
    });

    it('つよい・ふつう・やさしいの順に勝つ', () => {
        const strong = runMatches({ games: 600, a: 'strong', b: 'normal' });
        const normal = runMatches({ games: 600, a: 'normal', b: 'easy' });
        // 40000局で測った 64.4%・82.2% から、600局の誤差の幅（約4%）を引いた所を下限にする
        expect(strong.winsA + strong.draws / 2).toBeGreaterThan(600 * 0.6);
        expect(normal.winsA + normal.draws / 2).toBeGreaterThan(600 * 0.78);
        expect(strong.stuck + normal.stuck).toBe(0);
    });
});
