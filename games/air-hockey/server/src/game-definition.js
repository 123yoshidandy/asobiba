/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 *
 * 作り：サーバーが正。物理は決定的（60Hz・整数）なので、サーバーは「始まりからの時刻 → フレーム数」まで物理を進め、
 *   端末が送る操作（マレットの目標位置）を、サーバーの今のフレームで記録する。端末の時計では時刻を付けない
 * - 各端末は、届いた状態（snap）から物理を自分で進めて見せる（予測）。自分の操作はすぐ反映し、サーバーの状態が届くたびに引き直す
 *   通信の遅れがあっても、パックとマレットの動きがなめらかで、ずれはサーバーの状態へ戻る
 * - 保存するのは、状態の写し（snapshot）と始まりの時刻・早送りの分だけ（操作の記録は、長い試合で大きくなるので持たない）
 * - 期限（deadline）は「次のフレームの時刻」。届いたメッセージ（端末が送る ping を含む）のたびに、今のフレームまで進める
 * - 端末が送れる操作は move だけ。advance（早送り・フレーム数）は、共通の試験が時計を進めずに打つために残している
 *   （画面は送らない。不正は防げない：友達どうしの対戦を想定）
 * ビューには、シード・CPU の乱数に使う値は入らない（CPU の動きは、画面側の予測ではシードなしの近似）
 */

import { createGame, step, advanceTo, applyCommand, snapshot, fromSnapshot, normalizeLevel, normalizePoints, normalizePucks, MIN_PLAYERS, MAX_PLAYERS } from '../../public/js/game.js';
import { FRAME_MS } from '../../public/js/table.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

const MAX_ADVANCE = 600;

const frameAt = (game, now) => Math.max(0, Math.floor((now - game.startedAt) / FRAME_MS)) + game.skew;

const advanceToNow = (game, now) => advanceTo(game, frameAt(game, now));

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',
    perfectInformation: true,

    // events は「今回のメッセージで進めた分に起きたこと」で、保存には持たない（作り直すと空。つなぎ直した端末に、過ぎた演出は流さない）
    // 画面の音と波紋は端末側の予測から出し、反則の知らせはフレーム番号で1回だけにしている
    notRestoredViewKeys: ['events'],

    settings: {
        defaults: () => ({ points: 7, level: 'normal', pucks: 1, moving: false }),
        validate: (patch, current) => ({
            points: normalizePoints(patch?.points ?? current.points),
            level: normalizeLevel(patch?.level ?? current.level),
            // 設定がない古い部屋は、パック1個・ゴール固定
            pucks: normalizePucks(patch?.pucks ?? current.pucks),
            moving: Boolean(patch?.moving ?? current.moving)
        })
    },

    create: ({ players, random, settings, now }) => {
        const game = createGame(players, {
            seed: Math.floor(random() * 2 ** 32),
            points: settings?.points,
            level: settings?.level,
            pucks: settings?.pucks,
            moving: settings?.moving
        });
        game.startedAt = now;
        game.skew = 0;
        return game;
    },

    persist: (game) => ({ snap: snapshot(game), startedAt: game.startedAt, skew: game.skew }),
    restore: (saved) => {
        const game = fromSnapshot(saved.snap);
        game.startedAt = saved.startedAt;
        game.skew = saved.skew ?? 0;
        return game;
    },

    view: (game, seat) => viewOf(game, seat),
    spectatorView: (game) => viewOf(game, null),

    actions: {
        // マレットの目標位置を送る。サーバーの今のフレームまで進めてから、その時刻の操作として記録する
        command({ game, seat, message, reject, now }) {
            const command = message?.command;
            if (!command || command.type !== 'move') return reject('今はその操作はできません');
            if (game.phase === 'over') return reject('試合は終わっています');
            const advance = Number(command.advance ?? 0);
            if (advance > 0) game.skew += Math.min(MAX_ADVANCE, Math.floor(advance));
            advanceToNow(game, now());
            if (game.phase === 'over') return; // 進めている間に決着した（その操作は記録しない）
            if (!applyCommand(game, { type: 'move', seat, x: Number(command.x), y: Number(command.y) })) return reject('今はその操作はできません');
        }
    },

    isOver: (game) => game.phase === 'over',
    result: (game) => (game.winner === null ? { draw: true } : { winners: [game.winner] }),

    deadline: (game) => (game.phase === 'over' ? null : game.startedAt + (game.frame + 1 - game.skew) * FRAME_MS),

    onDeadline(ctx) {
        const { game } = ctx;
        if (!advanceToNow(game, ctx.now())) ctx.ignore();
    },

    // 対戦中に自分で部屋を出たら負け（部屋の側で終える）
    leaveEffect: 'lose',

    // 切断したまま替えられた席は、CPU が代わりに続ける（切断は戻ってくるかもしれないので待つ）
    onPlayerGone: cpuTakesOver({ isOver: (game) => game.phase === 'over' })
};

function viewOf(game, seat) {
    const snap = snapshot(game);
    delete snap.options.seed;
    return {
        you: seat,
        points: game.options.points,
        level: game.options.level,
        phase: game.phase,
        startedAt: game.startedAt,
        skew: game.skew,
        snap,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        scores: [...game.scores],
        winner: game.winner,
        events: game.events.slice(-8).map(e => ({ ...e }))
    };
}
