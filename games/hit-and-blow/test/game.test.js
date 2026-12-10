import { describe, it, expect } from 'vitest';
import Game, { LEVELS, allCodes, codeError, configOf, fitsHistory, normalizeLevel, randomCode, score } from '../public/js/game.js';
import { createRandom } from '../public/js/random.js';

const players1 = [{ name: 'あお' }];
const players2 = [{ name: 'あお' }, { name: 'みどり' }];

describe('ヒットとブロー', () => {
    it('位置も色も合えばヒット、色だけ合えばブロー', () => {
        expect(score([0, 1, 2, 3], [0, 1, 2, 3])).toEqual({ hit: 4, blow: 0 });
        expect(score([0, 1, 2, 3], [3, 2, 1, 0])).toEqual({ hit: 0, blow: 4 });
        expect(score([0, 1, 2, 3], [0, 2, 4, 1])).toEqual({ hit: 1, blow: 2 });
        expect(score([0, 1, 2, 3], [4, 4, 4, 4])).toEqual({ hit: 0, blow: 0 });
    });

    it('同じ色が重なるときは、答えにある数までしかブローに数えない', () => {
        expect(score([0, 0, 1, 2], [0, 1, 1, 1])).toEqual({ hit: 2, blow: 0 });
        expect(score([0, 0, 1, 2], [1, 1, 0, 3])).toEqual({ hit: 0, blow: 2 });
        expect(score([0, 1, 1, 2], [1, 1, 1, 1])).toEqual({ hit: 2, blow: 0 });
        expect(score([0, 0, 0, 1], [1, 0, 0, 0])).toEqual({ hit: 2, blow: 2 });
    });

    it('ヒットとブローは、答えと予想を入れ替えても同じ数になる', () => {
        const random = createRandom(7);
        const config = configOf('hard');
        for (let i = 0; i < 200; i++) {
            const a = randomCode(config, random);
            const b = randomCode(config, random);
            expect(score(a, b)).toEqual(score(b, a));
        }
    });
});

describe('難しさ', () => {
    it('3段階で、古い値や知らない値はふつうにする', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'hard']);
        expect(normalizeLevel('expert')).toBe('normal');
        expect(normalizeLevel(undefined)).toBe('normal');
        expect(normalizeLevel('hard')).toBe('hard');
    });

    it('かんたんは同じ色を重ねられず、並びの数が増えていく', () => {
        expect(configOf('easy').repeat).toBe(false);
        const sizes = ['easy', 'normal', 'hard'].map(level => allCodes(configOf(level)).length);
        expect(sizes).toEqual([120, 1296, 16807]);
    });

    it('並びの正しさを確かめる', () => {
        const easy = configOf('easy');
        expect(codeError([0, 1, 2, 3], easy)).toBeNull();
        expect(codeError([0, 0, 1, 2], easy)).toMatch('同じ色');
        expect(codeError([0, 1, 2], easy)).toMatch('4個');
        expect(codeError([0, 1, 2, 9], easy)).toMatch('色');
        expect(codeError([0, 1, 2, 1.5], easy)).toMatch('色');
        expect(codeError('0123', easy)).toMatch('4個');
    });

    it('作る並びは、いつも設定どおり', () => {
        const random = createRandom(3);
        for (const level of Object.keys(LEVELS)) {
            for (let i = 0; i < 100; i++) expect(codeError(randomCode(configOf(level), random), configOf(level))).toBeNull();
        }
    });
});

describe('1人用', () => {
    it('当てたら勝ち。回数を結果に残す', () => {
        const game = new Game(players1, { level: 'normal', seed: 5 });
        expect(game.mode).toBe('solo');
        expect(game.current).toBe(0);
        const secret = game.leg.secret;
        const wrong = secret.map(color => (color + 1) % game.config.colors);
        expect(game.applyCommand(0, { type: 'guess', code: wrong })).toBe(true);
        expect(game.applyCommand(0, { type: 'guess', code: secret })).toBe(true);
        expect(game.isOver).toBe(true);
        expect(game.result).toEqual({ winners: [0], tries: [2] });
    });

    it('回数を使い切ったら負け', () => {
        const game = new Game(players1, { level: 'easy', seed: 9 });
        const secret = game.leg.secret;
        const wrong = [0, 1, 2, 3, 4].filter(c => c !== secret[0]).slice(0, 4);
        const guess = secret.every((c, i) => c === wrong[i]) ? [...wrong].reverse() : wrong;
        for (let i = 0; i < configOf('easy').tries; i++) expect(game.applyCommand(0, { type: 'guess', code: guess })).toBe(true);
        expect(game.isOver).toBe(true);
        expect(game.result.winners).toEqual([]);
    });

    it('正しくない並びは断り、記録に入れない', () => {
        const game = new Game(players1, { level: 'easy', seed: 1 });
        expect(game.applyCommand(0, { type: 'guess', code: [0, 0, 1, 2] })).toBe(false);
        expect(game.lastError).toMatch('同じ色');
        expect(game.applyCommand(0, { type: 'setCode', code: [0, 1, 2, 3] })).toBe(false);
        expect(game.commands).toEqual([]);
    });

    it('同じシードなら同じ答え', () => {
        const a = new Game(players1, { level: 'hard', seed: 123 });
        const b = new Game(players1, { level: 'hard', seed: 123 });
        const c = new Game(players1, { level: 'hard', seed: 124 });
        expect(a.leg.secret).toEqual(b.leg.secret);
        expect(a.leg.secret).not.toEqual(c.leg.secret);
    });
});

