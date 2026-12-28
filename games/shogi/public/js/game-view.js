/**
 * プレイヤーから見たビュー（JSON にできる形）
 * オンライン対戦では、このビューをそのまま各端末に送る。隠す情報があるのは衝立将棋だけ（対局中は、その席に見えないものを入れない）
 * ビューの席の番号（you・players・current・winner・clock など）は先手後手の順（0：先手、1：後手）。画面は先手後手だけを考えればよい
 */

import { miniAttacks, CELLS } from './mini.js';
import { toriAttacks, insideTori, lastRank, swallowsInFile, SWALLOW } from './tori.js';
import { sideMarks } from './notation.js';
import { FOUL_LIMIT } from './game.js';
import { effectiveType, moveFrom, moveTo, isDrop, dropType, isPromote, sideOf, typeOf, rowOf, colOf, deadEnd, STEPS, RAYS, FU, FIVE, FIVE_INSIDE, SIZE, KYOTO_BASE } from './rules.js';

// board[sq] の駒の利き（升の一覧）。味方のいる升も、守っているので入る
// 盤を見ても分からない決まりの名前（対局中の帯に出す）
export function ruleTag(view) {
    if (view.annan) return '安南';
    if (view.noHand) return '持ち駒なし';
    return view.goal === 'check' ? '王手で勝ち' : '';
}

// annan：安南将棋（真後ろの味方の動き）
export function attacksFrom(board, sq, annan = false, variant) {
    if (board.length === CELLS) return miniAttacks(board, sq);
    if (variant === 'tori') return toriAttacks(board, sq);
    const p = board[sq];
    if (!p) return [];
    const type = annan ? effectiveType(board, sq) : typeOf(p);
    const squares = [...STEPS[sideOf(p)][type][sq]];
    for (const ray of RAYS[sideOf(p)][type][sq]) {
        for (const to of ray) {
            squares.push(to);
            if (board[to]) break;
        }
    }
    return squares;
}

// 選んだ駒（{ from } か { drop }）が to へ指せないときの理由。to を省くと、指せる手が1つもないときの理由
// 駒の動きの外を押したときなど、説明がいらないときは null
export function blockedReason(view, selected, to = null) {
    if (view.variant === 'mini') return null;   // 3×4の将棋には禁じ手がない
    // 衝立将棋は、自分の駒で分かる二歩だけを知らせる（ほかは指してみるまで分からない）
    if (view.fog) {
        const file = selected.drop === FU && to !== null && !view.board[to]
            && view.board.some((p, sq) => p && sideOf(p) === view.current && typeOf(p) === FU && colOf(sq) === colOf(to));
        return file ? '二歩：同じ筋に歩があります' : null;
    }
    if (view.variant === 'tori') return toriReason(view, selected, to);
    const side = view.current;
    const kyoto = view.variant === 'kyoto';
    const size = view.variant === 'five' || kyoto ? FIVE : SIZE;
    const open = sq => (size === SIZE || FIVE_INSIDE[sq]) && (!view.board[sq] || sideOf(view.board[sq]) !== side);
    const same = (drop) => drop !== null && (kyoto ? KYOTO_BASE[drop] === KYOTO_BASE[selected.drop] : drop === selected.drop);
    const moves = view.moves.filter(m => (selected.drop ? same(m.drop) : m.from === selected.from));
    if (to === null ? moves.length > 0 : moves.some(m => m.to === to)) return null;
    const guard = '王手を防いでください';
    if (selected.drop) {
        if (to === null) return view.check ? guard : null;
        if (view.board[to]) return null;
        if (kyoto) return view.check ? guard : null;   // 二歩などの決まりはない
        if (selected.drop === FU && view.board.some((p, sq) => p && sideOf(p) === side && typeOf(p) === FU && colOf(sq) === colOf(to))) {
            return '二歩：同じ筋に歩があります';
        }
        const moveType = view.annan ? effectiveType(view.board, to, side, selected.drop) : selected.drop;
        if (deadEnd(side, selected.drop, to, size) && deadEnd(side, moveType, to, size)) return `${rowOf(to) === (side ? size - 1 : 0) ? '一番奥' : '奥の2段'}には打てません（動けなくなります）`;
        if (view.check) return guard;
        return selected.drop === FU ? '打ち歩詰め：歩を打って詰ませることはできません' : null;
    }
    const reach = attacksFrom(view.board, selected.from, view.annan).filter(open);
    if (to === null ? !reach.length : !reach.includes(to)) return null;
    return view.check ? guard : '動かすと玉が取られます';
}

