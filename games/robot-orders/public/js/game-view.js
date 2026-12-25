/**
 * プレイヤーから見たビュー（JSON にできる形）
 * - 隠す情報は、ほかの人の手札と、伏せて並べた命令。全員がそろうまでは「決めたかどうか」だけを入れる
 * - 手札（hand）と自分の命令（yourProgram）は、本人のビューにだけ入る
 * - 種と操作の記録は入れない。開いたあとの命令と動きは lastRound に直前の1回分だけを入れる
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const mine = seat !== null && seat !== undefined && Boolean(game.players[seat]);
    return {
        you: mine ? seat : null,
        hand: mine && !game.isOver() ? [...game.hands[seat]] : [],
        yourProgram: mine && game.programs[seat] ? [...game.programs[seat]] : null,
        board: game.options.board,
        players: game.players.map((p, i) => {
            const robot = game.robots[i];
            return {
                id: p.id, name: p.name, isCPU: p.isCPU, cell: robot.cell, dir: robot.dir, alive: robot.alive,
                flags: robot.flags, home: robot.home, ready: game.programs[i] !== null
            };
        }),
        round: game.round,
        phase: game.phase,
        winners: [...game.winners],
        lastRound: structuredClone(game.lastRound),
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length
    };
}
