/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 隠す情報があるのは霧の遊び方だけ（game-view.js が席ごとに除く）。白（先手）の席は create に渡される firstSeat（毎回ランダム）で決まる。待った（1手戻す）は、ローカルの対戦だけにする
 * 引き分けの提案と投了は操作として受ける（投了は手番でなくてもできる）
 * 駒落ち（ロビーの設定 handicap と giver）：giver がホストなら白（席0）、相手なら黒（席1）の駒を外す
 * ポーンの大軍（ロビーの設定 army）：大軍を持つ人が白。random は、ほかの対局と同じくくじで決まる
 *
 * 持ち時間（ロビーの設定 clock）：時刻はサーバーが決める
 * - 手番が始まった時刻（turnStartedAt。サーバーの時刻）を記録と一緒に保存し、操作が届いた時刻との差を、その手にかかった時間にする
 * - 時間切れは、次の操作が届いたときと、期限（deadline）で確かめる。Lambda はタイマーを持てないので、期限は届いたメッセージのたびに見る
 *   （端末は、相手の時計が0になったら ping を送る）
 * - CPU は考えた時間も自分の時計で使い、人の手番はそのあとから数える
 */

import Game, { PLAYERS, COMMAND_FIELDS, CLOCK_PRESETS, VARIANTS, GOALS, clockOption, ruleConflict } from '../../public/js/game.js';
import { CHESS960_COUNT, HANDICAPS } from '../../public/js/rules.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

const GIVERS = ['host', 'guest'];   // 駒を落とす側
const SWITCHES = ['off', 'on'];
const ARMIES = ['random', 'host', 'guest'];   // ポーンの大軍（白）を持つ側
// 一緒にできない組み合わせは、あとから選んだほうを残して、ぶつかるものを外す
function combinedRules(patch, current) {
    const next = {
        goal: Object.hasOwn(GOALS, patch?.goal) ? patch.goal : current?.goal ?? 'standard',
        fog: SWITCHES.includes(patch?.fog) ? patch.fog : current?.fog ?? 'off',
        drops: SWITCHES.includes(patch?.drops) ? patch.drops : current?.drops ?? 'off',
        handicap: isHandicap(patch?.handicap) ? patch.handicap : current?.handicap ?? 'none'
    };
    const off = { goal: 'standard', fog: 'off', drops: 'off', handicap: 'none' };
    // 今回変えた項目を先に残し、そのあと勝ち方、ほかの順
    const changed = Object.keys(off).filter(key => next[key] !== off[key] && next[key] !== (current?.[key] ?? off[key]));
    const order = [...changed, ...Object.keys(off).filter(key => !changed.includes(key))];
    const kept = { ...off };
    for (const key of order) {
        const tried = { ...kept, [key]: next[key] };
        if (!ruleConflict({ goal: tried.goal, fog: tried.fog === 'on', drops: tried.drops === 'on', handicap: tried.handicap })) kept[key] = next[key];
    }
    return kept;
}
const isHandicap = (value) => value === 'none' || Object.hasOwn(HANDICAPS, value);

// ロビーで決める持ち時間（CLOCK_PRESETS の名前。既定はなし）と遊び方（VARIANTS の名前。既定はふつう）、駒落ち（HANDICAPS の名前。既定は平手）・駒を落とす側
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ clock: 'none', variant: 'standard', goal: 'standard', fog: 'off', drops: 'off', handicap: 'none', giver: 'host', army: 'random' }),
        validate: (patch, current) => {
            let variant = Object.hasOwn(VARIANTS, patch?.variant) ? patch.variant : current?.variant ?? 'standard';
            let rules = combinedRules(patch, current);
            // ポーンの大軍・王の競走・2手指し・プログレッシブ・ダックチェスと、一緒にできないものは、あとから選んだほうを残す
            if ((variant === 'horde' || variant === 'racing' || variant === 'marseillais' || variant === 'duck' || variant === 'progressive') && ruleConflict({ variant, goal: rules.goal, fog: rules.fog === 'on', drops: rules.drops === 'on', handicap: rules.handicap })) {
                // 2手指し・プログレッシブ・ダックチェスは駒落ちと組み合わせられるので、駒落ちは残す
                if (patch?.variant === variant && current?.variant !== variant) rules = { goal: 'standard', fog: 'off', drops: 'off', handicap: variant === 'horde' || variant === 'racing' ? 'none' : rules.handicap };
                else variant = 'standard';
            }
            // 小さい盤と「王を中央へ」は、あとから選んだほうを残す
            if (ruleConflict({ goal: rules.goal, variant })) {
                if (patch?.goal === 'hill') variant = 'standard';
                else rules.goal = 'standard';
            }
            return {
                clock: Object.hasOwn(CLOCK_PRESETS, patch?.clock) ? patch.clock : current?.clock ?? 'none',
                variant,
                giver: GIVERS.includes(patch?.giver) ? patch.giver : current?.giver ?? 'host',
                army: ARMIES.includes(patch?.army) ? patch.army : current?.army ?? 'random',
                ...rules
            };
        }
    }
});

export default {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,

    // ロビーの設定（CPU の強さは levelSettings が足す）
    settings: level,

    // 部屋の CPU の強さは、ロビーで選ぶ（強さのない部屋は「ふつう」）。乱数は、チェス960 の並びの番号を決めるときだけ使う（番号はオプションに残し、記録から同じ並びを再現する）
    create: ({ players, settings, firstSeat, random, now }) => {
        const clock = clockOption(settings?.clock);
        const variant = settings?.variant === 'chess960'
            ? { variant: 'chess960', startPos: Math.floor((random ?? Math.random)() * CHESS960_COUNT) % CHESS960_COUNT }
            : settings?.variant && settings.variant !== 'standard' ? { variant: settings.variant } : {};
        const handicap = settings?.handicap && settings.handicap !== 'none'
            ? { handicap: settings.handicap, handicapSeat: settings.giver === 'guest' ? 1 : 0 }
            : {};
        const rules = {
            ...(settings?.goal && settings.goal !== 'standard' ? { goal: settings.goal } : {}),
            ...(settings?.fog === 'on' ? { fog: true } : {}),
            ...(settings?.drops === 'on' ? { drops: true } : {})
        };
        // 駒落ちは、落とす側の決め方（ホストなら白の席0）を優先する。大軍（白）を持つ側を決めたら、その人が白
        const army = settings?.variant === 'horde' && GIVERS.includes(settings.army) ? GIVERS.indexOf(settings.army) : firstSeat;
        const game = new Game(level.players(players, settings), { ...(clock ? { clock } : {}), ...variant, ...handicap, ...rules, ...(army === 1 ? { whiteSeat: 1 } : {}) });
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
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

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