describe('2人対戦', () => {
    const play = (game, secrets, triesFor) => {
        // secrets: 各回の答え。triesFor: 各回で、何回目に当てるか（0 なら当てない）
        for (let leg = 0; leg < 2; leg++) {
            const maker = game.leg.maker;
            const guesser = game.leg.guesser;
            expect(game.current).toBe(maker);
            expect(game.applyCommand(maker, { type: 'setCode', code: secrets[leg] })).toBe(true);
            const miss = secrets[leg].map(c => (c + 1) % game.config.colors);
            const n = triesFor[leg] || game.config.tries;
            for (let i = 1; i <= n; i++) {
                expect(game.current).toBe(guesser);
                game.applyCommand(guesser, { type: 'guess', code: i === n && triesFor[leg] ? secrets[leg] : miss });
            }
        }
    };

    it('出題と回答を交代して2回行い、少ない回数で当てた人の勝ち', () => {
        const game = new Game(players2, { level: 'normal', seed: 1 });
        play(game, [[0, 1, 2, 3], [3, 2, 1, 0]], [4, 6]);
        expect(game.isOver).toBe(true);
        // 席1が最初の回を4回、席0が次の回を6回で当てた
        expect(game.result).toEqual({ winners: [1], tries: [6, 4], abandoned: false });
    });

    it('同じ回数なら引き分け。当てられなければ、回数＋1として数える', () => {
        const a = new Game(players2, { level: 'normal', seed: 1 });
        play(a, [[0, 1, 2, 3], [3, 2, 1, 0]], [5, 5]);
        expect(a.result.winners).toEqual([0, 1]);

        const b = new Game(players2, { level: 'normal', seed: 1 });
        play(b, [[0, 1, 2, 3], [3, 2, 1, 0]], [10, 0]);
        expect(b.result.tries).toEqual([11, 10]);
        expect(b.result.winners).toEqual([1]);
    });

    it('出題が済むまで回答できず、出題は出題側だけができる', () => {
        const game = new Game(players2, { level: 'normal', seed: 1 });
        expect(game.phase).toBe('setCode');
        expect(game.applyCommand(1, { type: 'setCode', code: [0, 1, 2, 3] })).toBe(false);
        expect(game.applyCommand(1, { type: 'guess', code: [0, 1, 2, 3] })).toBe(false);
        expect(game.applyCommand(0, { type: 'setCode', code: [0, 1, 2, 3] })).toBe(true);
        expect(game.applyCommand(0, { type: 'guess', code: [0, 1, 2, 3] })).toBe(false);
        expect(game.applyCommand(0, { type: 'setCode', code: [0, 1, 2, 3] })).toBe(false);
        expect(game.applyCommand(1, { type: 'guess', code: [0, 1, 2, 3] })).toBe(true);
    });

    it('抜けた人は負けで終わる', () => {
        const game = new Game(players2, { level: 'normal', seed: 1 });
        game.applyCommand(0, { type: 'abandon' });
        expect(game.isOver).toBe(true);
        expect(game.result.winners).toEqual([1]);
        expect(game.result.abandoned).toBe(true);
        expect(game.applyCommand(1, { type: 'guess', code: [0, 1, 2, 3] })).toBe(false);
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ局面になる（1人用）', () => {
        const game = new Game(players1, { level: 'hard', seed: 77 });
        game.applyCommand(0, { type: 'guess', code: [0, 1, 2, 3, 4] });
        game.applyCommand(0, { type: 'guess', code: [1, 1, 2, 2, 3] });
        const copy = Game.replay(players1, { level: 'hard', seed: 77 }, JSON.parse(JSON.stringify(game.commands)));
        expect(copy.legs).toEqual(game.legs);
        expect(copy.phase).toBe(game.phase);
    });

    it('操作の記録から、同じ局面になる（2人対戦・途中で交代したあと）', () => {
        const game = new Game(players2, { level: 'easy', seed: 4 });
        game.applyCommand(0, { type: 'setCode', code: [0, 1, 2, 3] });
        game.applyCommand(1, { type: 'guess', code: [0, 1, 2, 3] });
        game.applyCommand(1, { type: 'setCode', code: [4, 3, 2, 1] });
        game.applyCommand(0, { type: 'guess', code: [0, 1, 2, 3] });
        const copy = Game.replay(players2, { level: 'easy', seed: 4 }, JSON.parse(JSON.stringify(game.commands)));
        expect(copy.legs).toEqual(game.legs);
        expect(copy.legIndex).toBe(1);
        expect(copy.current).toBe(0);
    });

    it('不正な記録は再現できない', () => {
        expect(() => Game.replay(players1, { level: 'easy', seed: 1 }, [{ seat: 0, type: 'guess', code: [0, 0, 0, 0] }])).toThrow();
    });
});

describe('ヒントと矛盾しない並び', () => {
    it('答え自身は、いつも矛盾しない', () => {
        const random = createRandom(11);
        const config = configOf('normal');
        for (let i = 0; i < 50; i++) {
            const secret = randomCode(config, random);
            const guesses = [randomCode(config, random), randomCode(config, random)].map(code => ({ code, ...score(secret, code) }));
            expect(fitsHistory(secret, guesses)).toBe(true);
        }
    });
});
