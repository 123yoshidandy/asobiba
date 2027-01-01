import { test } from 'vitest';
import assert from 'node:assert/strict';
import Game from '../public/js/game.js';
import { runCpuStep, suggest, PROFILES, cpuActors } from '../public/js/cpu-player.js';
import { createCpuThread } from '../public/js/cpu-thread.js';

// Worker の代わり：cpu-worker.js を読み込み、その場でやり取りする
const replies = [];
let receive = null;
globalThis.self = { addEventListener: (_, fn) => { receive = fn; }, postMessage: (data) => replies.push(structuredClone(data)) };
await import('../public/js/cpu-worker.js');
delete globalThis.self;

const decideInWorker = (message) => {
    globalThis.self = { postMessage: (data) => replies.push(structuredClone(data)) };
    receive({ data: structuredClone(message) });
    delete globalThis.self;
    return replies.pop();
};

test('裏で決めた手とヒントは、その場で決めるものと同じ', () => {
    for (const options of [{ seed: 407 }]) {
        const game = new Game([{ name: 'あ', isCPU: true, cpuLevel: 'normal' }, { name: 'い', isCPU: true, cpuLevel: 'normal' }], options);
        for (let i = 0; i < 12 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            assert.deepEqual(decideInWorker({ id: i, saved: game.persist(), hint: seat }).entry, suggest(game, seat));
            const { id, entry } = decideInWorker({ id: i, saved: game.persist(), level: 'normal' });
            assert.equal(id, i);
            assert.equal(runCpuStep(game, cpuActors(game)[0], PROFILES.normal), true);
            assert.deepEqual(entry, game.commands.at(-1));
        }
    }
});

test('表の用意の頼みには、手を返さない。そのあとの手は、その場で決めるものと同じ', () => {
    const game = new Game([{ name: 'あ', isCPU: true }, { name: 'い', isCPU: true }], { seed: 12 });
    assert.deepEqual(decideInWorker({ id: 1, warm: { variant: 'classic', target: 100 } }), { id: 1, entry: null });
    const { entry } = decideInWorker({ id: 2, saved: game.persist(), level: 'strong' });
    assert.equal(runCpuStep(game, cpuActors(game)[0], PROFILES.strong), true);
    assert.deepEqual(entry, game.commands.at(-1));
});

test('Worker を作れないときは null を返し、取り消した読みの返事は受け取らない', () => {
    assert.equal(createCpuThread(() => { throw new Error('なし'); }).think({}, () => {}), null);
    const listeners = {};
    let terminated = 0;
    const got = [];
    const thread = createCpuThread(() => ({ addEventListener: (type, fn) => { listeners[type] = fn; }, postMessage: () => {}, terminate: () => { terminated++; } }));
    const cancel = thread.think({}, (entry) => got.push(entry));
    cancel();
    listeners.message({ data: { id: 1, entry: 'ふるい' } });
    thread.think({}, (entry) => got.push(entry));
    listeners.message({ data: { id: 2, entry: 'あたらしい' } });
    assert.deepEqual(got, ['あたらしい']);
    assert.equal(terminated, 1);
});
