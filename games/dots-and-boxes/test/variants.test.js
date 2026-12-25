import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView, stateFromView } from '../public/js/game-view.js';
import definition from '../server/src/game-definition.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import { createState, geometry, applyAction, legalActions, completes, gives } from '../public/js/rules.js';
import { runCpuStep, suggest, PROFILES, MISERE_SEARCH_EDGES } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const h = (size, r, c) => r * size + c;
const v = (size, r, c) => size * (size + 1) + r * (size + 1) + c;
const humans = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isCPU: false }));
const cpus = (n) => Array.from({ length: n }, (_, i) => ({ name: `C${i}`, isCPU: true }));

// 引いた線の一覧から、盤の状態を作る（引いた人は誰でもよい。4辺そろったマスは席1 のもの）
function build(size, edges, { current = 0, players = 2, misere = false } = {}) {
    const s = createState({ size, players, first: current, misere });
    const g = geometry(size);
    for (const e of edges) {
        s.edges[e] = 0;
        g.edgeBoxes[e].forEach(b => { s.sides[b]++; });
    }
    s.drawn = edges.length;
    s.sides.forEach((n, b) => {
        if (n === 4) {
            s.boxes[b] = 1;
            s.scores[1]++;
        }
    });
    return s;
}

// 手を決めずに、でたらめな線で最後まで進める（同じ線の並びを、設定違いのゲームに送るため）
function randomLines(size, players, seed) {
    const random = createRandom(seed);
    let s = createState({ size, players, first: 0 });
    const lines = [];
    while (!s.result) {
        const actions = legalActions(s);
        const e = actions[Math.floor(random() * actions.length)].e;
        lines.push(e);
        s = applyAction(s, { type: 'line', e });
    }
    return lines;
}

describe('逆ルールの勝ち負け', () => {
    it.each([[2, 3], [3, 3], [4, 4], [2, 5]])('%i人・%i×%i：同じ線の並びで、ふつうは最多、逆ルールは最少が勝ち', (players, size) => {
        for (let seed = 1; seed <= 6; seed++) {
            const lines = randomLines(size, players, seed);
            let plain = createState({ size, players, first: 0 });
            let misere = createState({ size, players, first: 0, misere: true });
            for (const e of lines) {
                plain = applyAction(plain, { type: 'line', e });
                misere = applyAction(misere, { type: 'line', e });
                // 手番の回り方（四角を取ったら続ける）は、ルールで変わらない
                expect(misere.current).toBe(plain.current);
                expect(misere.scores).toEqual(plain.scores);
            }
            const { scores } = plain;
            expect(plain.result.winners).toEqual(scores.map((s, i) => (s === Math.max(...scores) ? i : -1)).filter(i => i >= 0));
            expect(misere.result.winners).toEqual(scores.map((s, i) => (s === Math.min(...scores) ? i : -1)).filter(i => i >= 0));
            expect(misere.result.scores).toEqual(scores);
        }
    });

    it('同数なら同点。取らなければ取れる四角を残して、別の線を引いてもよい（取る決まりはない）', () => {
        // 3×3 の左上のマス0 に3辺（上・左・下）。右の辺 v(3,0,1) を引けば取れるが、ほかの線を引いてもよい
        const edges = [h(3, 0, 0), v(3, 0, 0), h(3, 1, 0)];
        const s = build(3, edges, { misere: true });
        expect(completes(s, v(3, 0, 1))).toEqual([0]);
        const other = h(3, 3, 2);
        const after = applyAction(s, { type: 'line', e: other });
        expect(after.current).toBe(1);        // 取らなかったので、手番は相手へ
        expect(after.scores).toEqual([0, 0]);
        const took = applyAction(s, { type: 'line', e: v(3, 0, 1) });
        expect(took.current).toBe(0);         // 取ったら、続けて引く（逆ルールでも同じ）
        expect(took.scores).toEqual([1, 0]);
    });

    it('ゲーム：設定は記録に残り、決着で勝者は最少の人。ビューと出来事も合う', () => {
        const game = new Game(humans(2), { seed: 7, size: 3, misere: true });
        expect(game.options).toEqual({ seed: 7, size: 3, misere: true });
        expect(game.misere).toBe(true);
        while (!game.isOver()) {
            const e = game.legalActions()[0].e;
            expect(game.applyCommand(game.current, { type: 'line', e })).toBe(true);
        }
        const [a, b] = game.state.scores;
        expect(game.winners).toEqual(a === b ? [0, 1] : a < b ? [0] : [1]);
        const view = createGameView(game, 0);
        expect([view.misere, view.over, view.winners]).toEqual([true, true, game.winners]);
        expect(game.events.at(-1)).toMatchObject({ type: 'end', winners: game.winners });
        expect(stateFromView(view).misere).toBe(true);
        // 記録から再現
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(again.winners).toEqual(game.winners);
        expect(again.misere).toBe(true);
    });

    it('おかしな設定は作れない', () => {
        expect(() => new Game(humans(2), { misere: 'yes' })).toThrow();
        expect(() => new Game(humans(2), { misere: 1 })).toThrow();
    });
});

