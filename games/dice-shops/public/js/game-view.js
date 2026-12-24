/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 店の札・置いたサイコロ・振った目は全員に見える。札の山の中身・シードは入れない
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        actors: game.actors(),
        round: game.round,
        shops: structuredClone(game.shops),
        rolled: game.rolled ? structuredClone(game.rolled) : null,
        last: game.last ? { ...game.last } : null,
        lastRound: game.lastRound ? structuredClone(game.lastRound) : null,
        winners: [...game.winners],
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, money: p.money, notes: p.notes, dice: p.dice, white: p.white })),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
