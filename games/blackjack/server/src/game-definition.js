/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・設定・シード・操作の記録・始まりの時刻だけを保存し、操作を受けるたびに記録から再現する
 * ディーラー（サーバー）が進める。ディーラーの伏せ札は、開くまでビューに入れない。シューの並びとシードも送らない
 * ベット・手の選択は全員が同時に行う。時間切れ（ベットは前回と同じ額、手はスタンド、次へ）は、Lambda がタイマーを持てないので
 * 期限（deadline）にして、届いたメッセージ（端末が送る ping を含む）のたびに確かめる。時刻はサーバーが付けて記録する
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, CLIENT_COMMANDS, DECK_COUNTS, ROUND_COUNTS, SOFT17, TIME_LIMITS, START_CHIPS } from '../../public/js/game.js';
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

    // 部屋の設定：CPU の強さ・デッキ数・ラウンド数・ソフト17・親の札を表向き・親の人数（どれもロビーでホストが決める）
    settings: {
        defaults: () => ({ level: 'normal', decks: '6', rounds: '20', soft17: 'stand', exposed: 'off', dealers: '1', spanish: 'off' }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            // スパニッシュ21 と、親の札を2枚見せるは、組み合わせない（あとから選んだ方を残す）
            if (patch?.spanish === 'on') next.exposed = 'off';
            else if (patch?.exposed === 'on') next.spanish = 'off';
            // 古い強さの名前（hard など）は読み替える
            return {
                level: normalizeLevel(next.level),
                decks: String(pickNumber(next.decks, DECK_COUNTS, 6)),
                rounds: String(pickNumber(next.rounds, ROUND_COUNTS, 20)),
                soft17: SOFT17.includes(next.soft17) ? next.soft17 : 'stand',
                exposed: next.exposed === 'on' ? 'on' : 'off',
                dealers: next.dealers === '2' ? '2' : '1',
                spanish: next.spanish === 'on' ? 'on' : 'off'
            };
        }
    },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, settings, random, now }) => {
        const game = new Game(
            players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
            {
                seed: Math.floor(random() * 2 ** 32),
                decks: pickNumber(settings?.decks, DECK_COUNTS, 6),
                rounds: pickNumber(settings?.rounds, ROUND_COUNTS, 20),
                soft17: SOFT17.includes(settings?.soft17) ? settings.soft17 : 'stand',
                exposed: settings?.exposed === 'on',
                spanish: settings?.spanish === 'on',
                dealers: settings?.dealers === '2' ? 2 : 1,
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
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

    actions: {
        command({ game, seat, message, reject, now }) {
            // 操作の中身の検証と、記録する項目の絞り込みは Game.applyCommand が行う（断るときは状態を変えない）
            // 端末から送れるのは、ベット・ヒット・スタンド・ダブル・スプリット・次へ。時刻と時間切れはサーバーが付ける
            const command = message?.command;
            if (!command || typeof command !== 'object' || !CLIENT_COMMANDS.includes(command.type)) {
                return reject('今はその操作はできません');
            }
            if (!game.applyCommand(seat, command, elapsed(game, now()))) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),
    // 利用者ごとの記録：初めより増やした席が勝ち。全員が勝ち（か全員が負け）のときは、引き分けにならないよう、全員同じ勝敗にする
    result: (game) => {
        const won = game.players.map(p => p.chips > game.options.startChips);
        if (won.every(Boolean)) return { coop: true, won: true };
        if (!won.some(Boolean)) return { coop: true, won: false };
        return { ranks: won.map(w => (w ? 1 : 2)) };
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
