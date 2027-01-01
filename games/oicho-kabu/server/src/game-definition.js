/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・設定・シード・操作の記録・始まりの時刻だけを保存し、操作を受けるたびに記録から再現する
 * サーバーが札を配って進める。ほかの席の札は、勝負で全員の札を開くまでビューに入れない。山札の並びとシードも送らない
 * 手の選択は子が全員同時に行い、子が終えたら親が行う。全員が出し終えたら、札を公開する
 * 時間切れ（手は勝負、次へ）は、Lambda がタイマーを持てないので
 * 期限（deadline）にして、届いたメッセージ（端末が送る ping を含む）のたびに確かめる。時刻はサーバーが付けて記録する
 */

import Game, { MAX_PLAYERS, CLIENT_COMMANDS, ROUND_COUNTS, DEFAULT_ROUNDS, TIME_LIMITS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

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

    // 部屋の設定：CPU の強さ・回数（どちらもロビーでホストが決める）
    settings: {
        defaults: () => ({ level: 'normal', rounds: String(DEFAULT_ROUNDS) }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            // 古い強さの名前（hard など）は読み替える
            return {
                level: normalizeLevel(next.level),
                rounds: String(pickNumber(next.rounds, ROUND_COUNTS, DEFAULT_ROUNDS))
            };
        }
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, settings, random, now }) => {
        const game = new Game(
            players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
            {
                seed: Math.floor(random() * 2 ** 32),
                rounds: pickNumber(settings?.rounds, ROUND_COUNTS, DEFAULT_ROUNDS),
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
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

    actions: {
        command({ game, seat, message, reject, now }) {
            // 操作の中身の検証と、記録する項目の絞り込みは Game.applyCommand が行う（断るときは状態を変えない）
            // 端末から送れるのは、ヒット・スタンド・次へ。時刻と時間切れはサーバーが付ける
            const command = message?.command;
            if (!command || typeof command !== 'object' || !CLIENT_COMMANDS.includes(command.type)) {
                return reject('今はその操作はできません');
            }
            // 「次へ」は、画面に出ていた結果の回の番号（seen）を添えて届く。先に回が進んでいたら、次の回の結果を飛ばさないように、何もせず今の状態を返す
            // 番号を添えない古い画面は、そのまま受ける
            if (command.type === 'next' && command.seen !== undefined && command.seen !== game.round) return;
            if (!game.applyCommand(seat, command, elapsed(game, now()))) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),
    // 利用者ごとの記録：ポイントの合計の順位（同じ点は同じ順位。全員同じなら引き分け）
    result: (game) => {
        const ranking = game.ranking();
        return { ranks: game.players.map(p => ranking.find(r => r.seat === p.id).rank) };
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
    onPlayerGone: cpuTakesOver()
};
