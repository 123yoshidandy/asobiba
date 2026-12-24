/**
 * プレイヤーから見たビュー（JSON にできる形）
 * リバーシに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 * 協力（options.coop）では、players・you・current・winner は側（0 がふたり）で、席の情報は coop に入れる
 */

import { colorOf, HOLE } from './rules.js';
import { SHOWN_AHEAD } from './numbers.js';
import { threeColor } from './three.js';
import { anywhereSquares, cornersOf, colorValue, shieldsOf } from './special.js';

// 置けないマスを押したときの知らせ。hidden（目隠し）では、石があるかどうかを言わない
export function blockedReason(view, sq, { hidden = false } = {}) {
    if (view.board[sq] === HOLE) return 'そこは穴です';
    if (view.board[sq] && !hidden) return 'そこには石があります';
    if (view.gravity) return '石が落ちた所ではさめる列にだけ置けます';
    return view.three ? 'はさめるマス（なければ石のとなり）に置けます' : '相手の石をはさめるマスに置けます';
}

function cardSquares(game) {
    if (!game.canUseCard()) return [];
    const card = game.cards[game.current];
    if (card === 'anywhere') return anywhereSquares(game.board, game.size);
    const moves = game.moves(game.current);
    return card === 'skip' ? moves.filter(sq => !cornersOf(game.size).includes(sq)) : moves;
}

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const hasSeat = seat !== null && seat !== undefined;
    const myTurn = !over && hasSeat && game.turnSeat() === seat;
    const players = game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU }));
    return {
        you: hasSeat ? game.sideOf(seat) : null,
        players: game.coop
            ? [{ id: 0, name: game.sideName(0), isCPU: players[0].isCPU && players[1].isCPU }, { ...players[2], id: 1 }]
            : players,
        // 協力：見ている席（you）、次に打つ席（turn。終わったあと・相手の番は null）、ふたりの名前
        ...(game.coop ? {
            coop: {
                you: hasSeat ? seat : null,
                turn: !over && game.current === 0 ? game.turnSeat() : null,
                names: [players[0].name, players[1].name]
            }
        } : {}),
        size: game.size ?? 8,
        misere: Boolean(game.misere),
        ...(game.options.gravity ? { gravity: true } : {}),
        ...(game.options.hex ? { hex: true } : {}),
        // 3人で打つ：赤は値 4（返されない石の印と重なるので、そのまま送る）。colors は席ごとの色
        ...(game.three ? { three: true, colors: game.players.map(p => threeColor(p.id, game.blackSeat)) } : {}),
        board: game.three ? [...game.board] : game.board.map(colorValue),
        // 番号の石：マスごとの番号・側ごとの点・側ごとのこの先の番号（どれも全員に見える）
        ...(game.nums ? {
            numbers: true,
            nums: [...game.nums],
            scores: [...game.scores],
            upcoming: game.placed.map(n => game.sequence.slice(n, n + SHOWN_AHEAD))
        } : {}),
        // 特別な手（使わない対局は入れない）：札・使ったか・いま使えるか・好きな所で置けるマス、返されない石の場所
        ...(game.cards ? {
            shields: shieldsOf(game.board),
            special: {
                cards: [...game.cards],
                used: [...game.cardUsed],
                usable: myTurn && game.canUseCard(game.sideOf(seat)),
                // 札を使うときに置けるマス（返されない石は、ふつうに置けるマスと同じ）
                squares: cardSquares(game)
            }
        } : {}),
        current: game.current,
        blackSeat: game.blackSeat ?? 0,
        phase: game.phase,
        ply: game.ply,
        counts: game.counts(),
        // 手番の人の置けるマス（画面で光らせる）。2人で1台を使うときは、どちらの席のビューでも手番の人の分を入れる
        moves: over ? [] : game.moves(game.current),
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove, flips: [...game.lastMove.flips] } : null,
        winner: game.winner,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