// 禽将棋の指せない理由
function toriReason(view, selected, to) {
    const side = view.current;
    const moves = view.moves.filter(m => (selected.drop ? m.drop === selected.drop : m.from === selected.from));
    if (to === null ? moves.length > 0 : moves.some(m => m.to === to)) return null;
    const guard = view.check ? '王手を防いでください' : null;
    if (selected.drop) {
        if (to === null || view.board[to]) return guard;
        if (selected.drop === SWALLOW && lastRank(side, to)) return '燕は一番奥の段には打てません';
        if (selected.drop === SWALLOW && swallowsInFile(view.board, side, to) >= 2) return '同じ筋の燕は2枚までです';
        return guard ?? (selected.drop === SWALLOW ? '打った燕で詰ませることはできません' : '同じ局面が3回目なので、違う手を指してください');
    }
    const reach = attacksFrom(view.board, selected.from, false, 'tori').filter(sq => insideTori(sq) && (!view.board[sq] || sideOf(view.board[sq]) !== side));
    if (to === null ? !reach.length : !reach.includes(to)) return null;
    return guard ?? '鵬が取られる手と、同じ局面を繰り返す手は指せません';
}

// 手を画面で使う形にする。drop は打つ駒の種類（動かす手は null）
export const moveInfo = (m) => (isDrop(m)
    ? { from: null, to: moveTo(m), drop: dropType(m), promote: false }
    : { from: moveFrom(m), to: moveTo(m), drop: null, promote: isPromote(m) });

// 持ち時間（時計なしは null）。startedAt は手番が始まった時刻（ローカルは端末の時刻、オンラインはサーバーの時刻）
export function clockView(game) {
    if (!game.clock) return null;
    return {
        config: { ...game.clockConfig },
        sides: game.clock.map(side => ({ ...side })),
        running: game.clockSeat(),
        startedAt: game.turnStartedAt ?? null
    };
}

// 衝立将棋の対局中に、席 seat（null は観戦者）に見せないものを除く
// 相手の駒の位置・持ち駒の中身・指し手は、画面で隠すのではなく、ビューに入れない
function hideOpponent(game, seat, view) {
    const side = seat === null || seat === undefined ? null : game.sideOfSeat(seat);
    const mine = side !== null && game.current === seat;
    const marks = sideMarks(game.upper);
    const hidden = (mover, check, captured) => `${marks[mover]}？${captured ? '（駒を取った）' : ''}${check ? '王手' : ''}`;
    const moves = game.events.filter(e => e.type === 'move');
    const last = game.lastMove;
    // ply 番目（0 から）の手の文
    const logText = (i) => {
        if (game.moveSides[i] === side) return game.ownLogs[i];
        const event = moves.find(e => e.ply === i + 1);
        return hidden(game.moveSides[i], game.checks[i], event?.captured);
    };
    const veil = (seatOf) => ({ seat: seatOf, from: null, to: null, drop: null, promote: false });
    return {
        ...view,
        board: view.board.map(p => (p && sideOf(p) === side ? p : 0)),
        hands: view.hands.map((h, i) => (i === side ? h : h.map(() => 0))),
        kings: view.kings.map((sq, i) => (i === side ? sq : -1)),
        moves: mine ? game.candidates().map(moveInfo) : [],
        fouled: mine ? game.tried.map(moveInfo) : [],   // この手番で反則になった手
        lastMove: last && (last.seat === seat ? { ...last } : { ...veil(last.seat), captured: last.captured ? 1 : 0 }),
        // 直前の相手の手で取られた自分の駒（升と種類）
        lost: side !== null && last && last.seat !== seat && last.captured ? { sq: last.to, piece: last.captured } : null,
        logs: game.logs.map((_, i) => logText(i)).slice(view.logCount - view.logs.length),
        events: view.events.map(e => {
            if (e.type !== 'move') return e;
            const i = e.ply - 1;
            if (e.seat === seat) return { ...e, text: game.ownLogs[i] };
            return { type: 'move', seq: e.seq, ply: e.ply, ...veil(e.seat), captured: e.captured ? 1 : 0, check: e.check, text: logText(i) };
        })
    };
}

