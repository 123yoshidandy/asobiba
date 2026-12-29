import { describe, it, expect } from 'vitest';
import { testOnline, randomKeysIn } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { encodeTactic, decodeTactic } from '../public/js/codec.js';
import { BUILTIN, cpuTactic } from '../public/js/cpu-tactics.js';
import { runBattle, hashBattle, advanceTo } from '../public/js/battle.js';
import { battleFromRecord } from '../public/js/match.js';

// 席の今の手：まだ戦術を出していなければ、組み込みの戦術を出す
const pick = (game, seat) => (game.phase === 'submit' && !game.tactics[seat] ? { type: 'submit', tactic: encodeTactic(BUILTIN.sample) } : null);

testOnline({ definition, pick });

describe('オンライン対戦（3rd Force）', () => {
    const submit = (client, tactic) => client.send('command', { command: { type: 'submit', tactic: encodeTactic(tactic) } });
    // 2人用で、オンラインは人間2人から始まる（CPU は人数合わせで、人間1人＋CPU では始められない）。
    // CPU の席は、切断した人の席を CPU に替えるときにできる
    const startWithCpu = async (cpu) => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('setSettings', { settings: { cpu } });
        await a.send('start');
        await b.disconnect();
        server.clock.now += a.last('lobby').disconnectGraceMs;
        await a.send('takeoverSeat', { seat: 1 });
        return a;
    };

    it('そろうまで、相手の戦術とシードはビューに入らない。そろったら記録が届き、手元で同じ対戦を流せる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('start');
        await submit(a, BUILTIN.offense);
        const before = [...a.all('state'), ...b.all('state')].map((m) => m.view);
        for (const view of before) {
            expect(view.battle).toBeNull();
            expect(randomKeysIn(view)).toEqual([]);
        }
        expect(b.last('state').view.players[0].submitted).toBe(true);
        expect(JSON.stringify(b.last('state').view)).not.toContain(encodeTactic(BUILTIN.offense));
        await submit(b, BUILTIN.random);
        const view = a.last('state').view;
        expect(view.phase).toBe('over');
        expect(b.last('state').view.battle).toEqual(view.battle);
        const { seed, engine } = view.battle;
        const local = runBattle({ seed, engine, tactics: view.battle.tactics.map(decodeTactic) });
        expect(local.winner).toBe(view.result.winner);
        expect(local.sides.map((s) => s.life)).toEqual(view.result.life);
        expect(hashBattle(local)).toBe(hashBattle(runBattle({ seed, engine, tactics: [BUILTIN.offense, BUILTIN.random] })));
    });

    // 前の画面は提出に engine を付けない。前のサーバーは engine を読まず、版1の記録を返す
    it('両方の画面が今の版のときだけ版2で流し、前の画面がいれば版1で流す', async () => {
        for (const [engines, expected] of [[[2, 2], 2], [[2, undefined], 1], [[undefined, 2], 1], [[undefined, undefined], 1]]) {
            const server = createTestServer(definition);
            const clients = await server.createRoom(['あお', 'あか']);
            await clients[0].send('start');
            const tactics = [BUILTIN.offense, BUILTIN.random];
            for (const seat of [0, 1]) await clients[seat].send('command', { command: { type: 'submit', tactic: encodeTactic(tactics[seat]), engine: engines[seat] } });
            const view = clients[0].last('state').view;
            expect(view.battle.engine, String(engines)).toBe(expected);
            expect(battleFromRecord({ ...view.battle, tactics }).engine).toBe(expected);
            const local = runBattle({ seed: view.battle.seed, tactics, engine: view.battle.engine });
            expect(local.winner).toBe(view.result.winner);
            expect(local.sides.map((s) => s.life)).toEqual(view.result.life);
        }
    });

    it('前のサーバーが返す版1の記録も、今の画面で流せる', () => {
        const record = { engine: 1, seed: 5, tactics: [BUILTIN.offense, BUILTIN.random] };
        expect(hashBattle(advanceTo(battleFromRecord(record), Infinity))).toBe(hashBattle(runBattle(record)));
    });

    it('抜けた人の席の CPU は今の版として数える', async () => {
        const a = await startWithCpu('offense');
        await a.send('command', { command: { type: 'submit', tactic: encodeTactic(BUILTIN.random), engine: 2 } });
        expect(a.last('state').view.battle.engine).toBe(2);
    });

    it('オンラインでは、兵器の強化を外して持つ', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお', 'あか']);
        await a.send('start');
        await submit(a, { ...BUILTIN.sample, boost: { tank: { life: 3 } } });
        expect(a.last('state').view.mine).toBe(encodeTactic(BUILTIN.sample));
    });

    it('壊れた戦術・二度目の提出は断る', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお', 'あか']);
        await a.send('start');
        await a.send('command', { command: { type: 'submit', tactic: 'AAAA' } });
        expect(a.last('error')).toBeTruthy();
        await submit(a, BUILTIN.sample);
        const errors = a.all('error').length;
        await submit(a, BUILTIN.offense);
        expect(a.all('error').length).toBe(errors + 1);
    });

    it('人間1人＋CPU では始められない（CPU は人数合わせ）', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお']);
        await a.send('addCpu');
        await a.send('start');
        expect(a.last('error').code).toBe('need_humans');
    });

    it('抜けた人の席の CPU は、ロビーで選んだ組み込みの戦術を出す', async () => {
        const a = await startWithCpu('offense');
        expect(a.last('state').view.players[1].submitted).toBe(true);
        await submit(a, BUILTIN.random);
        const view = a.last('state').view;
        expect(view.battle.tactics[1]).toBe(encodeTactic(cpuTactic('offense')));
        expect(view.wins[1]).toBe(1);
    });

    it('再戦では勝ち数を引き継ぐ（全員が「もう1回」を押したら始まる）', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('start');
        await submit(a, BUILTIN.offense);
        await submit(b, BUILTIN.random);
        expect(a.last('state').view.wins).toEqual([1, 0]);
        await a.send('ready', { ready: true });
        expect(a.last('state').view.phase).toBe('over');
        await b.send('ready', { ready: true });
        expect(a.last('state').view.phase).toBe('submit');
        expect(a.last('state').view.wins).toEqual([1, 0]);
    });

    it('守り・easy・normal・strong など旧い強さの id を選んでも、今の3段階に読み替える', async () => {
        for (const [old, expected] of [['defense', cpuTactic('offense')], ['easy', BUILTIN.random], ['normal', BUILTIN.sample], ['strong', cpuTactic('offense')]]) {
            const a = await startWithCpu(old);
            await submit(a, BUILTIN.random);
            expect(a.last('state').view.battle.tactics[1], old).toBe(encodeTactic(expected));
        }
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお']);
        await expect(a.send('setSettings', { settings: { cpu: 'bogus' } })).rejects.toThrow('CPU の戦術が正しくありません');
    });

    it('名前を変える前の CPU の id を選んでも、今の戦術に読み替える', async () => {
        const a = await startWithCpu('kazuki');
        await submit(a, BUILTIN.random);
        expect(a.last('state').view.battle.tactics[1]).toBe(encodeTactic(cpuTactic('offense')));
    });
});