describe('既定のままなら従来と同じ', () => {
    it('設定にも状態にも逆ルールの印が入らず、同じ線の並びが同じ結果になる', () => {
        const game = new Game(humans(2), { seed: 3, size: 4 });
        const explicit = new Game(humans(2), { seed: 3, size: 4, misere: false });
        expect(game.options).toEqual({ seed: 3, size: 4 });
        expect(explicit.options).toEqual({ seed: 3, size: 4 });
        expect(game.misere).toBe(false);
        expect('misere' in game.state).toBe(false);
        const view = createGameView(game, 0);
        expect(view.misere).toBe(false);
        expect(view.options).toEqual({ seed: 3, size: 4 });
        for (const e of randomLines(4, 2, 9)) {
            if (game.isOver()) break;
            expect(game.applyCommand(game.current, { type: 'line', e })).toBe(true);
            expect(explicit.applyCommand(explicit.current, { type: 'line', e })).toBe(true);
        }
        expect(explicit.winners).toEqual(game.winners);
        expect(explicit.state.scores).toEqual(game.state.scores);
        expect(game.persist().options).toEqual({ seed: 3, size: 4 });
    });

    it('CPU（ふつうのルール）の手は、これまでと同じ：取れる四角を取る', () => {
        for (const kind of ['normal', 'strong']) {
            const g = new Game(cpus(2), { seed: 1, size: 3 });
            g.state = build(3, [h(3, 0, 0), v(3, 0, 0), h(3, 1, 0)]);
            expect(runCpuStep(g, 0, PROFILES[kind])).toBe(true);
            expect(g.state.scores[0], kind).toBe(1);
        }
    });
});

describe('CPU（逆ルール）', () => {
    // 3×3：マス0 に3辺（取れる）。安全な線（3 辺目を作らない線）はたくさん残っている
    const offer = () => build(3, [h(3, 0, 0), v(3, 0, 0), h(3, 1, 0)], { misere: true });

    it.each(['easy', 'normal', 'strong'])('%s：取らずに済むのに、四角を取ることはほとんどない', (kind) => {
        let took = 0;
        const runs = 30;
        for (let seed = 1; seed <= runs; seed++) {
            const game = new Game(cpus(2), { seed, size: 3, misere: true });
            game.state = offer();
            expect(runCpuStep(game, 0, PROFILES[kind])).toBe(true);
            if (game.state.scores[0] > 0) took++;
        }
        // やさしいは 1 割ほど取る。ふつう・つよいは取らない
        expect(took).toBeLessThanOrEqual(kind === 'easy' ? 8 : 0);
    });

    // 終盤を、ルールだけで最後まで読んだ最善の値：これから先の（ほかの人の四角 − perspective の人の四角）。
    // 同じ線の組み合わせでも、これまでの得点は違うので、先の分だけを数えて覚える
    function solve(state, perspective, memo = new Map()) {
        if (state.result) return 0;
        const key = `${state.current}|${state.edges.map(o => (o < 0 ? 0 : 1)).join('')}`;
        if (memo.has(key)) return memo.get(key);
        const values = legalActions(state).map(a => {
            const gained = completes(state, a.e).length;
            return (state.current === perspective ? -gained : gained) + solve(applyAction(state, a), perspective, memo);
        });
        const result = state.current === perspective ? Math.max(...values) : Math.min(...values);
        memo.set(key, result);
        return result;
    }

    // 線 e を引く手の値（その手で取る四角も数える）
    const valueOf = (state, seat, e) => -completes(state, e).length + solve(applyAction(state, { type: 'line', e }), seat);

    it('つよいは、残りが少ない終盤を最後まで読んで、最善の手を選ぶ（ルールだけで読んだ最善と一致）', () => {
        expect(MISERE_SEARCH_EDGES).toBeGreaterThanOrEqual(12);
        let checked = 0;
        for (let seed = 1; seed <= 24; seed++) {
            const random = createRandom(seed);
            const game = new Game(cpus(2), { seed, size: 3, misere: true });
            // 残りの線が 11 本になるまで、でたらめに進める
            while (game.state.edges.length - game.state.drawn > 11) {
                const actions = game.legalActions();
                game.applyCommand(game.current, { type: 'line', e: actions[Math.floor(random() * actions.length)].e });
            }
            const seat = game.current;
            const best = Math.max(...legalActions(game.state).map(a => valueOf(game.state, seat, a.e)));
            const probe = new Game(cpus(2), { seed, size: 3, misere: true });
            probe.state = game.state;
            expect(runCpuStep(probe, seat, PROFILES.strong)).toBe(true);
            const played = probe.commands.at(-1).command.e;
            expect(valueOf(game.state, seat, played), `seed ${seed}`).toBe(best);
            // ヒントも同じ最善
            const hint = suggest(game, seat);
            expect(valueOf(game.state, seat, hint.e), `hint ${seed}`).toBe(best);
            checked++;
        }
        expect(checked).toBe(24);
    });

    it('強さの順：つよい・ふつうは、やさしいに勝ち越す。止まらずに終わる', () => {
        const strong = runMatches({ games: 10, profiles: ['strong', 'easy'], size: 3, misere: true });
        expect(strong.stuck + strong.long).toBe(0);
        expect(strong.wins[0]).toBeGreaterThanOrEqual(8);
        const normal = runMatches({ games: 10, profiles: ['normal', 'easy'], size: 4, misere: true });
        expect(normal.stuck + normal.long).toBe(0);
        expect(normal.wins[0]).toBeGreaterThanOrEqual(8);
        const strongNormal = runMatches({ games: 10, profiles: ['strong', 'normal'], size: 4, misere: true });
        expect(strongNormal.wins[0]).toBeGreaterThanOrEqual(7);
    });

    it('3〜4人でも、どの強さでも、終わりまで進む', () => {
        for (const [n, size] of [[3, 3], [4, 4]]) {
            const r = runMatches({ games: 4, profiles: ['strong', 'normal', 'easy', 'normal'].slice(0, n), size, misere: true });
            expect(r.stuck + r.long).toBe(0);
        }
    });

    it('取らされる四角が多いほど悪い：最後の1マスだけ残った局面で、取らずに済む線がなければ取る', () => {
        // 3×3 を、マス0 だけ残して全部の線を引いた局面を作る（マス0 の右辺だけ残す）。引ける線は1本だけ
        const all = Array.from({ length: 24 }, (_, i) => i).filter(e => e !== v(3, 0, 1));
        const game = new Game(cpus(2), { seed: 1, size: 3, misere: true });
        game.state = build(3, all, { misere: true });
        expect(gives(game.state, v(3, 0, 1))).toBe(0);
        expect(runCpuStep(game, 0, PROFILES.strong)).toBe(true);
        expect(game.isOver()).toBe(true);
    });
});

