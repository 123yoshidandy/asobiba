/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * オンライン対戦では、このビューをそのまま各端末に送る
 * - 山札は枚数だけ。シードと乱数の状態は入れない
 * - 陰謀カードの手札とロードは本人にだけ見せる（終わったら全員に見せる）
 * - 達成したクエストは、プロット以外は本人にだけ見せる（ロードの見当がつくため）。ほかの人には枚数だけ
 * - 受けているクエストと資源・点・建物は全員に見せる
 */

import { BUILDING_BY_ID, HARBORS } from './cards.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const actors = game.actors();
    const over = game.isOver();
    const head = game.queue[0] ?? null;
    const mine = (p) => p.id === seat || over;
    const myTurn = seat !== null && actors.includes(seat);
    return {
        you: seat,
        round: game.round,
        rounds: game.rounds,
        phase: game.phase,
        current: game.current,
        firstPlayer: game.firstPlayer,
        actors,
        players: game.players.map(p => ({
            id: p.id,
            name: p.name,
            isCPU: p.isCPU,
            res: { ...p.res },
            vp: p.vp,
            agents: p.agents,
            agentsLeft: p.agentsLeft,
            quests: [...p.quests],
            completed: mine(p) ? [...p.completed] : [],
            completedCount: p.completed.length,
            plots: [...p.plots],
            intrigue: mine(p) ? [...p.intrigue] : [],
            intrigueCount: p.intrigue.length,
            lord: mine(p) ? p.lord : null,
            final: p.final ? { ...p.final } : null
        })),
        occupied: structuredClone(game.occupied),
        buildings: game.buildings.map(b => ({ ...b })),
        hall: game.hall.map(h => (h ? { ...h } : null)),
        inn: [...game.inn],
        questDeckCount: game.questDeck.length,
        intrigueDeckCount: game.intrigueDeck.length,
        buildingDeckCount: game.buildingDeck.length,
        ambassador: { ...game.ambassador },
        // 決めることは、答える本人にだけ中身を見せる
        pending: head ? (head.seat === seat ? { ...structuredClone(head), ...pendingExtra(game, head) } : { type: head.type, seat: head.seat }) : null,
        legal: myTurn && !head ? game.legalSpaces(seat) : [],
        // 置けない理由（盤の上の見えているものと、自分の持ち物だけから分かること）
        blocked: myTurn && !head ? blockedReasons(game, seat) : null,
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since)),
        logCount: game.logs.length,
        commandCount: game.commands.length
    };
}

function pendingExtra(game, head) {
    if (head.type === 'complete') return { quests: game.completable(head.seat) };
    if (head.type === 'target') return { spaces: game.zoarTargets(head.seat) };
    if (head.type === 'opponent') return { seats: game.opponents(head.seat) };
    return {};
}

function blockedReasons(game, seat) {
    const legal = new Set(game.legalSpaces(seat));
    return Object.fromEntries(game.allSpaces().filter(s => !legal.has(s)).map(s => [s, whyNot(game, seat, s)]));
}

function whyNot(game, seat, space) {
    const p = game.players[seat];
    if (game.occupied[space]) return 'もうエージェントがいます';
    if (HARBORS.includes(space)) return game.phase === 'reassign' ? '置き直しでは港に置けません' : '陰謀カードがありません';
    if (space === 'builders') return '金貨が足りず、建てられる建物がありません';
    const b = space.startsWith('b:') ? BUILDING_BY_ID[space.slice(2)] : null;
    if (b?.gain.pay && p.res.g < b.gain.pay) return `金貨${b.gain.pay}がいります`;
    if (b?.special === 'palace') return '大使はもう取られています';
    if (b?.special === 'zoar') return '使える相手の場所がありません';
    return '今は置けません';
}
