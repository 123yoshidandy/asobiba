/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * web-games の npm run dev:online（手元のテスト用サーバー）と、AWS の対戦サーバーが、この定義を使う
 *
 * 部屋には参加者・設定・シード・操作の記録・始まりの時刻だけを保存し、操作を受けるたびに記録から再現する
 * 玉の出る目は、サーバー側のゲーム（シード付きの乱数）が決める。ベットは全員が同時に行い、全員が賭け終えたら玉を回す
 * ビューには、ほかの席のベット（玉が回るまで）・シード・乱数の状態を入れない
 * 時間切れ（ベットは前回と同じ賭け、次へは進める）は、Lambda がタイマーを持てないので、期限（deadline）にして、
 * 届いたメッセージ（端末が送る ping を含む）のたびに確かめる。時刻はサーバーが付けて記録する
 * オンライン対戦は「対戦」モードだけ（遊び放題は1人用）
 */

import Game, { MAX_PLAYERS, CLIENT_COMMANDS, ROUND_COUNTS, TIME_LIMITS, START_CHIPS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';

const pickNumber = (value, allowed, fallback) => (allowed.includes(Number(value)) ? Number(value) : fallback);
const elapsed = (game, now) => {
    const t = now - (game.startedAt ?? Number.NaN);
    return Number.isFinite(t) ? Math.max(0, t) : undefined;
};

export default {
    minPlayers: 2,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',

    // 部屋の設定：CPU の強さ・ラウンド数（どちらもロビーでホストが決める）
    settings: {
        defaults: () => ({ level: 'normal', rounds: '20' }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            // 古い強さの名前（hard など）は読み替える
            return {
                level: normalizeLevel(next.level),
                rounds: String(pickNumber(next.rounds, ROUND_COUNTS, 20))
            };
        }
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, settings, random, now }) => {
        const game = new Game(
            players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
            {
                seed: Math.floor(random() * 2 ** 32),
                mode: 'versus',
                rounds: pickNumber(settings?.rounds, ROUND_COUNTS, 20),
                startChips: START_CHIPS,
                level: normalizeLevel(settings?.level)
            }
        );
        game.startedAt = now;
        return game;
    },

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => ({ ...game.persist(), startedAt: game.startedAt }),
    restore: (saved) => Object.assign(Game.replay(saved.players, saved.options, saved.commands), { startedAt: saved.startedAt }),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logs.length,
    joinMark: (game) => Math.max(0, game.logs.length - 50),

    actions: {
        command({ game, seat, message, reject, now }) {
            // 操作の中身の検証と、記録する項目の絞り込みは Game.applyCommand が行う（断るときは状態を変えない）
            // 端末から送れるのは、ベットと次へ（やめるは、遊び放題だけなので、対戦では断られる）。時刻と時間切れはサーバーが付ける
            const command = message?.command;
            if (!command || typeof command !== 'object' || !CLIENT_COMMANDS.includes(command.type)) {
                return reject('今はその操作はできません');
            }
            if (!game.applyCommand(seat, command, elapsed(game, now()))) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),
    // 利用者ごとの記録：最後の持ち点がいちばん多い席が勝ち（同点は同じ順位。全員同じなら引き分け）
    result: (game) => {
        const ranks = [];
        game.ranking().forEach(({ seat, rank }) => { ranks[seat] = rank; });
        return { ranks };
    },

    // 人の操作が必要でない CPU の席は、すぐに進める。強さは部屋の設定
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game, { now } = {}) => runCpuStep(game, cpuActors(game)[0], PROFILES[normalizeLevel(game.options.level)], elapsed(game, now)),
        progress: (game) => game.commands.length
    },

    // 時間切れの時刻（いまの段階が始まった時刻 + 制限）
    deadline: (game) => {
        if (game.isOver() || game.startedAt === undefined) return null;
        return game.startedAt + game.phaseSince + TIME_LIMITS[game.phase];
    },
    onDeadline(ctx) {
        const { game } = ctx;
        const t = elapsed(game, ctx.now());
        // 期限の時刻そのものを記録する（届くのが遅れても、再現がずれないように）
        const due = game.phaseSince + TIME_LIMITS[game.phase];
        if (!game.applyCommand(null, { type: 'timeup' }, Math.max(t ?? 0, due))) ctx.ignore();
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（人間の席の印は残るので、終わり方の判定は変わらない。記録の再現もずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone(ctx, { seat, reason }) {
        if (reason !== 'left' || ctx.game.isOver()) return ctx.ignore();
        ctx.game.players[seat].isCPU = true;
    }
};
