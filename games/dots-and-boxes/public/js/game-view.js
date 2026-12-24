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
        shape: s.shape ?? 'square',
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

// 受け取った出来事を、番号順に積む（オンラインのビューには、新しい出来事だけが入る）
export function mergeEvents(list, events, keep = 200) {
    const last = list.at(-1)?.seq ?? 0;
    return [...list, ...events.filter(e => e.seq > last)].slice(-keep);
}

// 同じ席が続けて引いた線をまとめる：[{ seat, edges, boxes }]。終局は { end: true, winners }
export function turnRuns(events) {
    const runs = [];
    for (const e of events) {
        if (e.type === 'end') runs.push({ end: true, winners: e.winners });
        if (e.type !== 'line') continue;
        let run = runs.at(-1);
        if (!run || run.end || run.seat !== e.seat) {
            run = { seat: e.seat, edges: [], boxes: [] };
            runs.push(run);
        }
        run.edges.push(e.e);
        run.boxes.push(...e.taken);
    }
    return runs;
}

// ビューから、rules.js の関数に渡せる状態を作る（画面で取れる四角を調べるため）
export function stateFromView(view) {
    return {
        size: view.size,
        ...(view.shape && view.shape !== 'square' ? { shape: view.shape } : {}),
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
