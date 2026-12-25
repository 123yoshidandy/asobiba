/**
 * プレイヤーから見たビュー（JSON にできる形）
 * オンライン対戦では、このビューをそのまま各端末に送る
 * 隠す情報があるのは霧の遊び方だけ。対局中は、その席に見えないものをビューに入れない（終局のあとは全部入れる）。
 * 観戦者（席のないビュー）には、対局中は盤の駒を何も見せない（観戦する人から、対局者に伝わらないように）
 * ビューの席の番号（you・players・current・winner・clock など）は色の順（0：白、1：黒）。画面は色だけを考えればよい
 */

// 白が席1の対局は、席の順で作ったビューを色の順に直す（0と1を入れ替える）
function inColorOrder(view) {
    const other = (seat) => (seat === 0 || seat === 1 ? 1 - seat : seat);
    const reverse = (list) => [list[1], list[0]];
    return {
        ...view,
        you: other(view.you),
        players: reverse(view.players).map((p, id) => ({ ...p, id })),
        current: other(view.current),
        actor: other(view.actor),
        drawOffer: other(view.drawOffer),
        winner: other(view.winner),
        result: view.result && { ...view.result, winner: other(view.result.winner) },
        lastMove: view.lastMove && { ...view.lastMove, seat: other(view.lastMove.seat) },
        captured: reverse(view.captured),
        pockets: view.pockets && reverse(view.pockets),
        clock: view.clock && { ...view.clock, sides: reverse(view.clock.sides), running: other(view.clock.running) },
        events: view.events.map(e => ({
            ...e,
            ...('seat' in e ? { seat: other(e.seat) } : {}),
            ...('by' in e ? { by: other(e.by) } : {}),
            ...('winner' in e ? { winner: other(e.winner) } : {})
        }))
    };
}

import { DROP_TYPES, LETTER, sqName } from './rules.js';

const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

// board[index] の駒の利き（index の一覧。board は 0 が a8 の 64 升）。味方のいる升も、守っているので入る
// blocked はアヒルのいる添え字（利きはそこで止まる）
export function attacksFrom(board, index, blocked = -1) {
    const code = board[index];
    if (!code) return [];
    const type = code.toLowerCase();
    const row = Math.floor(index / 8);
    const col = index % 8;
    const forward = code === type ? 1 : -1;
    const [steps, slides] = {
        p: [[[forward, -1], [forward, 1]], []],
        n: [KNIGHT, []],
        k: [[...STRAIGHT, ...DIAGONAL], []],
        r: [[], STRAIGHT],
        b: [[], DIAGONAL],
        q: [[], [...STRAIGHT, ...DIAGONAL]]
    }[type];
    const squares = [];
    const inside = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8;
    for (const [dr, dc] of steps) if (inside(row + dr, col + dc) && (row + dr) * 8 + col + dc !== blocked) squares.push((row + dr) * 8 + col + dc);
    for (const [dr, dc] of slides) {
        for (let r = row + dr, c = col + dc; inside(r, c) && r * 8 + c !== blocked; r += dr, c += dc) {
            squares.push(r * 8 + c);
            if (board[r * 8 + c]) break;
        }
    }
    return squares;
}

// 升の名前（e4）と、ビューの盤の添え字（0 が a8）
const indexOfName = (name) => (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]);

// 手を指したあとの盤（アヒルを置く升を選ぶ間の表示と、置ける升を調べるのに使う）
export function previewBoard(board, from, to, promo = null) {
    const next = [...board];
    const a = indexOfName(from);
    const b = indexOfName(to);
    const piece = next[a];
    const row = Math.floor(a / 8) * 8;
    const lower = piece.toLowerCase();
    if (lower === 'k' && Math.abs((b % 8) - (a % 8)) === 2) {
        const short = b > a;
        const rookAt = row + (short ? 7 : 0);
        next[row + (short ? 5 : 3)] = next[rookAt];
        next[rookAt] = '';
    }
    if (lower === 'p' && a % 8 !== b % 8 && !next[b]) next[row + (b % 8)] = '';   // アンパッサン
    next[a] = '';
    next[b] = promo ? (piece === lower ? promo : promo.toUpperCase()) : piece;
    return next;
}

// その手のあとにアヒルを置ける升の名前（今のアヒルの升は除く）
export function duckSquares(view, from, to, promo = null) {
    const board = previewBoard(view.board, from, to, promo);
    const size = view.size ?? 8;
    const out = [];
    for (let rank = 1; rank <= size; rank++) {
        for (let file = 0; file < size; file++) {
            const name = 'abcdefgh'[file] + rank;
            if (!board[indexOfName(name)] && name !== view.duck) out.push(name);
        }
    }
    return out;
}

export function clockView(game) {
    if (!game.clock) return null;
    return {
        config: { ...game.clockConfig },
        sides: game.clock.map(side => ({ ...side })),
        running: game.clockSeat(),
        startedAt: game.turnStartedAt ?? null
    };
}

