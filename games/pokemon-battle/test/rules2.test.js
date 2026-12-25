import { describe, it, expect } from 'vitest';
import Game, { normalizeTeam, downgradeTeam } from '../public/js/game.js';
import { SPECIES, MOVES, MAPS2, DEFAULT_RULES2, W, H, poolOf, statsOf } from '../public/js/data.js';
import { calcDamage } from '../public/js/damage.js';
import { reachable, key, rangeOf, forecast, planTactics } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCommand, cpuTeam, LEVELS } from '../public/js/cpu-player.js';
import { loadTeam } from '../public/js/team.js';
import { team, TEAM_B, put, faintAllBut, snapshot } from './helpers.js';

const team2 = (ids) => team(ids, DEFAULT_RULES2).map(t => ({ ...t, moves: [...SPECIES[t.id].set] }));

function battle({ seed = 1, map = 0, a = team2(), b = team2(TEAM_B) } = {}) {
    const game = new Game([{ name: 'A' }, { name: 'B' }], { seed, map, first: 0, rules: 2 });
    expect(game.applyCommand(0, { type: 'team', team: a }), game.lastError).toBe(true);
    expect(game.applyCommand(1, { type: 'team', team: b }), game.lastError).toBe(true);
    return game;
}
const wait = (game, seat, i) => {
    const u = game.sides[seat].units[i];
    return game.applyCommand(seat, { type: 'act', unit: i, to: { x: u.x, y: u.y }, move: null, target: null });
};
const act = (game, seat, unit, moveId, target = null) => {
    const u = game.sides[seat].units[unit];
    u.moves[0] = moveId;
    return game.applyCommand(seat, { type: 'act', unit, to: { x: u.x, y: u.y }, move: 0, target });
};

describe('版1はそのまま', () => {
    it('版を省いた対戦は、技2つ・追加効果や状態の項目なし', () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }], { seed: 2 });
        game.applyCommand(0, { type: 'team', team: team() });
        game.applyCommand(1, { type: 'team', team: team(TEAM_B) });
        expect(game.sides[0].units[0].moves).toHaveLength(2);
        expect(game.sides[0].units[0]).not.toHaveProperty('status');
        expect(createGameView(game, 0)).not.toHaveProperty('ver');
        expect(normalizeTeam(team2())).toBe(null);
    });
});

describe('版2の編成', () => {
    it('技4つ。版1の形（技2つ）は、選んだ技を残して4つにする', () => {
        expect(normalizeTeam(team2(), 2)).toBeTruthy();
        const old = team();
        old[0].moves = ['dragonclaw', 'fireblast'];
        const up = normalizeTeam(old, 2);
        expect(up[0].moves).toHaveLength(4);
        expect(up[0].moves.slice(0, 2)).toEqual(['dragonclaw', 'fireblast']);
        expect(normalizeTeam(downgradeTeam(up))).toBeTruthy();
        for (const [id, sp] of Object.entries(SPECIES)) {
            expect(sp.set).toHaveLength(4);
            expect(sp.set.every(m => poolOf(id, 2).includes(m))).toBe(true);
        }
    });

    it('保存した版1の編成を読み替える', () => {
        const store = new Map([['pokemon-battle.team', JSON.stringify(team())]]);
        globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
        try {
            const loaded = loadTeam();
            expect(loaded.map(t => t.id)).toEqual(team().map(t => t.id));
            expect(loaded.every(t => t.moves.length === 4)).toBe(true);
        } finally {
            delete globalThis.localStorage;
        }
    });
});

