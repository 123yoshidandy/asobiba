import { describe, it, expect } from 'vitest';
import { generate, effortOf, countSolutions, solvesByLogic, geometry, evaluate, diagnose, SIZES, LINE, CROSS, GENERATOR_VERSION } from '../public/js/puzzles/country-road/logic.js';
import countryRoad from '../public/js/puzzles/country-road/index.js';
import examples from '../public/js/puzzles/country-road/examples.js';
import { createRandom, randomInt } from '../public/js/random.js';
import { replay } from '../public/js/session.js';

// マスの並び（輪）を、線の辺の配列にする
const loopOf = (width, height, ring) => {
    const geo = geometry(width, height);
    const lines = new Array(geo.edgeCount).fill(0);
    ring.forEach((cell, i) => {
        const next = ring[(i + 1) % ring.length];
        lines[geo.vertexEdges[cell].find(edge => geo.edgeEnds[edge].includes(next))] = 1;
    });
    return lines;
};

// 4×3 を、上の2行（A）と下の1行（B）の国に分けた問題。外まわりを1周する輪が解
const RING = [0, 1, 2, 3, 7, 11, 10, 9, 8, 4];
const base = { width: 4, height: 3, rooms: [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1], clues: [6, 4] };

// ルールを、evaluate とは別に書いた判定（総当たりの確かめ用）。lines は辺ごとの 0・1。輪を1周たどって、国に入った回数を数える
function referenceOk(puzzle, lines) {
    const { width, height, rooms, clues } = puzzle;
    const geo = geometry(width, height);
    const cells = width * height;
    const deg = new Array(cells).fill(0);
    lines.forEach((v, edge) => { if (v) geo.edgeEnds[edge].forEach(c => { deg[c]++; }); });
    if (deg.some(d => d !== 0 && d !== 2)) return false;
    const visited = deg.map(d => d === 2);
    if (!visited.some(Boolean)) return false;
    // 1つの輪：1周たどったマスが、通るマスのすべて
    const ring = [];
    let at = visited.indexOf(true);
    let from = -1;
    do {
        ring.push(at);
        const edge = geo.vertexEdges[at].find(x => lines[x] && x !== from);
        at = geo.edgeEnds[edge][0] === at ? geo.edgeEnds[edge][1] : geo.edgeEnds[edge][0];
        from = edge;
    } while (at !== ring[0]);
    if (ring.length !== visited.filter(Boolean).length) return false;
    // どの国も、入るのはちょうど1回。数字があれば、通るマスはその数
    const entered = clues.map(() => 0);
    const passed = clues.map(() => 0);
    ring.forEach((cell, i) => {
        passed[rooms[cell]]++;
        if (rooms[cell] !== rooms[ring[(i + ring.length - 1) % ring.length]]) entered[rooms[cell]]++;
    });
    if (entered.some(x => x !== 1) || clues.some((clue, r) => clue > 0 && passed[r] !== clue)) return false;
    for (const [a, b] of geo.edgeEnds) if (rooms[a] !== rooms[b] && !visited[a] && !visited[b]) return false;
    return true;
}

// 盤の上のすべての輪（単純閉路）を、辺の配列で列挙する
function allCycles(width, height) {
    const geo = geometry(width, height);
    const cycles = [];
    const cells = width * height;
    for (let start = 0; start < cells; start++) {
        const path = [start];
        const used = new Set([start]);
        const walk = () => {
            const at = path[path.length - 1];
            for (const n of geo.neighbors[at]) {
                if (n === start && path.length >= 4 && path[1] < at) {
                    // 同じ輪を向きと始点違いで数えない：最小のマスから始め、2番目のマスが最後のマスより小さい向きだけ
                    const lines = new Array(geo.edgeCount).fill(0);
                    path.forEach((c, i) => {
                        const next = path[(i + 1) % path.length];
                        lines[geo.vertexEdges[c].find(edge => geo.edgeEnds[edge].includes(next))] = 1;
                    });
                    cycles.push(lines);
                } else if (n > start && !used.has(n)) {
                    used.add(n);
                    path.push(n);
                    walk();
                    path.pop();
                    used.delete(n);
                }
            }
        };
        walk();
    }
    return cycles;
}

