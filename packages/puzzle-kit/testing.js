/**
 * パズルのゲームのテストの道具（ゲームの test/ から呼ぶ）
 *
 *   testPuzzleType(type)                    種類の共通の決まり（client/js/puzzles/registry.js の先頭のコメント）を確かめる
 *   testReplay({ session, puzzleSet })      記録（操作の列）から同じ局面になる。describe('記録からの再現', …) の中で呼ぶ
 *   testRace({ definition, type, race, session }) オンラインの早解き（netplay-kit の定義）。test-kit の testOnline と一緒に使う
 *   testPrecache(gameDir)                   sw.js の PRECACHE が public/ のファイルと合っている
 * session・puzzleSet・race は、ゲームの public/js の写し（session.js・puzzle-set.js・race.js）を import して渡す
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomKeysIn } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import { createRandom } from './client/js/random.js';
import { precacheList, renderPrecache } from './tools/precache.mjs';
import { recordsProblem, measureOf } from './client/js/records.js';
import { stagesProblem } from './client/js/stages.js';

const DIFFICULTY_IDS = ['easy', 'normal', 'hard'];
// 難しさごとの、試すシードの数と、1問を作る時間の上限（ミリ秒。この PC での値。スマホでは 3〜4 倍かかる）
const PLAN = {
    easy: { seeds: 8, budgetMs: 400 },
    normal: { seeds: 8, budgetMs: 800 },
    hard: { seeds: 4, budgetMs: 1600 }
};
const MAX_HINT_STEPS = 3000;

// 状態を書き換えたら投げるように、凍らせる
const deepFreeze = (value) => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
        Object.freeze(value);
        Object.values(value).forEach(deepFreeze);
    }
    return value;
};
const clone = (value) => JSON.parse(JSON.stringify(value));

// ヒントを当て続けて、解けるまでの手数（解けなければ投げる）
function solveByHints(type, puzzle, start) {
    let state = start;
    for (let step = 0; step < MAX_HINT_STEPS; step++) {
        if (type.check(puzzle, state).solved) return step;
        const hint = type.hint(puzzle, deepFreeze(clone(state)));
        if (!hint) throw new Error(`${step}手目でヒントが出ない`);
        expect(Array.isArray(hint.cells), 'hint.cells は配列').toBe(true);
        expect(typeof hint.message === 'string' && hint.message.length > 0, 'hint.message は文').toBe(true);
        const next = type.applyInput(puzzle, deepFreeze(clone(state)), hint.input);
        if (JSON.stringify(next) === JSON.stringify(state)) throw new Error(`${step}手目のヒントで状態が変わらない`);
        state = next;
    }
    throw new Error(`${MAX_HINT_STEPS}手で解けない`);
}

// ---------- 種類の共通の決まり ----------

export function testPuzzleType(type, { plan = PLAN } = {}) {
    describe(`パズルの種類：${type.id}`, () => {
        it('決まった項目と関数がある', () => {
            expect(type.id).toMatch(/^[a-z][a-z0-9-]*$/);
            expect(typeof type.name).toBe('string');
            expect(Array.isArray(type.rules) && type.rules.length > 0 && type.rules.every(t => typeof t === 'string' && t)).toBe(true);
            expect(typeof type.controls).toBe('string');
            DIFFICULTY_IDS.forEach(d => expect(typeof type.difficulties?.[d], `difficulties.${d}`).toBe('string'));
            expect(type.cpuSecondsPerStep).toBeGreaterThan(0);
            ['generate', 'solve', 'initialState', 'applyInput', 'check', 'hint', 'randomInput', 'render']
                .forEach(name => expect(typeof type[name], name).toBe('function'));
        });

        describe.each(DIFFICULTY_IDS)('難しさ %s', (difficulty) => {
            const { seeds, budgetMs } = plan[difficulty];
            const seedList = Array.from({ length: seeds }, (_, i) => 1000 + i * 7919);

            it(`同じシードなら同じ問題で、1問 ${budgetMs}ms 以内に作れる`, () => {
                const times = [];
                const keys = new Set();
                seedList.forEach(seed => {
                    const started = performance.now();
                    const puzzle = type.generate(seed, difficulty);
                    times.push(performance.now() - started);
                    expect(type.generate(seed, difficulty)).toEqual(puzzle);
                    keys.add(JSON.stringify(puzzle));
                });
                expect(keys.size, 'シードが違えば、ちがう問題になる').toBeGreaterThan(1);
                expect(Math.max(...times), `作る時間（ms）: ${times.map(t => t.toFixed(0)).join(', ')}`).toBeLessThan(budgetMs);
            });

            it('問題は JSON にでき、シードと答えを含まず、解は1つで、答えは check で解けている', () => {
                seedList.forEach(seed => {
                    const puzzle = type.generate(seed, difficulty);
                    expect(clone(puzzle)).toEqual(puzzle);
                    expect(randomKeysIn(puzzle, 'puzzle')).toEqual([]);
                    expect(JSON.stringify(puzzle)).not.toMatch(/"(solution|answer)"/);
                    const { count, solution } = type.solve(puzzle);
                    expect(count, `シード ${seed} の解の数`).toBe(1);
                    expect(type.check(puzzle, solution).solved).toBe(true);
                    expect(type.check(clone(puzzle), clone(solution)).solved, 'JSON にしても解けている').toBe(true);
                    const initial = type.initialState(puzzle);
                    expect(clone(initial)).toEqual(initial);
                    expect(type.check(puzzle, initial).solved).toBe(false);
                });
            });

            it('何も書いていない状態から、ヒントを当て続けると解ける。解けたらヒントは null', () => {
                seedList.forEach(seed => {
                    const puzzle = type.generate(seed, difficulty);
                    let state = type.initialState(puzzle);
                    const steps = solveByHints(type, puzzle, state);
                    expect(steps).toBeGreaterThan(0);
                    for (let i = 0; i < steps; i++) state = type.applyInput(puzzle, state, type.hint(puzzle, state).input);
                    expect(type.check(puzzle, state).solved).toBe(true);
                    expect(type.hint(puzzle, state)).toBeNull();
                });
            });

            it('でたらめに書いたあと（まちがいを含む）からでも、ヒントで解ける。入力は状態を書き換えない', () => {
                seedList.slice(0, 3).forEach(seed => {
                    const puzzle = type.generate(seed, difficulty);
                    const random = createRandom(seed);
                    let state = deepFreeze(type.initialState(puzzle));
                    for (let i = 0; i < 25; i++) state = deepFreeze(type.applyInput(puzzle, state, type.randomInput(puzzle, state, random)));
                    solveByHints(type, puzzle, state);
                });
            });
        });

        it('おかしな状態・入力でも投げない（オンラインで端末から届くため）', () => {
            const puzzle = type.generate(1, 'easy');
            const initial = type.initialState(puzzle);
            [null, undefined, {}, [], 'x', 1, { cells: 'x' }, { paths: [1] }].forEach(state => {
                expect(type.check(puzzle, state)).toEqual({ solved: false, errors: [] });
            });
            [null, undefined, {}, { cells: [-1], value: 9 }, { type: 'path', pair: 99, cells: [] }, { pair: 0, cells: 'x' }].forEach(input => {
                expect(type.applyInput(puzzle, initial, input)).toBe(initial);
            });
        });

        // 遊び方の図（なくてもよい）。図の ○・✕ と、種類の判定が食い違わないこと
        if (type.examples !== undefined) {
            it('遊び方の図（examples）は 4〜8場面で、○ の例はまちがいがなく、✕ の例はまちがいがあるか解けていない', () => {
                expect(Array.isArray(type.examples)).toBe(true);
                expect(type.examples.length).toBeGreaterThanOrEqual(4);
                expect(type.examples.length).toBeLessThanOrEqual(8);
                type.examples.forEach((example, i) => {
                    const name = `examples[${i}]`;
                    expect(typeof example.caption === 'string' && example.caption.length > 0, `${name}.caption`).toBe(true);
                    expect([undefined, 'ok', 'ng'], `${name}.verdict`).toContain(example.verdict);
                    if (example.rule !== undefined) expect(example.rule >= 0 && example.rule < type.rules.length, `${name}.rule`).toBe(true);
                    if (example.size !== undefined) expect(example.size[0] <= 180 && example.size[1] <= 200, `${name}.size`).toBe(true);
                    expect(clone(example.puzzle), `${name}.puzzle は JSON にできる`).toEqual(example.puzzle);
                    const result = type.check(example.puzzle, deepFreeze(clone(example.state)));
                    if (example.verdict === 'ok') expect(result.errors, `${name} は ○ なのにまちがいがある`).toEqual([]);
                    if (example.verdict === 'ng') expect(result.errors.length > 0 || !result.solved, `${name} は ✕ なのに解けている`).toBe(true);
                    if (example.solved) expect(result.solved, `${name} は解けているはず`).toBe(true);
                });
            });
        }

        // 追加の記録欄（なくてもよい）：決まりどおりで、解けた状態で measure できる
        if (type.records !== undefined) {
            it('追加の記録欄（records）は決まりどおりで、解けた状態を measure できる', () => {
                expect(recordsProblem(type.records)).toBeNull();
                [1000, 1000 + 7919].forEach(seed => {
                    const puzzle = type.generate(seed, 'easy');
                    const { solution } = type.solve(puzzle);
                    expect(measureOf(type.records, puzzle, solution), `シード ${seed} の measure`).not.toBeNull();
                    expect(typeof type.records.key(puzzle)).toBe('string');
                    expect(type.records.key(clone(puzzle))).toBe(type.records.key(puzzle));
                });
            });
        }

        // ステージ（なくてもよい）：決まりどおりで、どの面も作れて、はじめは解けていない
        if (type.stages !== undefined) {
            it('ステージ（stages）は決まりどおりで、どの面も同じ問題を作れて、はじめは解けていない', () => {
                expect(stagesProblem(type.stages)).toBeNull();
                type.stages.forEach(({ difficulty, seed }) => {
                    const puzzle = type.generate(seed, difficulty);
                    expect(type.generate(seed, difficulty)).toEqual(puzzle);
                    expect(type.check(puzzle, type.initialState(puzzle)).solved, `${difficulty}:${seed} は、はじめは解けていない`).toBe(false);
                });
            });
        }
    });
}

// ---------- 記録からの再現 ----------

// ヒントを見て、その手を入れることを繰り返す操作の列を作る（steps 手まで。途中で待った・最初からも混ぜる）
function playByHints(S, setup, { steps = Infinity, extras = true } = {}) {
    const session = S.createSession(setup);
    let t = 0;
    let count = 0;
    while (session.phase === 'playing' && count < steps) {
        t += 1000;
        const hint = S.applyCommand(session, { type: 'hint', t }).hint;
        t += 500;
        S.applyCommand(session, { type: 'input', t, input: hint.input });
        count++;
        if (extras && count === 2) {
            // 1手戻して、同じ手を入れ直す。最初からやり直して、また解き直す
            S.applyCommand(session, { type: 'undo', t: (t += 300) });
            S.applyCommand(session, { type: 'input', t: (t += 300), input: hint.input });
        }
        if (extras && count === 4 && session.phase === 'playing') S.applyCommand(session, { type: 'reset', t: (t += 300) });
    }
    return session;
}

const snapshot = (session) => clone({
    index: session.index, states: session.states, solvedAt: session.solvedAt, hints: session.hints,
    penaltyMs: session.penaltyMs, t: session.t, phase: session.phase
});

export function testReplay({ session: S, puzzleSet }) {
    it('途中までの記録から、同じ局面（状態・待った・ヒントの加算）になる', () => {
        const setup = { mode: 'attack', plan: puzzleSet.planSet({ seed: 11, difficulty: 'easy', count: 3 }), bestKey: 'easy:3' };
        const played = playByHints(S, setup, { steps: 6 });
        expect(played.commands.length).toBeGreaterThan(6);
        const replayed = S.replay(setup, clone(played.commands));
        expect(snapshot(replayed)).toEqual(snapshot(played));
        expect(replayed.history.map(h => h.length)).toEqual(played.history.map(h => h.length));
    });

    it('最後まで解いた記録から、同じ合計の時間と、問題ごとの時間になる', () => {
        const setup = { mode: 'daily', plan: puzzleSet.dailyPlan('2026-01-02'), dailyKey: '2026-01-02' };
        const played = playByHints(S, setup);
        expect(played.phase).toBe('done');
        const replayed = S.replay(setup, clone(played.commands));
        expect(replayed.phase).toBe('done');
        expect(S.totalTime(replayed)).toBe(S.totalTime(played));
        expect(S.puzzleTimes(replayed)).toEqual(S.puzzleTimes(played));
        expect(S.totalTime(played)).toBe(played.solvedAt[played.solvedAt.length - 1] + played.hints.reduce((a, b) => a + b, 0) * S.HINT_PENALTY_MS);
    });

    it('フリープレイはヒントの加算がなく、断った操作は記録に入らない', () => {
        const setup = { mode: 'free', plan: puzzleSet.planSet({ seed: 5, difficulty: 'normal', count: 1 }) };
        const session = S.createSession(setup);
        expect(S.applyCommand(session, { type: 'hint', t: 1000 }).ok).toBe(true);
        expect(session.penaltyMs).toBe(0);
        expect(S.applyCommand(session, { type: 'undo', t: 1100 }).ok).toBe(false);
        expect(S.applyCommand(session, { type: 'hint', t: 500 }).ok).toBe(false);
        expect(S.applyCommand(session, { type: 'input', t: 1200, input: null }).ok).toBe(false);
        expect(session.commands).toHaveLength(1);
        expect(() => S.replay(setup, [{ type: 'undo', t: 10 }])).toThrow();
    });

    it('今日のパズルは日付で決まり、やさしい・ふつう・むずかしいの3問', () => {
        const plan = puzzleSet.dailyPlan('2026-03-04');
        expect(plan.map(p => p.difficulty)).toEqual(DIFFICULTY_IDS);
        expect(puzzleSet.dailyPlan('2026-03-04')).toEqual(plan);
        expect(puzzleSet.dailyPlan('2026-03-05')).not.toEqual(plan);
    });
}

// ---------- オンラインの早解き ----------

export function testRace({ definition, type, race, session }) {
    const answerFor = (view, index) => {
        const entry = view.puzzles[index];
        return type.solve(entry.puzzle, 1).solution;
    };
    const initialFor = (view, index) => {
        const entry = view.puzzles[index];
        return type.initialState(entry.puzzle);
    };

    async function startRace(names = ['あお', 'みどり'], settings = {}) {
        const server = createTestServer(definition);
        const clients = await server.createRoom(names);
        if (Object.keys(settings).length) await clients[0].send('setSettings', { settings });
        await clients[0].send('start');
        // 開始前の操作は断られるので、数え終わるところまで時計を進める
        server.clock.now += race.COUNTDOWN_MS;
        return { server, clients };
    }

    const { LEVEL_OPTIONS, normalizeLevel } = race;

    describe('CPU の強さ', () => {
        it('名前はやさしい・ふつう・つよいの3つで、昔の名前は読むときに直る', () => {
            expect(LEVEL_OPTIONS.map(l => [l.id, l.label])).toEqual([['easy', 'やさしい'], ['normal', 'ふつう'], ['strong', 'つよい']]);
            expect(['easy', 'normal', 'strong', 'hard', 'expert', 'novice', undefined, null, 'x'].map(normalizeLevel))
                .toEqual(['easy', 'normal', 'strong', 'strong', 'strong', 'normal', 'normal', 'normal', 'normal']);
        });

        it('同じシードなら、解き終わる時刻は やさしい > ふつう > つよい の順に遅く、やさしいはふつうの3倍以上', () => {
            const finish = (cpuLevel) => {
                const game = race.createRace({
                    players: [{ name: 'あお' }, { name: 'CPU', isCPU: true }],
                    settings: { difficulty: 'normal', count: 3, cpuLevel },
                    random: createRandom(12345),
                    now: 0
                });
                return game.players[1].solvedAt.at(-1);
            };
            const [easy, normal, strong] = ['easy', 'normal', 'strong'].map(finish);
            expect(easy).toBeGreaterThan(normal);
            expect(normal).toBeGreaterThan(strong);
            expect(easy / normal).toBeGreaterThanOrEqual(3);
        });

        it('CPU の席が増えても、問題ごとの手数（ヒントでの解き直し）は1回だけ求める', () => {
            const original = type.hint;
            const hintCalls = (cpus) => {
                let calls = 0;
                type.hint = (...args) => { calls++; return original.apply(type, args); };
                try {
                    const game = race.createRace({
                        players: [{ name: 'あお' }, ...Array.from({ length: cpus }, (_, i) => ({ name: `CPU${i}`, isCPU: true }))],
                        settings: { difficulty: 'normal', count: 3, cpuLevel: 'normal' },
                        random: createRandom(777),
                        now: 0
                    });
                    return { calls, game };
                } finally {
                    type.hint = original;
                }
            };
            const one = hintCalls(1);
            const three = hintCalls(3);
            expect(three.calls).toBe(one.calls);
            // 席ごとの違いは乱数のばらつきだけ（どの席も、問題ごとに増えていく時刻になる）
            three.game.players.slice(1).forEach(player => {
                expect(player.solvedAt.every((at, i) => at > (player.solvedAt[i - 1] ?? 0))).toBe(true);
            });
        });
    });

    describe('オンライン対戦（早解きレース）', () => {
        it('全員に同じ問題が届き、ビューにシードも答えも入らない', async () => {
            const { clients } = await startRace();
            const [a, b] = clients.map(c => c.last('state').view);
            expect(a.puzzles).toEqual(b.puzzles);
            expect(a.puzzles).toHaveLength(3);
            expect(JSON.stringify(a)).not.toMatch(/"(seed|solution|answer)"/);
            expect(randomKeysIn(a, 'view')).toEqual([]);
        });

        it('解けた盤面をサーバーが確かめ、サーバーの時刻で解いた時間を記録する', async () => {
            const { server, clients } = await startRace();
            const view = clients[0].last('state').view;
            server.clock.now = view.startAt + 42000;
            await clients[0].send('command', { command: { type: 'submit', index: 0, state: answerFor(view, 0) } });
            const after = clients[1].last('state').view;
            expect(after.players[0].solvedAt[0]).toBe(42000);
            expect(after.players[1].solvedAt[0]).toBeNull();
        });

        it('操作の記録には盤面を残さない（まちがいを続けて送っても、部屋の保存が盤面の分だけ大きくならない）', async () => {
            const { server, clients } = await startRace();
            const view = clients[0].last('state').view;
            for (const state of [initialFor(view, 0), answerFor(view, 0)]) await clients[0].send('command', { command: { type: 'submit', index: 0, state } });
            const { commands } = (await server.store.getRoom(clients[0].last('joined').roomCode)).game;
            expect(commands.map(c => c.command)).toEqual([{ type: 'submit', index: 0 }, { type: 'submit', index: 0 }]);
        });

        it('ほかの人の解けた盤面は、自分が解き終えるまで届かず、解き終えたら届く（自分の席と解いていない問題は null）', async () => {
            const { clients } = await startRace();
            const view = clients[0].last('state').view;
            const solve = (client, index) => client.send('command', { command: { type: 'submit', index, state: answerFor(view, index) } });
            await solve(clients[0], 0);
            expect(clients[1].last('state').view.boards).toBeNull();
            expect(clients[0].last('state').view.boards).toBeNull();
            for (let i = 1; i < view.puzzles.length; i++) await solve(clients[0], i);
            const mine = clients[0].last('state').view;
            expect(mine.boards[0]).toBeNull();
            expect(mine.boards[1]).toEqual([null, null, null]);
            await solve(clients[1], 0);
            const after = clients[0].last('state').view;
            expect(after.boards[1]).toEqual([answerFor(view, 0), null, null]);
            expect(clients[1].last('state').view.boards).toBeNull();
        });

        it('解いている途中の盤面（progress）は、解き終えた人にだけ届く。順位や記録には関わらず、解けたら消える', async () => {
            const { clients } = await startRace();
            const view = clients[0].last('state').view;
            const progress = (client, index, state) => client.send('command', { command: { type: 'progress', index, state } });
            const initial = initialFor(view, 0);
            await progress(clients[1], 0, initial);
            expect(clients[0].last('state').view.live).toBeNull();
            expect(clients[1].last('state').view.live).toBeNull();
            for (let i = 0; i < view.puzzles.length; i++) await clients[0].send('command', { command: { type: 'submit', index: i, state: answerFor(view, i) } });
            const mine = clients[0].last('state').view;
            expect(mine.live[1]).toEqual({ index: 0, state: initial });
            expect(mine.live[0]).toBeNull();
            expect(clients[1].last('state').view.live).toBeNull();
            expect(mine.players[1].solvedAt[0]).toBeNull();
            expect(mine.players[1].penaltyMs).toBe(0);
            await progress(clients[1], 1, initialFor(view, 1)); // 今の問題でない番号は断る
            expect(clients[0].last('state').view.live[1].index).toBe(0);
            await clients[1].send('command', { command: { type: 'submit', index: 0, state: answerFor(view, 0) } });
            expect(clients[0].last('state').view.live[1]).toBeNull();
        });

        it('形の合わない盤面・HTML を含む盤面は、progress で配らず、submit ではまちがいとして数える', async () => {
            const { clients } = await startRace();
            const view = clients[0].last('state').view;
            const initial = initialFor(view, 0);
            const answer = answerFor(view, 0);
            const evil = (state) => {
                // 葉の値を、HTML を含む文字列に差し替えた状態（形は同じ）と、キーを足した状態
                const swap = (v) => (Array.isArray(v) ? v.map(swap) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)])) : '<img src=x onerror=alert(1)>');
                const html = '<img src=x onerror=alert(1)>';
                const keyed = Object.keys(state).flatMap(key => [{ ...state, [key]: html }, { ...state, [key]: [html] }, { ...state, [key]: { length: html } }]);
                return [swap(state), { ...state, extra: 1 }, { ...state, '<b>': 1 }, ...keyed].filter(candidate => JSON.stringify(candidate) !== JSON.stringify(state));
            };
            for (const state of [...evil(initial), null, 'x', 5, [], { cells: 'x' }, { moves: { length: '<b>' } }]) {
                await clients[1].send('command', { command: { type: 'progress', index: 0, state } });
            }
            for (let i = 0; i < view.puzzles.length; i++) await clients[0].send('command', { command: { type: 'submit', index: i, state: answerFor(view, i) } });
            expect(clients[0].last('state').view.live[1]).toBeNull();
            await clients[1].send('command', { command: { type: 'progress', index: 0, state: initial } });
            expect(clients[0].last('state').view.live[1]).toEqual({ index: 0, state: initial });
            for (const state of evil(answer)) await clients[1].send('command', { command: { type: 'submit', index: 0, state } });
            const player = clients[0].last('state').view.players[1];
            expect(player.solvedAt[0]).toBeNull();
            expect(player.wrong).toBe(evil(answer).length);
            expect(JSON.stringify(clients[0].last('state').view)).not.toContain('onerror');
        });

        it('この種類の、解いている途中の状態（答え・でたらめな入力を重ねた状態）は、盤面の形の検査を通る', () => {
            const random = createRandom(7);
            for (const difficulty of DIFFICULTY_IDS) {
                const puzzle = type.generate(1 + DIFFICULTY_IDS.indexOf(difficulty), difficulty);
                const initial = type.initialState(puzzle);
                expect(race.stateFits(initial, initial)).toBe(true);
                expect(race.stateFits(initial, type.solve(puzzle, 1).solution)).toBe(true);
                let state = initial;
                for (let i = 0; i < 60; i++) {
                    state = type.applyInput(puzzle, state, type.randomInput(puzzle, state, random));
                    expect(race.stateFits(initial, state), JSON.stringify(state)).toBe(true);
                }
            }
        });

        it('まちがった盤面は加算になり、ヒントも加算になる。今の問題でない番号は断る', async () => {
            const { clients } = await startRace();
            const view = clients[0].last('state').view;
            await clients[0].send('command', { command: { type: 'submit', index: 0, state: initialFor(view, 0) } });
            await clients[0].send('command', { command: { type: 'hint', index: 0 } });
            const player = clients[0].last('state').view.players[0];
            expect(player.solvedAt[0]).toBeNull();
            expect(player.penaltyMs).toBe(race.WRONG_PENALTY_MS + session.HINT_PENALTY_MS);
            const errors = clients[0].all('error').length;
            await clients[0].send('command', { command: { type: 'submit', index: 1, state: answerFor(view, 1) } });
            expect(clients[0].all('error').length).toBe(errors + 1);
        });

        it('おかしな形の盤面を送っても、サーバーは止まらずまちがいとして数える', async () => {
            const { clients } = await startRace();
            for (const state of [null, 'x', { cells: 'x' }, []]) {
                await clients[0].send('command', { command: { type: 'submit', index: 0, state } });
            }
            expect(clients[0].last('state').view.players[0].wrong).toBe(4);
        });

        it('CPU は始めに解き終わる時刻が決まっていて、人が全員解き終えたら順位が出る', async () => {
            const server = createTestServer(definition);
            // オンラインは人間同士（CPU は人数合わせ。人間1人＋CPU では始められない）なので、人間は2人
            const [a, b] = await server.createRoom(['あお', 'みどり']);
            await a.send('setSettings', { settings: { count: 3, difficulty: 'easy', cpuLevel: 'hard' } });
            expect(a.last('lobby').settings.cpuLevel).toBe('strong');
            await a.send('addCpu');
            await a.send('start');
            const view = a.last('state').view;
            expect(view.players[2].isCPU).toBe(true);
            expect(view.players[2].solvedAt.every(at => at > 0)).toBe(true);
            for (let i = 0; i < 3; i++) {
                server.clock.now = view.startAt + (i + 1) * 1000;
                await a.send('command', { command: { type: 'submit', index: i, state: answerFor(view, i) } });
            }
            for (let i = 0; i < 3; i++) {
                server.clock.now = view.startAt + (i + 4) * 1000;
                await b.send('command', { command: { type: 'submit', index: i, state: answerFor(view, i) } });
            }
            const end = a.last('state').view;
            expect(end.phase).toBe('end');
            expect(end.ranking[0]).toMatchObject({ seat: 0, rank: 1, total: 3000 });
            expect(a.last('lobby').status).toBe('ended');
        });

        it('対戦中に抜けた人の席は、その時点から CPU が解く', async () => {
            const { server, clients } = await startRace(['あお', 'みどり', 'き']);
            const view = clients[0].last('state').view;
            server.clock.now = view.startAt + 10000;
            await clients[2].send('leave');
            const player = clients[0].last('state').view.players[2];
            expect(player.isCPU).toBe(true);
            expect(player.solvedAt.every(at => at >= 10000)).toBe(true);
        });

        it('開始の前（カウントダウン中）に解いた答えは断り、始まってからは受け付ける', async () => {
            const { server, clients } = await startRace();
            const view = clients[0].last('state').view;
            const command = { type: 'submit', index: 0, state: answerFor(view, 0) };
            server.clock.now = view.startAt - 1;
            await clients[0].send('command', { command });
            expect(clients[0].last('error')).toBeTruthy();
            server.clock.now = view.startAt;
            await clients[0].send('command', { command });
            expect(clients[0].last('state').view.players[0].solvedAt[0]).toBe(0);
        });

        it('ロビーの設定（難しさ・問題の数）で問題の組ができる', async () => {
            const { clients } = await startRace(['あお', 'みどり'], { difficulty: 'hard', count: 5 });
            const view = clients[0].last('state').view;
            expect(view.puzzles).toHaveLength(5);
            expect(view.puzzles.every(p => p.difficulty === 'hard')).toBe(true);
        });

        it('知らない設定は断る', async () => {
            const server = createTestServer(definition);
            const [a] = await server.createRoom(['あお', 'みどり']);
            await a.send('setSettings', { settings: { count: 4 } });
            expect(a.last('error')).toBeTruthy();
            await a.send('setSettings', { settings: { difficulty: 'expert' } });
            expect(a.last('lobby').settings).toMatchObject({ count: 3, difficulty: 'normal' });
        });
    });
}

// ---------- service worker ----------

export function testPrecache(gameDir) {
    describe('service worker の先読み', () => {
        it('PRECACHE が public/ の CSS と js の下の JS をすべて含む（ずれたら npm run sw で作り直す）', () => {
            const publicDir = join(gameDir, 'public');
            const sw = readFileSync(join(publicDir, 'sw.js'), 'utf8');
            expect(renderPrecache(sw, precacheList(publicDir)), 'sw.js の PRECACHE が古い。npm run sw で作り直す').toBe(sw);
        });
    });
}