// 霧の対局中に、席 seat に見えないものを除く（seat が null は観戦者）
function fogged(game, seat, view) {
    const color = seat === null ? null : game.colorOfSeat(seat);
    const visible = color === null ? new Set() : game.pos.visibleSquares(color);
    const board = view.board.map((code, i) => (visible.has(i) ? code : ''));
    const mine = (s) => s === seat;
    const lost = (e) => (seat !== null && e.captured ? { captured: e.captured, capturedAt: e.capturedAt } : { captured: null, capturedAt: null });
    return {
        ...view,
        board,
        visible: [...visible].sort((a, b) => a - b),
        // 覚えている相手の駒（今は見えないマスの分）
        memory: color === null ? null : game.memory[color].map((m, i) => (m && !visible.has(i) ? m.code : '')),
        fen: `${board.map(c => c || '.').join('')} ${game.pos.turn}`,
        uci: [],
        sans: game.history.map(h => (mine(h.seat) ? h.san : '？')),
        moves: seat !== null && mine(game.current) ? view.moves : [],
        lastMove: view.lastMove && mine(view.lastMove.seat) ? view.lastMove : null,
        // 直前の相手の手で取られた自分の駒（どの駒がいなくなったかは、持ち主には分かる）
        lost: seat !== null && view.lastMove && !mine(view.lastMove.seat) && view.lastMove.captured
            ? { at: view.lastMove.capturedAt, piece: view.lastMove.captured } : null,
        captured: seat === null ? [[], []] : view.captured,
        halfmove: 0,
        repetition: 1,
        logs: [],
        events: view.events.map(e => (e.type !== 'move' || mine(e.seat) ? e : { type: 'move', seq: e.seq, seat: e.seat, ...lost(e) }))
    };
}

const pocketOf = (pos, color) => Object.fromEntries(DROP_TYPES.filter(type => pos.pocket[color][type]).map(type => [LETTER[type], pos.pocket[color][type]]));

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const hasSeat = seat !== null && seat !== undefined;
    const actor = game.actors()[0] ?? null;
    const myTurn = !over && hasSeat && actor === seat;
    const moving = myTurn && game.drawOffer === null;
    const view = {
        you: hasSeat ? seat : null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, cpuLevel: p.cpuLevel })),
        board: game.pos.toArray(),
        // 盤の1辺の升の数（小さい盤は a1 の側に寄せる。board は 8×8 のまま）
        size: game.pos.size,
        current: game.current,
        // 2手指し：次の手がこの手番の2回目か。turns は手ごとの手番の番号、prevMove は同じ手番の1つ前の手
        double: game.double,
        secondMove: game.double && game.ply > 0 && game.pos.second === 1,
        turns: game.double ? game.history.map(h => h.turn) : null,
        progressive: game.progressive,
        movesLeft: game.progressive ? game.pos.left : null,
        prevMove: game.double && game.history.length > 1 && game.history.at(-2).turn === game.history.at(-1).turn
            ? { from: game.history.at(-2).from, to: game.history.at(-2).to } : null,
        actor,
        phase: game.phase,
        ply: game.ply,
        fen: game.pos.fen(),
        startFen: game.startFen,
        // 遊び方（ふつう・チェス960）と、チェス960 の並びの番号
        variant: game.variant,
        // ダックチェスのアヒルの升（まだ置いていなければ null。ほかの遊び方も null）
        duck: game.ducks && game.pos.duck >= 0 ? sqName(game.pos.duck) : null,
        startPos: game.options.startPos ?? null,
        // 勝ち方と、霧の有無。checks は色ごとの王手をかけた回数（王手3回の遊び方）
        goal: game.goal,
        fog: game.fog,
        checks: [...game.pos.checks],
        visible: null,
        // 取った駒を打てる遊び方と、席ごとの持ち駒の数（{ n: 1 } の形）
        drops: game.drops,
        pockets: game.drops ? [0, 1].map(s => pocketOf(game.pos, game.colorOfSeat(s))) : null,
        // 駒落ちの手合と、駒を落とした席（平手は null）
        handicap: game.handicap,
        handicapSeat: game.handicapSeat,
        // 指した手（UCI）。CPU が同じ局面の繰り返しを読むのに使う
        uci: game.history.map(h => h.uci),
        sans: game.history.map(h => h.san),
        // 手番の人の合法手。2人で1台を使うときは、どちらの席のビューでも手番の人の分を入れる
        moves: over || game.drawOffer !== null ? [] : game.moves(),
        // 負けたほうが勝ち：取る手しか指せない
        mustCapture: !over && game.mustCapture(),
        myTurn,
        moving,
        check: game.kingSquareInCheck(),
        lastMove: game.history.length ? { ...game.history.at(-1) } : null,
        captured: game.capturedPieces(),
        drawOffer: game.drawOffer,
        // 持ち時間（時計なしは null）。startedAt は手番が始まった時刻（ローカルは端末の時刻、オンラインはサーバーの時刻）
        clock: clockView(game),
        canOfferDraw: hasSeat && game.canOfferDraw(seat),
        halfmove: game.pos.halfmove,
        // 今の局面が現れた回数（2 なら、もう1回で引き分け）
        repetition: game.repetitions.get(game.pos.repetitionKey(game.legal)) ?? 1,
        result: game.result ? { ...game.result } : null,
        winner: game.winner,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
    const out = game.fog && !over ? fogged(game, hasSeat ? seat : null, view) : view;
    return game.whiteSeat ? inColorOrder(out) : out;
}
