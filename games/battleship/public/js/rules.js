/**
 * 海戦ゲーム（バトルシップ）のルールの中身（DOM に依存しない）
 * - 10×10 の海に、艦隊5隻（空母5・戦艦4・巡洋艦3・潜水艦3・駆逐艦2マス）を、縦か横に、重ならないように置く（接していてよい）
 * - 交互に相手の海の1マスを撃つ。命中・はずれ・撃沈が相手に知らされ、先に全艦を沈めた方が勝つ
 * - 設定「命中したらもう一度撃つ」（chain）：命中（撃沈を含む）したら、続けて撃てる
 * - 設定「艦が動ける」（mobile）：自分の番の最初の射撃の前に、まだ当てられていない艦を1隻、上下左右に1マス動かせる（動かさなくてもよい）
 *   撃たれたマス（はずれを含む）には入れない。相手には、動いたことだけが伝わる
 * - 設定「一斉射撃」（salvo）：1回の番で、自分の沈んでいない艦の数だけマスを選び、まとめて撃つ（chain より優先する）
 * マスは y * SIZE + x の番号。艦は { x, y, o } で、(x, y) が左上の端。o が 'h' なら右へ、'v' なら下へ伸びる
 * state は、席（0・1）ごとに艦隊と、その海に撃ち込まれた結果を持つ。見る人に見せる範囲は game-view.js が決める
 */

export const SIZE = 10;
export const CELLS = SIZE * SIZE;

// 艦隊（置く順。fleet の番号が艦の番号になる）
export const FLEET = [
    { id: 'carrier', name: '空母', len: 5 },
    { id: 'battleship', name: '戦艦', len: 4 },
    { id: 'cruiser', name: '巡洋艦', len: 3 },
    { id: 'submarine', name: '潜水艦', len: 3 },
    { id: 'destroyer', name: '駆逐艦', len: 2 }
];

// 撃ち込まれた結果（海のマスごと）
export const NONE = 0;
export const MISS = 1;
export const HIT = 2;

