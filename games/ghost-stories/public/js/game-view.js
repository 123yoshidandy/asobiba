/**
 * プレイヤーに送るビュー（JSON にできる形）
 * 協力ゲームなので、僧の気と札は全員に見せる。隠すのは幽霊の山の並びだけ（枚数と、魔王の化身まで何枚かは見せる。原作でも数えられる）
 * シードと乱数の状態は入れない。画面はビューだけを見て描く
 */

import { LEVELS, FACING, COLOR_NAMES, ghostOf } from './data.js';
import { planExorcism, exorcismShortage } from './game.js';

// 押せない行動の理由（押せる行動は null）。seat の陽の段階で使う
export function actionReasons(v, seat) {
    const me = v.players[seat];
    const facing = FACING[me.tile];
    const ghosts = v.slots.some(Boolean);
    return {
        help: helpReason(v, seat),
        exorcise: facing.some(s => v.slots[s]) ? null : 'このタイルの前に幽霊がいません',
        buddha: me.buddhas <= 0 ? '仏像を持っていません'
            : facing.some(s => !v.slots[s] && !v.buddhaAt[s]) ? null : '向いた場所に空きがありません',
        mantra: seat !== 3 ? '真言は青の僧の力です'
            : !me.power ? '力が封じられています'
                : v.mantraAt !== null ? '真言の札はもう置いてあります'
                    : ghosts ? null : '幽霊がいません',
        pass: null
    };
}

function helpReason(v, seat) {
    const me = v.players[seat];
    const tile = v.tiles[me.tile];
    if (tile.haunted) return 'このタイルは呪われていて、力を借りられません';
    switch (tile.key) {
        case 'sorcerer':
            if (me.qi < 2) return '気が2つ以上ないと使えません';
            return v.slots.some(s => s && !ghostOf(s.card).incarnation) ? null : '祓える幽霊がいません';
        case 'temple': return v.temple > 0 ? null : '仏像が残っていません';
        case 'cemetery': return v.players.some(p => !p.alive) ? null : '倒れた僧がいません';
        case 'altar': return v.deckCount > 0 ? null : '山が残っていません';
        case 'watch': return v.tiles.some(x => x.haunted) ? null : '呪われたタイルがありません';
        default: return null;
    }
}

const colorCounts = (counts, sep, mark = '') => counts.map((n, c) => (n ? `${COLOR_NAMES[c]}${mark}${n}` : '')).filter(Boolean).join(sep);

// 除霊の出目で、targets を祓うのに使う札か、足りない分を知らせる文。何も選べないときは、向いた幽霊ごとの不足を出す
export function exorciseNote(v, targets) {
    const tao = v.players[v.current].tao;
    const needOf = (slots) => {
        const need = [0, 0, 0, 0, 0];
        slots.forEach(s => { need[ghostOf(v.slots[s].card).color] += v.slots[s].res; });
        return need;
    };
    const dice = v.dice ?? [];
    if (targets.length) {
        const use = planExorcism(needOf(targets), dice, tao);
        if (!use) return `足りません：${colorCounts(exorcismShortage(needOf(targets), dice, tao), '・', 'あと')}`;
        const used = colorCounts(use, '・');
        return used ? `札を${used}使って祓います` : '札を使わずに祓えます';
    }
    const facing = FACING[v.players[v.current].tile].filter(s => v.slots[s]);
    if (!facing.length || facing.some(s => planExorcism(needOf([s]), dice, tao))) return '出目と札で祓う幽霊を選んでください';
    return `祓えません：${facing.map(s => colorCounts(exorcismShortage(needOf([s]), dice, tao), '・', 'あと')).join('／')}`;
}

export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const incInDeck = game.deck.indexOf(game.incarnation);
    const pending = game.phase === 'place' ? game.queue[0] : null;
    return {
        you: seat,
        level: game.options.level,
        levelName: LEVELS[game.options.level].name,
        turnNo: game.turnNo,
        current: game.current,
        phase: game.phase,
        moved: game.moved,
        actors: game.actors(),
        players: game.players.map(p => ({
            id: p.id,
            name: p.name,
            isCPU: p.isCPU,
            qi: p.qi,
            tao: [...p.tao],
            tile: p.tile,
            alive: p.alive,
            buddhas: p.buddhas,
            power: game.powerActive(p.id)
        })),
        tiles: game.tiles.map(t => ({ ...t })),
        slots: game.slots.map((s, i) => (s ? { card: s.card, haunter: s.haunter, res: game.resistance(i) } : null)),
        buddhaAt: [...game.buddhaAt],
        temple: game.temple,
        prayer: game.prayer,
        mantraAt: game.mantraAt,
        deckCount: game.deck.length,
        // 魔王の化身が出るまでに引く枚数（山にいなければ null）
        untilIncarnation: incInDeck >= 0 ? game.deck.length - incInDeck : null,
        incarnation: game.incarnation,
        incarnationOut: incInDeck < 0,
        discardCount: game.discard.length,
        pending,
        placeOptions: pending !== null ? game.placeOptions(pending) : [],
        pendingCount: game.phase === 'place' ? game.queue.length : 0,
        dice: game.dice ? [...game.dice] : null,
        diceCount: game.diceCount(game.current),
        lastRoll: game.lastRoll ? { ...game.lastRoll, faces: [...game.lastRoll.faces] } : null,
        hauntedCount: game.hauntedCount(),
        result: game.result ? { ...game.result } : null,
        logs: game.logs.filter(l => l.n > since).map(l => ({ ...l })),
        logTotal: game.logTotal,
        events: events ? game.events.map(e => ({ ...e })) : [],
        pendingGhost: pending !== null ? { ...ghostOf(pending) } : null
    };
}
