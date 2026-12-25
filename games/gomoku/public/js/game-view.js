/**
 * プレイヤーから見たビュー（JSON にできる形）
 * 五目並べに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 * シード（黒の席を決めるだけのもの）はビューに入れない
 * 協力（options.coop）では、players・you・current・winner は側（0 がふたり）で、席の情報は coop に入れる
 */

import { HOLE, EMPTY, renjuFoul, FOUL_NAME } from './rules.js';
import { cardText } from './game.js';

export function clockView(game) {
    if (!game.clock) return null;
    return {
        config: { ...game.clockConfig },
        sides: game.clock.map(side => ({ ...side })),
        running: game.clockSeat(),
        startedAt: game.turnStartedAt ?? null
    };
}

// 石を置けない点（穴・石がある点）を押したときの知らせ。消える石で次に消える自分の石は、そのわけを言う
export function blockedReason(view, sq) {
    if (view.board[sq] === HOLE) return 'そこは穴です';
    const foul = view.forbidden?.find(f => f.sq === sq);
    if (foul) return `そこは禁じ手です（${FOUL_NAME[foul.type]}）`;
    if (view.vanishNext?.[view.current] === sq) return '次に消える石の点には置けません';
    return 'そこには石があります';
}

function forbiddenPoints(game) {
    if (game.isOver() || !game.foulApplies()) return [];
    const list = [];
    for (let sq = 0; sq < game.board.length; sq++) {
        if (game.board[sq] !== EMPTY) continue;
        const type = renjuFoul(game.board, game.size, sq);
        if (type) list.push({ sq, type });
    }
    return list;
}

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const hasSeat = seat !== null && seat !== undefined;
    const { seed, ...options } = game.options;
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
        size: game.size,
        options,
        board: [...game.board],
        current: game.current,
        toPlay: game.colorOf(game.current),
        colors: game.stones.map((_, seat) => game.colorOf(seat)),
        ...(game.trio ? { trio: true } : {}),
        phase: game.phase,
        moveNumber: game.moveNumber,
        myTurn: !over && hasSeat && game.actors().includes(seat),
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        // 遊び方と、消える石で次に消える石（席ごと。なければ null）
        variant: game.variant,
        field: game.field,
        vanishNext: game.stones.map((_, seat) => game.vanishNext(seat)),
        // スワップ：有効か、いま入れ替えを選べるか、入れ替えたか（入れ替えたときの手数も）
        swap: Boolean(game.options.swap),
        canSwap: game.canSwap(),
        swapped: game.swapped,
        swapAt: game.swapAt,
        // 特別な手（使わない対局は入れない）：席ごとの札・使ったか、いま使えるか、札も含めた棋譜
        ...(game.cards ? {
            special: {
                cards: [...game.cards],
                used: [...game.cardUsed],
                usable: hasSeat && !over && game.canUseCard(game.sideOf(seat)) && game.actors().includes(seat),
                kifu: game.commands.filter(c => c.command.type === 'move' || c.command.type === 'card').map(c => ({
                    color: game.colorOf(c.playerId),
                    text: c.command.type === 'card' ? cardText(c.command.card, c.command, game.size) : null,
                    sq: c.command.sq
                }))
            }
        } : {}),
        // 連珠：黒の手番の禁じ手の点（盤から決まるので、誰に見せてもよい）
        ...(game.variant === 'renju' ? { forbidden: forbiddenPoints(game) } : {}),
        // 置いた順の点（手順の表示と目隠しに使う）
        history: game.commands.filter(c => c.command.type === 'move').map(c => c.command.sq),
        // 秩序と混沌：置いた順の石の色
        ...(game.variant === 'order' ? { marks: game.commands.filter(c => c.command.type === 'move').map(c => c.command.stone) } : {}),
        // 持ち時間（時計なしは null）。startedAt は手番が始まった時刻（ローカルは端末の時刻、オンラインはサーバーの時刻）
        clock: clockView(game),
        result: game.result ? structuredClone(game.result) : null,
        winner: game.winner,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