describe('版2の効果', () => {
    it('タイプ一致は1.5倍、やけどは物理が半分、能力の段階で増える', () => {
        const u = { stats: statsOf('machamp'), types: ['fighting'] };
        const d = { stats: statsOf('snorlax'), types: ['normal'] };
        const base = calcDamage(u, d, 'brickbreak', 1, 2).damage;
        expect(base).toBe(Math.floor(75 * (u.stats.atk / d.stats.def) * 0.27 * 1.5 * 2));
        expect(calcDamage({ ...u, status: 'brn' }, d, 'brickbreak', 1, 2).damage).toBeLessThan(base * 0.55);
        expect(calcDamage({ ...u, stages: { atk: 2 } }, d, 'brickbreak', 1, 2).damage).toBeGreaterThanOrEqual(base * 2 - 1);
    });

    it('どく・もうどく・やけどは、自分のフェイズの終わりに減る', () => {
        const game = battle();
        const [a, b, c] = game.sides[0].units;
        a.status = 'psn';
        b.status = 'tox';
        c.status = 'brn';
        game.applyCommand(0, { type: 'end' });
        expect(a.maxHp - a.hp).toBe(Math.floor(a.maxHp / 8));
        expect(b.maxHp - b.hp).toBe(Math.floor(b.maxHp / 16));
        expect(c.maxHp - c.hp).toBe(Math.floor(c.maxHp / 12));
    });

    it('こおりは3回めの自分のフェイズには必ずとける。まひは移動力が下がる', () => {
        const game = battle();
        const u = game.sides[1].units[0];
        u.status = 'frz';
        for (let i = 0; i < 3; i++) {
            game.applyCommand(0, { type: 'end' });
            if (u.status === 'frz') expect(u.acted).toBe(true);
            game.applyCommand(1, { type: 'end' });
        }
        expect(u.status).toBe(null);
        const me = game.sides[0].units[0];
        const before = reachable(game, 0, 0).size;
        me.status = 'par';
        expect(reachable(game, 0, 0).size).toBeLessThan(before);
    });

    it('能力を上げる・回復する・まもる（続けては使えない）', () => {
        const game = battle();
        const [a, b, c] = game.sides[0].units;
        expect(act(game, 0, 0, 'swordsdance'), game.lastError).toBe(true);
        expect(a.stages.atk).toBe(2);
        b.hp = 10;
        expect(act(game, 0, 1, 'recover')).toBe(true);
        expect(b.hp).toBe(10 + Math.floor(b.maxHp / 2));
        expect(act(game, 0, 2, 'protect')).toBe(true);
        game.applyCommand(0, { type: 'end' });
        const foe = game.sides[1].units[0];
        put(game, 1, 0, c.x, c.y - 1);
        const hp = c.hp;
        expect(act(game, 1, 0, 'dragonclaw', 2), game.lastError).toBe(true);
        expect(c.hp).toBe(hp);
        expect(game.events.some(e => e.guarded)).toBe(true);
        expect(foe.acted).toBe(true);
        game.applyCommand(1, { type: 'end' });
        expect(c.guard).toBe(false);
        expect(act(game, 0, 2, 'protect')).toBe(false);
        expect(act(game, 0, 0, 'swordsdance', 0)).toBe(false);
    });

    it('能力の変化は、上げたフェイズのあと、自分のフェイズの終わりごとに1段階ずつ戻る', () => {
        const game = battle();
        const u = game.sides[0].units[0];
        const foe = game.sides[1].units[0];
        expect(act(game, 0, 0, 'swordsdance'), game.lastError).toBe(true);
        foe.stages.def = -1;
        const seen = [];
        for (let n = 0; n < 3; n++) {
            game.applyCommand(0, { type: 'end' });
            seen.push(u.stages.atk);
            game.applyCommand(1, { type: 'end' });
        }
        expect(seen).toEqual([2, 1, 0]);
        expect(foe.stages.def).toBe(0);
    });

    it('状態異常の技は、効かないタイプには効かない', () => {
        const game = battle();
        const t = game.sides[1].units[0]; // ガブリアス（じめん）
        put(game, 1, 0, 1, 7);
        for (let n = 0; n < 20 && !game.sides[0].units[0].acted; n++) act(game, 0, 0, 'thunderwave', 0);
        expect(t.status).toBe(null);
    });

    it('草むらは命中が下がり、高台は射程が伸び、水は移動が重い', () => {
        const game = battle({ map: 0 });
        const t = game.sides[1].units[0];
        const [gx, gy] = game.map.grass[0];
        put(game, 1, 0, gx, gy);
        expect(forecast(game, 0, 0, 0, 0).acc).toBe(75);
        expect(t.x).toBe(gx);
        const high = battle({ map: 1 });
        const [hx, hy] = high.map.high[0];
        expect(rangeOf(high, 'flamethrower', { x: hx, y: hy })).toBe(3);
        expect(rangeOf(high, 'firepunch', { x: hx, y: hy })).toBe(1);
        const wet = battle({ map: 3 });
        const snorlax = 4;
        put(wet, 0, snorlax, 0, 5);
        expect(reachable(wet, 0, snorlax).get(key({ x: 0, y: 4 })).steps).toBe(2);
    });

    it('反動で自分が全員たおれたら、相手の勝ち', () => {
        const game = battle();
        faintAllBut(game, 0, [3]); // ピカチュウ
        const u = game.sides[0].units[3];
        u.hp = 1;
        put(game, 1, 0, 0, 0);
        put(game, 1, 1, u.x, u.y - 1); // サーナイト
        expect(act(game, 0, 3, 'wildcharge', 1), game.lastError).toBe(true);
        if (game.events[0].hit) expect(game.result).toMatchObject({ winner: 1, reason: 'ko' });
    });

    it('どのマップも点対称で、重ならず、最初の並びをふさがない', () => {
        for (const map of MAPS2) {
            const all = [...map.blocks, ...map.grass, ...map.water, ...map.high];
            expect(new Set(all.map(String)).size, map.name).toBe(all.length);
            expect(all.every(([x, y]) => x >= 0 && x < W && y > 0 && y < H - 1), map.name).toBe(true);
            for (const list of [map.blocks, map.grass, map.water, map.high]) {
                expect(list.every(([x, y]) => list.some(([a, b]) => a === W - 1 - x && b === H - 1 - y)), map.name).toBe(true);
            }
        }
    });

    it('戦術ルールの新しい条件と行動', () => {
        const game = battle();
        const u = game.sides[0].units[0];
        u.moves = ['flamethrower', 'airslash', 'swordsdance', 'roost'];
        u.rules = [{ cond: 'always', act: 'support' }];
        expect(planTactics(game, 0, 0)).toMatchObject({ move: 2, target: null });
        u.rules = [{ cond: 'always', act: 'heal' }];
        u.hp = 10;
        expect(planTactics(game, 0, 0)).toMatchObject({ move: 3, target: null });
        u.rules = [{ cond: 'canKo', act: 'weakest' }];
        game.sides[1].units[0].hp = 1;
        put(game, 1, 0, 1, 7);
        expect(planTactics(game, 0, 0)).toMatchObject({ rule: 0, target: 0 });
    });
});