describe('カントリーロードのロジック', () => {
    it('盤面の形：辺の数と、マスから出る辺・となりのマス（上・右・下・左）', () => {
        const geo = geometry(3, 2);
        expect(geo.edgeCount).toBe(7);
        expect(geo.cellEdges[0]).toEqual([-1, 0, 4, -1]);
        expect(geo.cellEdges[4]).toEqual([5, 3, -1, 2]);
        expect(geo.next[0]).toEqual([-1, 1, 3, -1]);
    });

    it('すべての国を、数字どおりに通る1つの輪が解', () => {
        expect(evaluate(base, loopOf(4, 3, RING))).toBe(true);
        // 輪が途切れていれば解でない
        const open = loopOf(4, 3, RING);
        open[0] = 0;
        expect(evaluate(base, open)).toBe(false);
        // 数字より多く通る
        expect(evaluate({ ...base, clues: [5, 4] }, loopOf(4, 3, RING))).toBe(false);
        // 数字がなければ、何マスでもよい
        expect(evaluate({ ...base, clues: [0, 0] }, loopOf(4, 3, RING))).toBe(true);
    });

    it('どの国も1マス以上は通る', () => {
        const puzzle = { width: 4, height: 2, rooms: [0, 0, 1, 1, 0, 0, 1, 1], clues: [0, 0] };
        expect(evaluate(puzzle, loopOf(4, 2, [0, 1, 5, 4]))).toBe(false);
        expect(evaluate(puzzle, loopOf(4, 2, [0, 1, 2, 3, 7, 6, 5, 4]))).toBe(true);
    });

    it('輪は、どの国も1回だけ通る（同じ国に戻ると解でない。国が1つの盤に解はない）', () => {
        // 真ん中の国を、上と下で2回通る
        const twice = { width: 4, height: 3, rooms: [0, 1, 1, 2, 0, 1, 1, 2, 0, 1, 1, 2], clues: [0, 0, 0] };
        expect(evaluate(twice, loopOf(4, 3, RING))).toBe(false);
        // 上と下を別の国に分けて、真ん中の通らないマスを上の国に入れれば、どの国も1回
        const once = { ...twice, rooms: [0, 1, 1, 2, 0, 1, 1, 2, 0, 3, 3, 2], clues: [0, 0, 0, 0] };
        expect(evaluate(once, loopOf(4, 3, RING))).toBe(true);
        const single = { width: 3, height: 3, rooms: new Array(9).fill(0), clues: [0] };
        expect(evaluate(single, loopOf(3, 3, [0, 1, 4, 3]))).toBe(false);
        expect(countSolutions(single).count).toBe(0);
    });

    it('同じ国の中なら、輪が通らないマスが、分かれていても、となり合っていてもよい', () => {
        // 右の国の通らないマスは、真ん中の1マスと、右上の角に分かれる
        const puzzle = { width: 4, height: 3, rooms: [0, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1], clues: [0, 0] };
        const ring = [0, 1, 2, 6, 7, 11, 10, 9, 8, 4];
        expect(evaluate(puzzle, loopOf(4, 3, ring))).toBe(true);
        // 真ん中の2マスが、となり合う
        expect(evaluate({ ...base, clues: [0, 0] }, loopOf(4, 3, RING))).toBe(true);
    });

    it('別の国の、輪が通らないマスどうしは、となり合えない', () => {
        const apart = { width: 4, height: 3, rooms: [0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1], clues: [5, 5] };
        expect(evaluate(apart, loopOf(4, 3, RING))).toBe(false);
        // となり合うのが同じ国なら、よい
        expect(evaluate(base, loopOf(4, 3, RING))).toBe(true);
    });

    it('総当たりと合う：小さい盤の、すべての輪を試して、解の数が一致する', () => {
        const cycles = allCycles(4, 4);
        expect(cycles.length).toBe(213);
        const random = createRandom(77);
        for (let trial = 0; trial < 200; trial++) {
            // でたらめな国の分け方（種のマスから、となりへ広げる）と数字
            const roomTotal = 3 + randomInt(random, 4);
            const rooms = new Array(16).fill(-1);
            const geo = geometry(4, 4);
            for (let r = 0; r < roomTotal; r++) rooms[randomInt(random, 16)] = rooms[randomInt(random, 16)] >= 0 ? rooms[randomInt(random, 16)] : r;
            // 種が足りなければ空きマスに置く
            const present = new Set(rooms.filter(x => x >= 0));
            for (let r = 0; r < roomTotal; r++) if (!present.has(r)) { const free = rooms.indexOf(-1); if (free >= 0) rooms[free] = r; }
            for (let guard = 0; guard < 64 && rooms.includes(-1); guard++) {
                const cell = randomInt(random, 16);
                if (rooms[cell] >= 0) continue;
                const near = geo.neighbors[cell].filter(n => rooms[n] >= 0);
                if (near.length) rooms[cell] = rooms[near[randomInt(random, near.length)]];
            }
            if (rooms.includes(-1)) continue;
            // 使われている国の番号を詰める
            const ids = [...new Set(rooms)];
            const packed = rooms.map(x => ids.indexOf(x));
            const clues = ids.map(() => (random() < 0.6 ? 1 + randomInt(random, 4) : 0));
            const puzzle = { width: 4, height: 4, rooms: packed, clues };
            const expected = cycles.filter(lines => referenceOk(puzzle, lines)).length;
            const result = countSolutions(puzzle, 1000);
            expect(result.count, JSON.stringify(puzzle)).toBe(expected);
        }
    });

    it('総当たりと合う：輪に沿って国を分けた盤（解が1つ・2つ以上のものを含む）でも、解の数が一致する', () => {
        const cycles = allCycles(4, 4);
        const geo = geometry(4, 4);
        const random = createRandom(77);
        // 輪のマスを、通る順に並べる
        const ringOf = (lines) => {
            const ring = [];
            let at = geo.vertexEdges.findIndex(edges => edges.some(edge => lines[edge]));
            let from = -1;
            do {
                ring.push(at);
                const edge = geo.vertexEdges[at].find(x => lines[x] && x !== from);
                at = geo.edgeEnds[edge].find(cell => cell !== at);
                from = edge;
            } while (at !== ring[0]);
            return ring;
        };
        const found = { none: 0, one: 0, many: 0 };
        for (let trial = 0; trial < 200; trial++) {
            const ring = ringOf(cycles[randomInt(random, cycles.length)]);
            const total = Math.min(2 + randomInt(random, 4), ring.length);
            const rooms = new Array(16).fill(-1);
            ring.forEach((cell, i) => { rooms[cell] = Math.floor(i * total / ring.length); });
            const clues = Array.from({ length: total }, (_, r) => (random() < 0.6 ? rooms.filter(x => x === r).length : 0));
            // 輪の通らないマスは、となりの国に入れる
            while (rooms.includes(-1)) {
                const cell = randomInt(random, 16);
                const near = geo.neighbors[cell].filter(n => rooms[n] >= 0);
                if (rooms[cell] < 0 && near.length) rooms[cell] = rooms[near[randomInt(random, near.length)]];
            }
            const puzzle = { width: 4, height: 4, rooms, clues };
            const expected = cycles.filter(lines => referenceOk(puzzle, lines)).length;
            expect(countSolutions(puzzle, 1000).count, JSON.stringify(puzzle)).toBe(expected);
            found[expected === 0 ? 'none' : expected === 1 ? 'one' : 'many']++;
        }
        expect(found.none).toBeGreaterThan(0);
        expect(found.one).toBeGreaterThan(0);
        expect(found.many).toBeGreaterThan(0);
    });

    it('総当たりと合う：やさしいの問題は、5×5 のすべての輪のうち、ちょうど1つだけが解', () => {
        const cycles = allCycles(5, 5);
        expect(cycles.length).toBe(9349);
        for (const seed of [1, 2, 3, 4, 5, 6]) {
            const puzzle = generate(seed, 'easy');
            const found = cycles.filter(lines => referenceOk(puzzle, lines));
            expect(found).toHaveLength(1);
            expect(found[0]).toEqual(countSolutions(puzzle).edges);
        }
    });

    it('総当たりと合う：問題を作る道具が出した輪（解）は、別に書いた判定でも解になる', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            for (const seed of [2, 9]) {
                const puzzle = generate(seed, difficulty);
                const { solution } = countryRoad.solve(puzzle);
                expect(referenceOk(puzzle, solution.edges.map(v => (v === 1 ? 1 : 0)))).toBe(true);
            }
        }
    });

    it('難しさごとの大きさで、解が1つの問題を作る（やさしいは理屈だけで解ける、むずかしいは場合分けがいる）', () => {
        for (const [difficulty, size] of Object.entries(SIZES)) {
            for (const seed of [3, 11, 25]) {
                const puzzle = generate(seed, difficulty);
                expect(puzzle.width).toBe(size);
                expect(puzzle.height).toBe(size);
                expect(puzzle.rooms).toHaveLength(size * size);
                expect(puzzle.clues).toHaveLength(Math.max(...puzzle.rooms) + 1);
                expect(puzzle.clues.some(x => x > 0)).toBe(true);
                expect(puzzle.clues.length).toBeGreaterThan(2);
                // 国の番号は、いちばん小さいマスの順
                const firstSeen = [];
                puzzle.rooms.forEach(r => { if (!firstSeen.includes(r)) firstSeen.push(r); });
                expect(firstSeen).toEqual(firstSeen.map((_, i) => i));
                expect(countSolutions(puzzle, 2).count).toBe(1);
                if (difficulty === 'easy') expect(solvesByLogic(puzzle)).toBe(true);
                if (difficulty === 'hard') expect(solvesByLogic(puzzle)).toBe(false);
            }
        }
    });

    it('どの国も、つながったマスでできている', () => {
        const puzzle = generate(13, 'hard');
        const geo = geometry(puzzle.width, puzzle.height);
        for (let r = 0; r < puzzle.clues.length; r++) {
            const members = puzzle.rooms.map((x, c) => (x === r ? c : -1)).filter(c => c >= 0);
            const reach = new Set([members[0]]);
            const todo = [members[0]];
            while (todo.length) {
                const at = todo.pop();
                for (const n of geo.neighbors[at]) if (puzzle.rooms[n] === r && !reach.has(n)) { reach.add(n); todo.push(n); }
            }
            expect(reach.size).toBe(members.length);
        }
    });

    it('同じシードからは同じ問題になる', () => {
        expect(generate(7, 'hard')).toEqual(generate(7, 'hard'));
        expect(generate(7, 'normal')).not.toEqual(generate(8, 'normal'));
    });

    it('印：同じ印を重ねても状態は変わらない。おかしな入力は無視する', () => {
        const state = countryRoad.initialState(base);
        const marked = countryRoad.applyInput(base, state, { edges: [3], value: 1, v: GENERATOR_VERSION });
        expect(marked.edges[3]).toBe(1);
        expect(countryRoad.applyInput(base, marked, { edges: [3], value: 1, v: GENERATOR_VERSION })).toBe(marked);
        expect(countryRoad.applyInput(base, marked, { edges: [3], value: 0, v: GENERATOR_VERSION }).edges[3]).toBe(0);
        expect(countryRoad.applyInput(base, state, { edges: [999], value: 1, v: GENERATOR_VERSION })).toBe(state);
        expect(countryRoad.applyInput({ width: 4, height: 3, rooms: [0], clues: [1] }, state, { edges: [3], value: 1, v: GENERATOR_VERSION })).toBe(state);
    });

    it('まちがい：3本出るマス・数字より多く通った国・別の国で通らないマスがとなり合う・ルールに合わずに閉じた輪を知らせる', () => {
        const geo = geometry(4, 3);
        const state = countryRoad.initialState(base);
        expect(countryRoad.check(base, state).errors).toEqual([]);
        const three = countryRoad.applyInput(base, state, { edges: geo.vertexEdges[5].slice(0, 3), value: 1, v: GENERATOR_VERSION });
        expect(countryRoad.check(base, three).errors).toEqual([{ kind: 'vertex', index: 5 }]);
        // 輪を数字より多く通る（5 の国を 6 マス）
        const ringState = { edges: loopOf(4, 3, RING) };
        expect(countryRoad.check({ ...base, clues: [5, 4] }, ringState).errors.filter(x => x.kind !== 'reason')).toEqual([{ kind: 'over', index: 0 }]);
        expect(countryRoad.check(base, ringState)).toEqual({ solved: true, errors: [] });
        // 別の国で、辺がすべて × のマスがとなり合う（いまの印だけで、ルールに合わないとわかる）
        const apart = { width: 4, height: 3, rooms: [0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1], clues: [0, 0] };
        const cross = { edges: new Array(geo.edgeCount).fill(0) };
        geo.vertexEdges[5].forEach(edge => { cross.edges[edge] = 2; });
        geo.vertexEdges[6].forEach(edge => { cross.edges[edge] = 2; });
        expect(countryRoad.check(apart, cross).errors.map(x => x.kind)).toEqual(['gap', 'gap']);
        // 全部のマスを通らずに閉じた輪（1つの国のうち、左の4マスだけの輪）
        const small = { width: 4, height: 2, rooms: [0, 0, 1, 1, 0, 0, 1, 1], clues: [0, 0] };
        const closed = { edges: loopOf(4, 2, [0, 1, 5, 4]) };
        expect(countryRoad.check(small, closed).errors.map(x => x.kind)).toEqual(['room', 'reason']);
    });

    it('輪が閉じたのに誤りのとき：反するルールの該当箇所と、一言の理由を知らせる（閉じる前と、解けたときは出さない）', () => {
        const reasonOf = (puzzle, ring, width, height) => countryRoad.check(puzzle, { edges: loopOf(width, height, ring) }).errors.find(x => x.kind === 'reason');
        // 数字より多く通る・少なく通る
        const over = countryRoad.check({ ...base, clues: [5, 4] }, { edges: loopOf(4, 3, RING) });
        expect(over.errors).toContainEqual({ kind: 'over', index: 0 });
        expect(over.errors.find(x => x.kind === 'reason')).toMatchObject({ rule: 'count', text: expect.stringContaining('数字 5 の国を 6 マス') });
        const short = countryRoad.check({ ...base, clues: [7, 4] }, { edges: loopOf(4, 3, RING) });
        expect(short.errors).toContainEqual({ kind: 'short', index: 0 });
        // 通らない国：下の国を通らずに、上の国だけで閉じた輪
        const small = { width: 4, height: 3, rooms: [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1], clues: [0, 0] };
        const ringTop = [0, 1, 2, 3, 7, 6, 5, 4];
        expect(reasonOf(small, ringTop, 4, 3)).toMatchObject({ rule: 'unvisited' });
        expect(countryRoad.check(small, { edges: loopOf(4, 3, ringTop) }).errors).toContainEqual({ kind: 'room', index: 1 });
        // 同じ国を2回通る
        const twice = { width: 4, height: 3, rooms: [0, 1, 1, 2, 0, 1, 1, 2, 0, 1, 1, 2], clues: [0, 0, 0] };
        expect(reasonOf(twice, RING, 4, 3)).toMatchObject({ rule: 'again' });
        expect(countryRoad.check(twice, { edges: loopOf(4, 3, RING) }).errors).toContainEqual({ kind: 'again', index: 1 });
        // 別の国の、通らないマスどうしがとなり合う
        const gap = { width: 4, height: 3, rooms: [0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1], clues: [0, 0] };
        expect(reasonOf(gap, RING, 4, 3)).toMatchObject({ rule: 'gap' });
        expect(countryRoad.check(gap, { edges: loopOf(4, 3, RING) }).errors).toContainEqual({ kind: 'gap', index: 5 });
        // 輪が2つ
        const two = { width: 6, height: 2, rooms: [0, 0, 0, 1, 1, 1, 0, 0, 0, 1, 1, 1], clues: [0, 0] };
        const both = loopOf(6, 2, [0, 1, 7, 6]).map((v, i) => v || loopOf(6, 2, [3, 4, 10, 9])[i]);
        expect(countryRoad.check(two, { edges: both }).errors.find(x => x.kind === 'reason')).toMatchObject({ rule: 'stray' });
        // 閉じる前は理由を出さない。解けたら出さない
        const geo = geometry(4, 3);
        const open = loopOf(4, 3, RING);
        open[geo.vertexEdges[0].find(edge => open[edge])] = 0;
        expect(countryRoad.check(base, { edges: open }).errors.some(x => x.kind === 'reason')).toBe(false);
        expect(countryRoad.check(base, { edges: loopOf(4, 3, RING) }).errors).toEqual([]);
    });

    it('まちがい：輪が閉じる前でも、国の境を3回越えたら、その国を知らせる', () => {
        const geo = geometry(4, 3);
        const twice = { width: 4, height: 3, rooms: [0, 1, 1, 2, 0, 1, 1, 2, 0, 1, 1, 2], clues: [0, 0, 0] };
        const lines = [[0, 1], [2, 3], [8, 9]].map(([a, b]) => geo.vertexEdges[a].find(edge => geo.edgeEnds[edge].includes(b)));
        const put = (edges) => countryRoad.applyInput(twice, countryRoad.initialState(twice), { edges, value: LINE, v: GENERATOR_VERSION });
        expect(countryRoad.check(twice, put(lines.slice(0, 2))).errors).toEqual([]);
        expect(countryRoad.check(twice, put(lines)).errors).toEqual([{ kind: 'again', index: 1 }]);
    });

    it('diagnose：解けた輪は null。ルールの順（枝分かれ→輪が1つ→数字→通らない国）で、最初に反するものを返す', () => {
        expect(diagnose(base, loopOf(4, 3, RING))).toBeNull();
        expect(diagnose({ ...base, clues: [5, 4] }, loopOf(4, 3, RING)).rule).toBe('count');
        const branch = loopOf(4, 3, RING);
        branch[geometry(4, 3).vertexEdges[5].find(edge => !branch[edge])] = 1;
        expect(diagnose(base, branch).rule).toBe('branch');
    });

    it('ヒント：解けていない状態から、1つずつ決まりの説明つきで進む', () => {
        const puzzle = generate(5, 'easy');
        const state = countryRoad.initialState(puzzle);
        const hint = countryRoad.hint(puzzle, state);
        expect(hint.message.length).toBeGreaterThan(0);
        expect(hint.cells.length).toBeGreaterThan(0);
        // まちがった印があれば、まず消す
        const { solution } = countryRoad.solve(puzzle);
        const wrong = { edges: solution.edges.map(v => (v === 1 ? 2 : 1)) };
        expect(countryRoad.hint(puzzle, wrong).input.value).toBe(0);
    });

    it('ふつう・むずかしいは、候補を選んで、答えを使わずに解ける問題にする', () => {
        for (const seed of [1, 2, 3, 4, 5]) {
            expect(effortOf(generate(seed, 'normal'))).toBeLessThan(1000);
            expect(effortOf(generate(seed, 'hard'))).toBeLessThan(1000);
        }
    });

    it('ヒント：根拠にした × は、盤にまだないものを一緒に示す（示すのは、線の通らない辺だけ）', () => {
        let shown = 0;
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const puzzle = countryRoad.generate(4, difficulty);
            const geo = geometry(puzzle.width, puzzle.height);
            const { solution } = countryRoad.solve(puzzle);
            let state = countryRoad.initialState(puzzle);
            for (let i = 0; i < 200 && !countryRoad.check(puzzle, state).solved; i++) {
                const { input, cells, message } = countryRoad.hint(puzzle, state);
                const crosses = cells.filter(x => x.k === 'x').map(x => x.i);
                for (const edge of crosses) {
                    expect(state.edges[edge]).toBe(0);
                    expect(solution.edges[edge]).toBe(CROSS);
                }
                expect(message.includes('光る ×')).toBe(crosses.length > 0);
                // 「ここへしか進めません」なら、線の端のまわりの辺は、線か、×（盤のものか、示したもの）だけ
                if (message.startsWith('線の先は')) {
                    const { i: cell } = cells.find(x => x.k === 'c');
                    for (const edge of geo.vertexEdges[cell]) expect(state.edges[edge] !== 0 || input.edges.includes(edge) || crosses.includes(edge)).toBe(true);
                }
                shown += crosses.length;
                state = countryRoad.applyInput(puzzle, state, input);
            }
            expect(countryRoad.check(puzzle, state).solved).toBe(true);
        }
        expect(shown).toBeGreaterThan(0);
    });

    it('ヒント：× は示さず、線を引く手だけで最後まで解ける', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const puzzle = countryRoad.generate(7, difficulty);
            let state = countryRoad.initialState(puzzle);
            for (let i = 0; i < 200 && !countryRoad.check(puzzle, state).solved; i++) {
                const { input } = countryRoad.hint(puzzle, state);
                expect(input.value).not.toBe(CROSS);
                state = countryRoad.applyInput(puzzle, state, input);
            }
            expect(countryRoad.check(puzzle, state).solved).toBe(true);
        }
    });

    it('ヒント：むずかしいは、答えを見せずに理由を付けて最後まで進み、国の通り方を調べる理由も使う', () => {
        let byRoom = 0;
        for (const seed of [1, 2, 3]) {
            const puzzle = countryRoad.generate(seed, 'hard');
            const { solution } = countryRoad.solve(puzzle);
            let state = countryRoad.initialState(puzzle);
            for (let i = 0; i < 200 && !countryRoad.check(puzzle, state).solved; i++) {
                const { input, cells, message } = countryRoad.hint(puzzle, state);
                expect(message).not.toBe('ここに線が通ります');
                for (const edge of input.edges) expect(solution.edges[edge]).toBe(LINE);
                if (message.startsWith('光る国')) {
                    byRoom++;
                    expect(cells.some(x => x.k === 'r')).toBe(true);
                }
                state = countryRoad.applyInput(puzzle, state, input);
            }
            expect(countryRoad.check(puzzle, state).solved).toBe(true);
        }
        expect(byRoom).toBeGreaterThan(0);
    });

    it('前の版（別の決まりの問題）の入力は当てない。その遊びかけは再生が失敗し、開かれない', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const puzzle = countryRoad.generate(13, difficulty);
            const state = countryRoad.initialState(puzzle);
            const setup = { mode: 'free', plan: [{ type: 'country-road', difficulty, seed: 13 }] };
            for (const old of [{ edges: [0], value: LINE }, { edges: [0], value: LINE, v: 2 }]) {
                expect(countryRoad.applyInput(puzzle, state, old)).toBe(state);
                expect(() => replay(setup, [{ type: 'hint', t: 1 }, { type: 'input', t: 2, input: old }])).toThrow();
            }
            const now = { edges: [0], value: LINE, v: GENERATOR_VERSION };
            expect(replay(setup, [{ type: 'input', t: 2, input: now }]).states[0].edges[0]).toBe(LINE);
        }
    });
});
