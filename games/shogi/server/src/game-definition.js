/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 隠す情報があるのは衝立将棋だけ（ビューに入れない。game-view.js）。進行に乱数はない。先手の席は create に渡される firstSeat（毎回ランダム）で決まる（駒落ちは、上手の席の決め方を優先する）。待った（1手戻す）は、ローカルの対局だけにする
 * 駒落ち（ロビーの設定 handicap と giver）：giver がホストなら席0、相手なら席1が上手になる
 * 初期配置（ロビーの設定 layout）：ランダムなら、部屋を作るときに seed を決めて記録に入れる。駒落ちのときは使わない
 *
 * 持ち時間（ロビーの設定 clock）：時刻はサーバーが決める
 * - 手番が始まった時刻（turnStartedAt。サーバーの時刻）を記録と一緒に保存し、操作が届いた時刻との差を、その手にかかった時間にする
 * - 時間切れは、次の操作が届いたときと、期限（deadline）で確かめる。Lambda はタイマーを持てないので、期限は届いたメッセージのたびに見る
 *   （端末は、相手の時計が0になったら ping を送る）
 * - CPU は考えた時間も自分の時計で使い、人の手番はそのあとから数える
 */

import Game, { PLAYERS, COMMAND_FIELDS, CLOCK_PRESETS, clockOption } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { HANDICAPS } from '../../public/js/rules.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';
import { createSeed } from '../../public/js/random.js';

const GIVERS = ['host', 'guest'];   // 駒を落とす側
const LAYOUTS = ['standard', 'random'];   // 初期配置
// 遊び方（ロビーの設定 kind）と、対局の options。ない部屋は本将棋
const KINDS = { standard: {}, check: { goal: 'check' }, mini: { variant: 'mini' }, fog: { fog: true }, five: { variant: 'five' }, kyoto: { variant: 'kyoto' }, nohand: { noHand: true }, annan: { annan: true }, tori: { variant: 'tori' } };
const FIXED_KINDS = new Set(['mini', 'five', 'kyoto', 'annan', 'tori']);   // 駒落ちと初期配置のランダムがない遊び方
const isHandicap = (value) => value === 'none' || Object.hasOwn(HANDICAPS, value);

// ロビーで決める持ち時間（CLOCK_PRESETS の名前。既定はなし）と、駒落ち（HANDICAPS の名前。既定は平手）・駒を落とす側
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ clock: 'none', handicap: 'none', giver: 'host', layout: 'standard', kind: 'standard' }),
        validate: (patch, current) => ({
            clock: Object.hasOwn(CLOCK_PRESETS, patch?.clock) ? patch.clock : current?.clock ?? 'none',
            handicap: isHandicap(patch?.handicap) ? patch.handicap : current?.handicap ?? 'none',
            giver: GIVERS.includes(patch?.giver) ? patch.giver : current?.giver ?? 'host',
            layout: LAYOUTS.includes(patch?.layout) ? patch.layout : current?.layout ?? 'standard',
            kind: Object.hasOwn(KINDS, patch?.kind) ? patch.kind : current?.kind ?? 'standard'
        })
    }
});

export default {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,

    // ロビーの設定（CPU の強さは levelSettings が足す）
    settings: level,

    // 部屋の CPU の強さは、ロビーで選ぶ（強さのない部屋は「ふつう」）。乱数を使うのは、ランダムな初期配置の seed を決めるときだけ
    create: ({ players, settings, firstSeat, now }) => {
        const clock = clockOption(settings?.clock);
        const kind = Object.hasOwn(KINDS, settings?.kind) ? settings.kind : 'standard';
        // 3×4・5×5・京都・安南将棋には、駒落ちと初期配置のランダムがない
        const small = FIXED_KINDS.has(kind);
        const handicap = small ? 'none' : settings?.handicap;
        const options = {
            ...(clock ? { clock } : {}),
            ...(firstSeat === 1 ? { senteSeat: 1 } : {}),
            ...(handicap && handicap !== 'none' ? { handicap, upper: settings.giver === 'guest' ? 1 : 0 }
                : settings?.layout === 'random' && !small ? { layout: 'random', layoutSeed: createSeed() } : {}),
            ...KINDS[kind]
        };
        const game = new Game(level.players(players, settings), options);
        game.turnStartedAt = now ?? 0;
        return game;
    },

    // 保存するのは記録と、手番が始まった時刻だけ。読み込むたびに記録から再現する
    persist: (game) => ({ ...game.persist(), turnStartedAt: game.turnStartedAt }),
    restore: (saved) => {
        const game = Game.replay(saved.players, saved.options, saved.commands);
        game.turnStartedAt = saved.turnStartedAt ?? null;
        return game;
    },

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logs.length,
    joinMark: () => 0,

    actions: {
        command({ game, seat, message, reject, now }) {
            // 操作の中身の検証と、記録する項目の絞り込みは Game.applyCommand が行う（断るときは状態を変えない）
            const command = message?.command;
            if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) {
                return reject('今はその操作はできません');
            }
            const time = now();
            const elapsed = time - game.turnStartedAt;
            // 期限を確かめたあと、操作を受けるまでの間に時間を使い切った
            if (game.isFlagged(elapsed)) {
                game.timeout(game.clockSeat(), elapsed);
                game.turnStartedAt = time;
                return;
            }
            if (!game.applyCommand(seat, command, elapsed)) return reject(game.lastError ?? '今はその操作はできません');
            game.turnStartedAt = time;
        }
    },

    // 時計が進んでいる席の時間切れの時刻（時計なし・終わったあとは null）
    deadline: (game) => {
        const limit = game.clockLimit();
        return limit === null || game.turnStartedAt === null ? null : game.turnStartedAt + limit;
    },
    onDeadline(ctx) {
        const { game } = ctx;
        const seat = game.clockSeat();
        const time = ctx.now();
        if (seat === null || !game.isFlagged(time - game.turnStartedAt)) return ctx.ignore();
        game.timeout(seat, time - game.turnStartedAt);
        game.turnStartedAt = time;
    },

    isOver: (game) => game.isOver(),

    // 利用者ごとの記録に使う結果：勝った席か、引き分け（winner が席でなければ引き分け）
    result: (game) => {
        if (!game.isOver()) return null;
        return Number.isInteger(game.winner) ? { winners: [game.winner] } : { draw: true };
    },

    cpu: {
        needsStep: (game) => isCpuTurn(game),
        // 考えた時間も CPU の時計で使い、人の手番はそのあとから数える
        step: (game, { now = 0 } = {}) => {
            const started = Date.now();
            const moved = runCpuStep(game, { elapsed: now - (game.turnStartedAt ?? now) });
            game.turnStartedAt = now + (Date.now() - started);
            return moved;
        },
        progress: (game) => game.commands.length
    },

    // 自分で部屋を出た人は投了（負け）にする。切断は戻ってくるかもしれないので待ち、残った人が席を替えたら、CPU（ロビーで選んだ強さ）が続ける
    leaveEffect: 'resign',
    onPlayerGone: level.takeover({ onLeave: (game, seat) => game.applyCommand(seat, { type: 'resign' }) })
};