// 先手が席1の対局は、席の順で作ったビューを先手後手の順に直す（0と1を入れ替える）
function inSideOrder(view) {
    const other = (seat) => (seat === 0 || seat === 1 ? 1 - seat : seat);
    const reverse = (list) => [list[1], list[0]];
    return {
        ...view,
        you: other(view.you),
        players: reverse(view.players).map((p, id) => ({ ...p, id })),
        current: other(view.current),
        winner: other(view.winner),
        lastMove: view.lastMove && { ...view.lastMove, seat: other(view.lastMove.seat) },
        fouls: reverse(view.fouls),
        clock: view.clock && { ...view.clock, sides: reverse(view.clock.sides), running: other(view.clock.running) },
        events: view.events.map(e => ({
            ...e,
            ...('seat' in e ? { seat: other(e.seat) } : {}),
            ...('winner' in e ? { winner: other(e.winner) } : {})
        }))
    };
}

// reveal：衝立将棋でも隠さない（終局のあとの見返しで、手順を作り直すとき）
export function createGameView(game, seat, { since = 0, reveal = false } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    let view = {
        you: seat ?? null,
        fog: game.fog,          // 衝立将棋
        fouls: [...game.fouls], // 反則の回数（両方に知らせる）
        fouled: [],
        foulLimit: FOUL_LIMIT,
        variant: game.variant,  // 'mini' は 3×4、'five' と 'kyoto'（京都将棋）は 5×5 の盤、'tori'（禽将棋）は 7×7
        noHand: game.noHand,    // 持ち駒なし
        goal: game.goal,        // 'check' は王手で勝ち
        ...(game.annan ? { annan: true } : {}),   // 安南将棋
        handicap: game.handicap,
        upper: game.upper,     // 駒落ちの上手の席（平手は null）
        layoutSeed: game.layoutSeed,   // 初期配置がランダムのときの seed（通常は null）
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.pos.board],
        hands: game.pos.hands.map(h => [...h]),
        current: game.current,
        phase: game.phase,
        ply: game.ply,
        // 手番の人の指せる手（画面で光らせる）。2人で1台を使うときは、どちらの席のビューでも手番の人の分を入れる
        moves: over ? [] : game.legalMoves().map(moveInfo),
        check: !over && game.inCheck(),
        kings: [...game.pos.kings],
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        winner: game.winner,
        reason: game.reason,
        over,
        clock: clockView(game),
        logs: game.logs.slice(Math.max(0, since)),
        logCount: game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
    if (game.fog) {
        if (!over) {
            if (!reveal) view = hideOpponent(game, seat, view);
        }
        // 終局のあとは全部見せる。画面が手順を作り直して見返せるように、記録も渡す
        else view.record = { players: game.players.map(p => ({ name: p.name, isCPU: p.isCPU })), options: { ...game.options }, commands: game.commands.map(c => ({ ...c, command: { ...c.command } })) };
    }
    return game.senteSeat ? inSideOrder(view) : view;
}