export const cellOf = (x, y) => y * SIZE + x;
export const xOf = (cell) => cell % SIZE;
export const yOf = (cell) => Math.floor(cell / SIZE);
export const inBoard = (x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < SIZE && y < SIZE;
export const other = (seat) => 1 - seat;

// マスの名前（列 A〜J・行 1〜10）
export const cellName = (x, y) => `${'ABCDEFGHIJ'[x]}${y + 1}`;

// 艦の占めるマス（盤の外にはみ出していても、そのまま並べる）
export function shipCells({ x, y, o, len }) {
    const cells = [];
    for (let i = 0; i < len; i++) cells.push(o === 'h' ? { x: x + i, y } : { x, y: y + i });
    return cells;
}

// ---- 配置 ----

// ships のうち index 番の艦を置けない理由（置けるなら null）。others は、ほかの艦（null は未配置）
export function shipProblem(ship, index, others) {
    if (!ship || !Number.isInteger(ship.x) || !Number.isInteger(ship.y) || (ship.o !== 'h' && ship.o !== 'v')) return { code: 'shape', index };
    const cells = shipCells({ ...ship, len: FLEET[index].len });
    if (cells.some(c => !inBoard(c.x, c.y))) return { code: 'range', index };
    const used = new Set();
    others.forEach((other, i) => {
        if (i !== index && other) shipCells({ ...other, len: FLEET[i].len }).forEach(c => used.add(cellOf(c.x, c.y)));
    });
    if (cells.some(c => used.has(cellOf(c.x, c.y)))) return { code: 'overlap', index };
    return null;
}

// 艦隊の配置が正しいか（正しければ null）。ships は FLEET の順に5隻
export function fleetProblem(ships) {
    if (!Array.isArray(ships) || ships.length !== FLEET.length) return { code: 'count' };
    for (let i = 0; i < ships.length; i++) {
        const problem = shipProblem(ships[i], i, ships.slice(0, i));
        if (problem) return problem;
    }
    return null;
}

// 記録に残す形（{ x, y, o } だけ）
export const normalizeFleet = (ships) => ships.map(s => ({ x: s.x, y: s.y, o: s.o }));

// でたらめな配置（random は [0, 1) の乱数を返す関数）。長い艦から、置ける場所を探して置く
export function randomFleet(random) {
    for (let attempt = 0; attempt < 50; attempt++) {
        const ships = [];
        let failed = false;
        for (let i = 0; i < FLEET.length && !failed; i++) {
            let placed = null;
            for (let tries = 0; tries < 200 && !placed; tries++) {
                const o = random() < 0.5 ? 'h' : 'v';
                const x = Math.floor(random() * (o === 'h' ? SIZE - FLEET[i].len + 1 : SIZE));
                const y = Math.floor(random() * (o === 'v' ? SIZE - FLEET[i].len + 1 : SIZE));
                if (!shipProblem({ x, y, o }, i, ships)) placed = { x, y, o };
            }
            if (placed) ships.push(placed);
            else failed = true;
        }
        if (!failed) return ships;
    }
    // ここへは来ない（海は広い）。念のため、行ごとに横に並べる
    return FLEET.map((_, i) => ({ x: 0, y: i * 2, o: 'h' }));
}

// ---- 状態 ----

export function createState({ first = 0, chain = false, salvo = false, mobile = false } = {}) {
    return {
        ...(mobile ? { mobile: true, canMove: false } : {}),   // canMove：今の番に、まだ艦を動かせる
        chain: !!chain && !salvo,
        salvo: !!salvo,
        first,
        phase: 'place',     // place（配置の途中）→ battle → end
        current: null,      // battle のあいだ、撃つ席
        fleets: [null, null],                                  // 席ごとの艦隊 [{ x, y, o, len, id, index }]
        owners: [null, null],                                  // 席ごとの、マス → 艦の番号（なければ -1）
        incoming: [Array(CELLS).fill(NONE), Array(CELLS).fill(NONE)], // 席の海に撃ち込まれた結果
        hits: [FLEET.map(() => 0), FLEET.map(() => 0)],         // 席の艦ごとの、当てられたマスの数
        result: null
    };
}

export const isSunk = (state, seat, index) => state.hits[seat][index] >= FLEET[index].len;
export const shipsLeft = (state, seat) => FLEET.filter((_, i) => !isSunk(state, seat, i)).length;

// 席の艦隊を置く（ships は fleetProblem を通ったもの）。両方が置けたら、先手から撃ち合いを始める
export function placeFleet(state, seat, ships) {
    state.fleets[seat] = ships.map((s, i) => ({ x: s.x, y: s.y, o: s.o, len: FLEET[i].len, id: FLEET[i].id, index: i }));
    updateOwners(state, seat);
    if (state.fleets[0] && state.fleets[1]) {
        state.phase = 'battle';
        state.current = state.first;
        if (state.mobile) state.canMove = true;
    }
}

function updateOwners(state, seat) {
    const owners = Array(CELLS).fill(-1);
    state.fleets[seat].forEach((ship, i) => shipCells(ship).forEach(c => { owners[cellOf(c.x, c.y)] = i; }));
    state.owners[seat] = owners;
}

// ---- 艦を動かす ----

// 向き：0 上・1 右・2 下・3 左
export const MOVES = [[0, -1], [1, 0], [0, 1], [-1, 0]];

// seat が艦 index を dir へ1マス動かせない理由（動かせるなら null）
export function moveProblem(state, seat, index, dir) {
    if (!state.mobile) return { code: 'mode' };
    if (state.phase === 'place') return { code: 'phase' };
    if (state.phase === 'end') return { code: 'over' };
    if (seat !== state.current) return { code: 'turn' };
    if (!state.canMove) return { code: 'moved' };
    if (!Number.isInteger(index) || !state.fleets[seat][index] || !Number.isInteger(dir) || !MOVES[dir]) return { code: 'shape' };
    if (state.hits[seat][index] > 0) return { code: 'damaged' };
    const ship = state.fleets[seat][index];
    const cells = shipCells({ ...ship, x: ship.x + MOVES[dir][0], y: ship.y + MOVES[dir][1] });
    if (cells.some(c => !inBoard(c.x, c.y))) return { code: 'range' };
    if (cells.some(c => ![-1, index].includes(state.owners[seat][cellOf(c.x, c.y)]))) return { code: 'overlap' };
    // 撃たれたマスに入ると、相手が撃ち直せないので入れない
    if (cells.some(c => state.incoming[seat][cellOf(c.x, c.y)] !== NONE)) return { code: 'shot' };
    return null;
}

// seat の今動かせる手（[{ ship, dir }]）
export function shipMoves(state, seat) {
    const list = [];
    for (let ship = 0; ship < FLEET.length; ship++) {
        for (let dir = 0; dir < MOVES.length; dir++) if (!moveProblem(state, seat, ship, dir)) list.push({ ship, dir });
    }
    return list;
}

// 艦を動かす（moveProblem を通ったもの）。手番は変えない
export function moveShip(state, seat, index, dir) {
    const ship = state.fleets[seat][index];
    state.fleets[seat][index] = { ...ship, x: ship.x + MOVES[dir][0], y: ship.y + MOVES[dir][1] };
    updateOwners(state, seat);
    state.canMove = false;
}

// seat が (x, y) を撃てない理由（撃てるなら null）
export function fireProblem(state, seat, x, y) {
    if (state.phase === 'place') return { code: 'phase' };
    if (state.phase === 'end') return { code: 'over' };
    if (seat !== state.current) return { code: 'turn' };
    if (!inBoard(x, y)) return { code: 'range' };
    if (state.incoming[other(seat)][cellOf(x, y)] !== NONE) return { code: 'repeat' };
    return null;
}

// seat が相手の海の1マスに弾を落とす（手番は変えない）。結果：{ result: 'miss'|'hit'|'sunk', ship: 艦の番号か null }
function strike(state, seat, x, y) {
    const target = other(seat);
    const cell = cellOf(x, y);
    const index = state.owners[target][cell];
    if (index < 0) {
        state.incoming[target][cell] = MISS;
        return { result: 'miss', ship: null };
    }
    state.incoming[target][cell] = HIT;
    state.hits[target][index]++;
    return { result: isSunk(state, target, index) ? 'sunk' : 'hit', ship: index };
}

// 撃ち終えた後の手番と勝ち。again なら同じ席が続けて撃つ。勝ったら true
function finishTurn(state, seat, again) {
    // 撃ったあとは動かせない。番が替われば、相手が動かせる
    if (state.mobile) state.canMove = !again;
    const win = shipsLeft(state, other(seat)) === 0;
    if (win) {
        state.phase = 'end';
        state.current = null;
        state.result = { winner: seat };
    } else if (!again) {
        state.current = other(seat);
    }
    return win;
}

// seat が相手の海の (x, y) を撃つ（fireProblem を通ったもの）。結果：{ result, ship, win }
export function fire(state, seat, x, y) {
    const shot = strike(state, seat, x, y);
    return { ...shot, win: finishTurn(state, seat, shot.result !== 'miss' && state.chain) };
}

// ---- 一斉射撃 ----

// seat が1回の番で撃つマスの数：沈んでいない自分の艦の数（撃てるマスが足りなければ、残りのぶん）
export const salvoSize = (state, seat) =>
    Math.min(shipsLeft(state, seat), state.incoming[other(seat)].filter(v => v === NONE).length);

// seat が cells（[{ x, y }]）をまとめて撃てない理由（撃てるなら null）
export function salvoProblem(state, seat, cells) {
    if (state.phase === 'place') return { code: 'phase' };
    if (state.phase === 'end') return { code: 'over' };
    if (seat !== state.current) return { code: 'turn' };
    if (!Array.isArray(cells) || cells.length !== salvoSize(state, seat)) return { code: 'count', need: salvoSize(state, seat) };
    const used = new Set();
    for (const c of cells) {
        const problem = fireProblem(state, seat, c?.x, c?.y);
        if (problem) return problem;
        if (used.has(cellOf(c.x, c.y))) return { code: 'repeat' };
        used.add(cellOf(c.x, c.y));
    }
    return null;
}

// まとめて撃つ（salvoProblem を通ったもの）。結果：{ shots: [{ x, y, result, ship }], win }
export function fireSalvo(state, seat, cells) {
    const shots = cells.map(({ x, y }) => ({ x, y, ...strike(state, seat, x, y) }));
    return { shots, win: finishTurn(state, seat, false) };
}

// ---- 見える範囲 ----

// seat が相手の海について知っていること：撃った結果（マスごと）、沈めた艦（位置も分かる）、まだ沈めていない艦の長さ（長い順）
// CPU もこれだけで考える（相手の艦の位置は読まない）
export function knowledge(state, seat) {
    const target = other(seat);
    const sunk = [];
    const remaining = [];
    FLEET.forEach((f, i) => {
        if (isSunk(state, target, i)) sunk.push({ ...state.fleets[target][i] });
        else remaining.push(f.len);
    });
    return { shots: state.incoming[target].slice(), sunk, remaining };
}

// 撃った回数（seat が相手の海へ撃った数）
export const shotsFired = (state, seat) => state.incoming[other(seat)].filter(v => v !== NONE).length;