describe('オンラインの部屋の設定（逆ルール）', () => {
    it('既定はふつう。検査は standard・misere のどちらかで、知らない値は今の設定のまま', () => {
        expect(definition.settings.defaults()).toEqual({ level: 'normal', size: 4, rule: 'standard', shape: 'square', clock: 'none' });
        expect(definition.settings.validate({ rule: 'misere' }, { level: 'normal', size: 4, rule: 'standard' }).rule).toBe('misere');
        expect(definition.settings.validate({ rule: 'x' }, { level: 'normal', size: 4, rule: 'misere' }).rule).toBe('misere');
        expect(definition.settings.validate({ level: 'easy' }, { level: 'normal', size: 4, rule: 'misere' })).toEqual({ level: 'easy', size: 4, rule: 'misere', shape: 'square', clock: 'none' });
        // 古い部屋（rule がない設定）は、ふつうのルール
        expect(definition.settings.validate({}, { level: 'normal', size: 4 }).rule).toBe('standard');
    });

    it('設定どおりのゲームを作る。既定なら、設定に逆ルールの項目を入れない。保存と復元で同じ', () => {
        const players = [{ name: 'A' }, { name: 'B', isCPU: true }];
        const plain = definition.create({ players, random: createRandom(5), settings: definition.settings.defaults() });
        expect('misere' in plain.options).toBe(false);
        const game = definition.create({ players, random: createRandom(5), settings: { level: 'strong', size: 3, rule: 'misere' } });
        expect([game.options.size, game.options.misere, game.level]).toEqual([3, true, 'strong']);
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect([restored.options.misere, restored.level]).toEqual([true, 'strong']);
        expect(definition.view(restored, 0, { since: 0 }).misere).toBe(true);
    });

    it('部屋の CPU は、逆ルールで終わりまで打つ', () => {
        const game = definition.create({ players: cpus(2), random: createRandom(8), settings: { level: 'normal', size: 3, rule: 'misere' } });
        let steps = 0;
        while (!definition.isOver(game) && definition.cpu.needsStep(game) && steps++ < 100) definition.cpu.step(game);
        expect(definition.isOver(game)).toBe(true);
    });

    it('ロビーで決めた逆ルールで始まり、両方の端末のビューに届く', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('setSettings', { settings: { rule: 'misere', size: 3 } });
        expect(b.last('lobby').settings).toMatchObject({ rule: 'misere', size: 3 });
        await a.send('start');
        expect(a.last('state').view.misere).toBe(true);
        expect(b.last('state').view.misere).toBe(true);
        await a.send('backToLobby');
        await a.send('setSettings', { settings: { rule: 'bad' } });
        expect(b.last('lobby').settings.rule).toBe('misere');
    });
});
