/**
 * 見る人ごとの見え方
 * ドット&ボックスには隠す情報がない。全員に同じ盤（線を引いた人・四角を取った人・得点）を見せる
 * seat が null なら観戦者
 */

export function createGameView(game, seat, { since = 0 } = {}) {
    const s = game.state;
    return {
        seat,
        current: game.current,
        first: game.first,
        ply: game.commands.filter(c => c.command.type !== 'timeout').length,   // 何手目の局面か（終局のあとの見返し）
        size: s.size,
        misere: Boolean(s.misere),
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, score: s.scores[p.id] })),
        edges: s.edges.slice(),
        boxes: s.boxes.slice(),
        sides: s.sides.slice(),
        options: { ...game.options },
        over: game.isOver(),
        winners: game.winners,
        events: game.events.filter(e => e.seq > since).map(e => ({ ...e })),
        eventSeq: game.eventSeq,
        lastError: game.lastError
    };
}

// ビューから、rules.js の関数に渡せる状態を作る（画面で取れる四角を調べるため）
export function stateFromView(view) {
    return {
        size: view.size,
        players: view.players.length,
        edges: view.edges.slice(),
        boxes: view.boxes.slice(),
        sides: view.sides.slice(),
        scores: view.players.map(p => p.score),
        ...(view.misere ? { misere: true } : {}),
        drawn: view.edges.filter(o => o >= 0).length,
        current: view.current ?? 0,
        result: view.over ? { winners: view.winners, scores: view.players.map(p => p.score) } : null
    };
}