describe('版2の自動対局', () => {
    it.each([1, 2, 3, 4, 5, 6])('CPU の手はいつも通り、最後まで進み、記録から再現できる（シード %i）', (seed) => {
        const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed, rules: 2 });
        let steps = 0;
        while (!game.isOver() && steps++ < 3000) {
            const seat = game.actors()[0];
            const level = LEVELS[(seed + seat) % 3];
            const before = snapshot(game);
            const command = chooseCommand(game, seat, level);
            expect(snapshot(game)).toBe(before);
            expect(game.applyCommand(seat, command), `${game.lastError} ${JSON.stringify(command)}`).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });

    it('ビューに、シードと相手の戦術ルールを入れない', () => {
        const game = battle();
        const view = createGameView(game, 0);
        expect(view.ver).toBe(2);
        expect(view.sides[1].units[0].rules).toBe(null);
        expect(JSON.stringify(view)).not.toMatch(/"(seed|random|teams)"/);
        view.sides[0].units[0].stages.atk = 6;
        expect(game.sides[0].units[0].stages.atk).toBe(0);
    });

    it('CPU の手持ちは版2で技4つ', () => {
        expect(normalizeTeam(cpuTeam(7, 1, 'strong', 2), 2)).toBeTruthy();
        expect(Object.values(MOVES).length).toBeGreaterThan(49);
    });
});
