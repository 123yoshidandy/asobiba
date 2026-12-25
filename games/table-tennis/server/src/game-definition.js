/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 *
 * 作り：サーバーが正。届いたメッセージ（端末が送る ping を含む）のたびに、今の時刻の刻みまで球を進める
 * - 端末が送る操作は、move（ラケットの位置）と swing（打つ向き・速さ・回転と、打ったときに見ていた球の刻み）
 * - 打ち返しは、通信の遅れの分（GRACE 刻み）まで待ち、端末が見ていた刻みで間合いを測る
 * - 保存するのは状態の写し。ビューには、シードと乱数の状態、CPU の考えは入れない
 * - 時刻はサーバーの時計だけで進める（試験の早送りは test-kit/fast-forward.js で足す）
 */

import { createGame, step, applyCommand, serverOf, normalizeLevel } from '../../public/js/game.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

const FRAME_MS = 1000 / 60;
const GRACE = 36;           // 打ち返しを待つ刻み（0.6秒）
const MAX_BEHIND = 600;     // これより長く間が空いたら、その間は止まっていたことにする
const EVENTS = 8;

const emitOf = (game) => (event) => {
    game.events.push({ id: ++game.eventSerial, ...event });
    if (game.events.length > EVENTS) game.events.shift();
};

function advanceToNow(game, now) {
    let target = Math.floor((now - game.startedAt) / FRAME_MS) + game.skew;
    if (target - game.frame > MAX_BEHIND) {
        game.skew -= target - game.frame - MAX_BEHIND;
        target = game.frame + MAX_BEHIND;
    }
    let moved = false;
    while (game.frame < target && game.phase === 'play') {
        step(game, emitOf(game));
        moved = true;
    }
    return moved;
}

const isInt = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

// 打つ番の席か
function canSwing(game, seat) {
    if (game.sub === 'serve') return serverOf(game) === seat && game.wait <= 0;
    return game.sub === 'rally' && Boolean(game.flight) && game.flight.hitter !== seat && !game.flight.fault;
}

function viewOf(game, seat) {
    return {
        you: seat,
        level: game.level,
        phase: game.phase,
        sub: game.sub,
        frame: game.frame,
        wait: game.wait,
        first: game.server,
        points: [...game.points],
        rallies: game.rallies,
        longest: game.longest,
        flight: game.flight ? { ...game.flight } : null,
        racket: [...game.racket],
        startedAt: game.startedAt,
        skew: game.skew,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        winner: game.phase === 'over' ? (game.points[0] > game.points[1] ? 0 : 1) : null,
        events: game.events.map(e => ({ ...e }))
    };
}

export default {
    minPlayers: 2,
    maxPlayers: 2,
    allowCpu: true,
    rematch: 'host',
    perfectInformation: true,
    // 端末は、動かしている間に毎秒10回ほど位置を送る。既定の上限（毎秒10回）では、打ち返しまで捨てられることがある
    messagesPerSecond: 20,
    messagesBurst: 40,

    settings: {
        defaults: () => ({ level: 'normal' }),
        validate: (patch, current) => ({ level: normalizeLevel(patch?.level ?? current?.level) })
    },

    create: ({ players, random, settings, now }) => ({
        ...createGame({ level: settings?.level, seed: Math.floor(random() * 2 ** 32) }),
        players: players.map(({ name, isCPU }, id) => ({ id, name, isCPU: Boolean(isCPU) })),
        online: true,
        grace: GRACE,
        cool2: 0,
        startedAt: now,
        skew: 0,
        events: [],
        eventSerial: 0
    }),

    persist: (game) => structuredClone(game),
    restore: (saved) => structuredClone(saved),

    view: (game, seat) => viewOf(game, seat),
    spectatorView: (game) => viewOf(game, null),

    actions: {
        command({ game, seat, message, reject, now }) {
            const command = message?.command;
            if (!command || !['move', 'swing'].includes(command.type)) return reject('今はその操作はできません');
            if (game.phase !== 'play') return reject('試合は終わっています');
            advanceToNow(game, now());
            if (game.phase !== 'play') return; // 進めている間に決着した
            const { type, x, aim, power, cut } = command;
            if (!isInt(x, -100, 100)) return reject('今はその操作はできません');
            if (type === 'move') {
                applyCommand(game, { type, x }, undefined, seat);
                return;
            }
            if (!isInt(aim, -100, 100) || !isInt(power, 0, 100) || typeof cut !== 'boolean') return reject('今はその操作はできません');
            if (!canSwing(game, seat)) {
                if (command.rally !== game.rallies) return; // 球が替わったあとに届いた打ち返し
                return reject('今は打てません');
            }
            if (command.rally !== game.rallies) return;
            const at = game.flight && Number.isInteger(command.at)
                ? Math.max(game.flight.t - GRACE, Math.min(game.flight.t, command.at))
                : null;
            applyCommand(game, { type, x, aim, power, cut, at }, emitOf(game), seat);
        }
    },

    isOver: (game) => game.phase === 'over',
    result: (game) => (game.phase === 'over' ? { winners: [game.points[0] > game.points[1] ? 0 : 1] } : null),

    deadline: (game) => (game.phase === 'over' ? null : game.startedAt + (game.frame + 1 - game.skew) * FRAME_MS),

    onDeadline(ctx) {
        if (!advanceToNow(ctx.game, ctx.now())) ctx.ignore();
    },

    // 対戦中に自分で部屋を出たら負け（部屋の側で終える）
    leaveEffect: 'lose',

    // 切断したまま替えられた席は、CPU が代わりに続ける
    onPlayerGone: cpuTakesOver({ isOver: (game) => game.phase === 'over' })
};
