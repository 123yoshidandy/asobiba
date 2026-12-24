import { SIZE, createGame, applyCommand, positions, placeOn } from '../public/js/game.js';

// ほどほどに考える打ち手：消せる数が多く、置いたあとの盤の欠けと区切りが少ない所に置く
function rating(board) {
    let edges = 0;
    let filled = 0;
    for (let i = 0; i < board.length; i++) {
        if (board[i]) filled++;
        if (i % SIZE < SIZE - 1 && Boolean(board[i]) !== Boolean(board[i + 1])) edges++;
        if (i + SIZE < board.length && Boolean(board[i]) !== Boolean(board[i + SIZE])) edges++;
    }
    return -edges - filled;
}

export function autoMove(game) {
    let best = null;
    game.tray.forEach((id, slot) => {
        if (id === null) return;
        for (const [row, col] of positions(game.board, id)) {
            const after = placeOn(game.board, id, row, col);
            const score = (after.rows.length + after.cols.length) * 8 + rating(after.board);
            if (!best || score > best.score) best = { score, slot, row, col };
        }
    });
    return best && { type: 'place', slot: best.slot, row: best.row, col: best.col };
}

export function autoPlay(seed, difficulty, limit = 2000) {
    const game = createGame(seed, difficulty);
    while (game.phase === 'play' && game.placed < limit) applyCommand(game, autoMove(game));
    return game;
}
