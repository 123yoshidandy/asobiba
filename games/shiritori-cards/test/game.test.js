import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import Game, { LETTERS, CARD_COUNTS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { candidates, runCpuStep, cpuNext, PROFILES, normalizeLevel, CPU_OPTIONS } from '../public/js/cpu-player.js';
import { WORDS } from '../public/js/words.js';
import { headOf, tailOf, toHiragana } from '../public/js/kana.js';
import definition from '../server/src/game-definition.js';
import { runMatches, playMatch } from '../scripts/cpu-match.mjs';

const people = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}` }));
const rigged = (field, hand) => {
    const game = new Game(people(2), { seed: 1 });
    game.field = field;
    game.hands = [[...hand], ['い', 'う']];
    return game;
};
const say = (game, seat, word) => game.applyCommand(seat, { type: 'say', word, field: game.fieldId });

describe('言葉の一覧', () => {
    it('3000語以上で、重なりがなく、ひらがなと「ー」だけ', () => {
        expect(WORDS.length).toBeGreaterThanOrEqual(3000);
        expect(new Set(WORDS).size).toBe(WORDS.length);
        expect(WORDS.filter((w) => !/^[ぁ-ゖー]+$/.test(w))).toEqual([]);
    });

    it('どの札の字にも、始まる言葉がある', () => {
        const heads = new Set(WORDS.filter((w) => w.length >= 3).map(headOf));
        expect(LETTERS.filter((ch) => !heads.has(ch))).toEqual([]);
        expect(Object.values(CARD_COUNTS).every((n) => n >= 1)).toBe(true);
    });

    it('濁点・小さい字・長音の扱い', () => {
        expect(headOf('がっこう')).toBe('か');
        expect(tailOf('でんしゃ')).toBe('や');
        expect(tailOf('こーひー')).toBe('ひ');
        expect(toHiragana(' リンゴ ')).toBe('りんご');
    });
});

describe('決まり', () => {
    it('場の字で始まり手札の字で終わる言葉を出すと、札が場に移る', () => {
        const game = rigged('す', ['か', 'く']);
        expect(say(game, 0, 'スイカ')).toBe(true);
        expect(game.hands[0]).toEqual(['く']);
        expect(game.field).toBe('か');
        expect(game.used).toEqual(['すいか']);
    });

    it('短い・始めが違う・札がない・一覧にない・出た言葉は、理由を出して断る', () => {
        const game = rigged('す', ['か', 'し']);
        const before = game.commands.length;
        for (const word of ['すし', 'いるか', 'すずめ', 'すぺぺぺか', 'all', '寿司']) {
            expect(say(game, 0, word)).toBe(false);
            expect(game.lastError).toBeTruthy();
        }
        game.used.push('すいか');
        expect(say(game, 0, 'すいか')).toBe(false);
        expect(game.commands.length).toBe(before);
    });

    it('場が替わったあとに届いた言葉は断る', () => {
        const game = rigged('す', ['か']);
        const field = game.fieldId;
        game.hands[1] = ['め'];
        expect(game.applyCommand(1, { type: 'say', word: 'すずめ', field })).toBe(true);
        expect(game.applyCommand(0, { type: 'say', word: 'すいか', field })).toBe(false);
    });

    it('全員がむりなら場の字が替わり、続けて替わると終わる', () => {
        const game = new Game(people(2), { seed: 3 });
        const first = game.fieldId;
        for (const seat of [0, 1]) game.applyCommand(seat, { type: 'pass', field: first });
        expect(game.fieldId).toBe(first + 1);
        expect(game.passed).toEqual([false, false]);
        for (let i = 0; i < 100 && !game.isOver(); i++) {
            const field = game.fieldId;
            for (const seat of [0, 1]) game.applyCommand(seat, { type: 'pass', field });
        }
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0, 1]);
    });

    it('交換は手札を1枚増やし、場の字ごとに1回', () => {
        const game = new Game(people(2), { seed: 3 });
        expect(game.applyCommand(0, { type: 'swap', field: game.fieldId })).toBe(true);
        expect(game.hands[0]).toHaveLength(6);
        expect(game.applyCommand(0, { type: 'swap', field: game.fieldId })).toBe(false);
    });

    it('CPU だけの対局は、どの強さ・人数・手札でも終わり、記録から再現できる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            for (const [count, handSize] of [[2, 5], [6, 7]]) {
                const game = playMatch({ levels: Array(count).fill(level), seed: count, handSize });
                expect(game.isOver()).toBe(true);
                const { players, options, commands } = game.persist();
                const again = Game.replay(players, options, commands);
                expect(again.hands).toEqual(game.hands);
                expect(again.winners).toEqual(game.winners);
            }
        }
    });

    it('ほかの人の手札と山の並びは、ビューに出ない', () => {
        const game = new Game(people(3), { seed: 3 });
        const other = new Game(people(3), { seed: 3 });
        other.hands[1] = ['あ', 'あ', 'あ', 'あ', 'あ'];
        other.deck.reverse();
        expect(createGameView(other, 0)).toEqual(createGameView(game, 0));
        expect(createGameView(game, null).hand).toEqual([]);
        expect(JSON.stringify(createGameView(game, 0))).not.toMatch(/seed|since/);
    });
});

describe('CPU', () => {
    it('手札の字で終わる、今言える言葉だけを出す', () => {
        const game = new Game(people(2), { seed: 5 });
        for (const word of candidates(game, 0)) expect(game.reasonFor(0, word)).toBeNull();
        const next = cpuNext(Object.assign(game, { players: game.players.map((p) => ({ ...p, isCPU: true })) }), PROFILES.strong);
        expect(runCpuStep(game, next.seat, PROFILES.strong)).toBe(true);
    });

    it('画面で選べる強さが、そのまま CPU に渡る', () => {
        for (const { value } of CPU_OPTIONS) {
            expect(normalizeLevel(value)).toBe(value);
            const settings = definition.settings.validate({ cpuLevel: value }, definition.settings.defaults());
            expect(definition.create({ players: people(2), settings, random: () => 0.5 }).options.cpuLevel).toBe(value);
        }
    });

    it('強いほど勝つ', () => {
        for (const [a, b] of [['strong', 'normal'], ['normal', 'easy']]) {
            const result = runMatches({ games: 40, a, b });
            expect(result.stuck).toBe(0);
            expect(result.win).toBeGreaterThanOrEqual(0.6);
        }
    });
});

describe('オンラインの CPU', () => {
    it('期限を過ぎてから届いたメッセージで、CPU が打つ', async () => {
        const server = createTestServer(definition, { seed: 4 });
        const clients = await server.createRoom(['a', 'b']);
        await clients[0].send('addCpu');
        await clients[0].send('start');
        const view = () => clients[0].last('state').view;
        server.clock.now += 120_000;
        await clients[0].send('ping', { version: clients[0].last('state').version });
        expect(view().last?.seat ?? 2).toBe(2);
        expect(view().logCount).toBeGreaterThan(0);
    });
});
