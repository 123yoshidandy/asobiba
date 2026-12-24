/**
 * プレイヤーに送るビュー（JSON にできる形）
 * 協力ゲームなので、盤面は全員に同じものを見せる。隠すのは、正体の分からない要救助者の印の中身と、残りの印の並びだけ
 * シードや乱数の状態は入れない（入れると、これから出るダイスの目を計算し直せてしまう）
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { NEIGHBORS, isInside, edgeKey } from './board.js';

// 押したマスでできる手の一覧：{ label, cost, command }。今はできないが関係のある手には reason（理由）を付ける
// v はビュー、g はビューから作った判定用のゲーム
export function cellCommands(v, g, cell) {
    const seat = v.current;
    const p = v.players[seat];
    const list = [];
    const add = (label, command, cost = '', relevant = true) => {
        const reason = g.commandError(seat, command);
        if (!reason) list.push({ label, command, cost });
        else if (relevant) list.push({ label, command, cost, reason });
    };
    const fireLabel = v.fire[cell] === 2 ? '火を煙に' : '煙を消す';
    if (cell === p.cell) {
        if (isInside(cell) && v.fire[cell]) add(fireLabel, { type: 'extinguish', cell }, `${g.extCost(seat)}AP`);
        const here = v.pois.filter(x => x.cell === cell && x.revealed);
        here.forEach(x => add(x.treated ? '連れて歩く' : '運ぶ', { type: 'carry', item: `p${x.id}` }, '', !g.carrierOf(`p${x.id}`)));
        v.hazmats.filter(h => h.cell === cell).forEach(h => add('危険物を運ぶ', { type: 'carry', item: `h${h.id}` }, '', !g.carrierOf(`h${h.id}`)));
        add('降ろす', { type: 'drop' }, '', Boolean(p.carry));
        add('手当て', { type: 'treat' }, '1AP', p.role === 'paramedic' && here.some(x => !x.treated));
        add('危険物を処理', { type: 'dispose' }, '2AP', p.role === 'hazmat' && v.hazmats.some(h => h.cell === cell));
        if (v.vehicles) add('放水', { type: 'gun' }, `${p.role === 'driver' ? 2 : 4}AP`, g.onVehicle(seat, 'engine'));
    } else if (p.cell !== null && NEIGHBORS[p.cell].includes(cell)) {
        const cost = g.moveCost(seat, cell);
        if (cost !== null) add('動く', { type: 'move', to: cell }, `${cost}AP`);
        else if (p.carry && v.fire[cell] === 2 && g.passable(p.cell, cell)) add('動く', { type: 'move', to: cell });
        if (isInside(cell) && v.fire[cell]) add(fireLabel, { type: 'extinguish', cell }, `${g.extCost(seat)}AP`, g.passable(p.cell, cell));
        const e = v.edges[edgeKey(p.cell, cell)];
        if (e?.t === 'door') add(e.s === 'open' ? '扉を閉める' : '扉を開ける', { type: 'door', to: cell }, '1AP');
        if (e?.t === 'wall') add(e.d ? '壁を壊す' : '壁を傷める', { type: 'chop', to: cell }, `${p.role === 'rescue' ? 1 : 2}AP`);
    }
    if (cell !== p.cell) add('正体を調べる', { type: 'identify', cell }, '1AP', p.role === 'imaging' && v.pois.some(x => x.cell === cell && !x.revealed));
    return list;
}

// 見逃すと困る出来事（爆発・犠牲・倒れた・救出）の記録か
export const isBigNews = (text) => /爆発|炎に包まれ|倒れ|助け出し/.test(text);

// 結果に添える、最後の延焼のまわりの記録
export const lastSpreadLogs = (logs, count = 4) => logs.filter(l => /延焼|爆発|炎に包まれ|倒れ|ホットスポット|崩れ/.test(l.text) && !/^(勝利|敗北)/.test(l.text)).slice(-count);

export function createGameView(game, seat, { since = 0 } = {}) {
    return {
        you: seat,
        mode: game.options.mode,
        level: game.options.level,
        blaze: game.options.blaze === true,
        turnNo: game.turnNo,
        current: game.current,
        phase: game.phase,
        actors: game.actors(),
        players: game.players.map(p => ({
            id: p.id,
            name: p.name,
            isCPU: p.isCPU,
            role: p.role,
            cell: p.cell,
            ap: p.ap,
            ext: p.ext,
            mv: p.mv,
            cp: p.cp,
            carry: p.carry
        })),
        fire: [...game.fire],
        edges: structuredClone(game.edges),
        damage: game.damage,
        rescued: game.rescued,
        lost: game.lost,
        pois: game.pois.map(x => ({
            id: x.id,
            cell: x.cell,
            revealed: x.revealed,
            victim: x.revealed ? x.victim : null,
            treated: x.treated
        })),
        poiLeft: game.poiPool.length,
        hazmats: game.hazmats.map(h => ({ ...h })),
        hotspots: [...game.hotspots],
        vehicles: game.vehicles ? { ...game.vehicles } : null,
        lastRoll: game.lastRoll ? { ...game.lastRoll } : null,
        unusedRoles: game.unusedRoles(),
        result: game.result ? { ...game.result } : null,
        logs: game.logs.filter(l => l.n > since).map(l => ({ ...l })),
        logTotal: game.logTotal,
        events: game.events.map(e => ({ ...e }))
    };
}
