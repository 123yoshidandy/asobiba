/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・オプション・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 囲碁に乱数はない。隠す情報があるのはファントム碁だけで、game-view.js が打つ段階のビューから除く（死に石の見込みは、盤から作るシードで決まる）。黒の席は create に渡される firstSeat（毎回ランダム）で決まる（置き碁は席0が黒）。待った（1手戻す）は、ローカルの対戦だけにする
 * 死に石を決める段階は、2人とも確定したら終わる（どちらかが指定を変えたら、確定はやり直し）
 *
 * 変わった遊び方（ロビーの設定 variant。game.js の VARIANTS）：石取りは盤の大きさの設定を使わず 9路。ファントム碁も 9路。2手ずつは盤の大きさの設定どおり。設定がない古い部屋は、ふつう
 *
 * ペア碁（遊び方 pair）：4人（人は2人以上。空いた席はロビーで CPU を足す）。席の偶数と奇数が組。持ち時間はなし。
 * 抜けた席は CPU が引き継ぐ（組の相手が残るので、投了にしない）。成績は、勝った組の2人の勝ち
 *
 * 持ち時間（ロビーの設定 clock）：時刻はサーバーが決める
 * - 手番が始まった時刻（turnStartedAt。サーバーの時刻）を記録と一緒に保存し、操作が届いた時刻との差を、その手にかかった時間にする
 * - 時間切れは、次の操作が届いたときと、期限（deadline）で確かめる。Lambda はタイマーを持てないので、期限は届いたメッセージのたびに見る
 *   （端末は、相手の時計が0になったら ping を送る）
 * - CPU は考えた時間も自分の時計で使い、人の手番はそのあとから数える
 * - 死に石を決める段階では、どちらの時計も止まる
 */

import Game, { PLAYERS, PAIR_PLAYERS, COMMAND_FIELDS, CLOCK_PRESETS, VARIANTS, normalizeOptions, clockOption, variantOptions, TORUS_SIZES, PHANTOM_SIZE } from '../../public/js/game.js';
import { SIZES } from '../../public/js/rules.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';


// ロビーの設定（CPU の強さは levelSettings が足す）
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ size: '9', variant: 'normal', clock: 'none' }),
        validate: (patch, current) => {
            const size = SIZES.map(String).includes(String(patch?.size)) ? String(patch.size) : current?.size ?? '9';
            const variant = Object.hasOwn(VARIANTS, patch?.variant) ? patch.variant : current?.variant ?? 'normal';
            return {
                // 端つながりは 13路まで。ファントム碁は 9路だけ
                size: variant === 'phantom' ? String(PHANTOM_SIZE) : variant === 'torus' && !TORUS_SIZES.includes(Number(size)) ? String(TORUS_SIZES.at(-1)) : size,
                variant,
                clock: variant === 'pair' ? 'none' : Object.hasOwn(CLOCK_PRESETS, patch?.clock) ? patch.clock : current?.clock ?? 'none'
            };
        }
    }
});

export default {
    minPlayers: PLAYERS,
    maxPlayers: PAIR_PLAYERS,   // 4人はペア碁だけ
    maxPlayersFor: (settings) => (settings.variant === 'pair' ? PAIR_PLAYERS : PLAYERS),
    allowCpu: true,

    canStart: (lobby) => {
        const count = lobby.players.filter(p => !p.left).length;
        if (lobby.settings?.variant === 'pair') return count === PAIR_PLAYERS ? null : 'ペア碁は4人です（CPU を足してください）';
        return count === PLAYERS ? null : '2人で遊びます（席を2つにするか、遊び方を「ペア碁」にしてください）';
    },

    // ロビーで決める盤の大きさ（文字で持つ。'9'・'13'・'19'）と持ち時間（CLOCK_PRESETS の名前。既定はなし）。コミ・置き石は既定の値
    settings: level,

    // options：{ size, komi, handicap }。オンラインの部屋では、ロビーの設定の盤の大きさ・遊び方・持ち時間を使う（正しくなければ既定の値）
    create: ({ players, options, settings, firstSeat, now }) => {
        const clock = settings?.variant === 'pair' ? null : clockOption(settings?.clock);
        const black = firstSeat % 2 === 1 ? { blackSeat: 1 } : {};   // ペア碁は、組（偶数・奇数）で黒を決める
        const variant = variantOptions(settings?.variant);
        const merged = { ...(options ?? {}), ...black, ...(settings?.size ? { size: Number(settings.size) } : {}), ...variant, ...(clock ? { clock } : {}) };
        if (variant.torus && !TORUS_SIZES.includes(merged.size)) merged.size = merged.size > 13 ? 13 : 9;
        let checked;
        try {
            checked = normalizeOptions(merged);
        } catch {
            checked = normalizeOptions({ ...black, ...(variant.torus ? { size: 9 } : {}), ...variant, ...(clock ? { clock } : {}) });
        }
        const game = new Game(level.players(players, settings), checked);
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
            // 操作の中身の検証は Game.applyCommand が行う（断るときは状態を変えない）。記録する項目は決まったものだけ
            const command = message?.command;
            if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) {
                return reject('今はその操作はできません');
            }
            const clean = { type: command.type };
            COMMAND_FIELDS[command.type].forEach(key => { clean[key] = command[key]; });
            const time = now();
            const elapsed = time - game.turnStartedAt;
            // 期限を確かめたあと、操作を受けるまでの間に時間を使い切った
            if (game.isFlagged(elapsed)) {
                game.timeout(game.clockSeat(), elapsed);
                game.turnStartedAt = time;
                return;
            }
            if (!game.applyCommand(seat, clean, elapsed)) return reject(game.lastError ?? '今はその操作はできません');
            game.turnStartedAt = time;
        }
    },

    // 時計が進んでいる席の時間切れの時刻（時計なし・死に石を決める段階・終わったあとは null）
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

    // 勝った組の席の一覧（2人の対局は勝った席。持碁は回数だけ、ペア碁の持碁は引き分け）
    result: (game) => {
        const winner = game.result?.winner;
        if (winner === null || winner === undefined) return game.options.pair && game.result ? { draw: true } : null;
        return { winners: game.membersOf(winner) };
    },

    cpu: {
        needsStep: (game) => isCpuTurn(game),
        // 考えた時間も CPU の時計で使い、人の手番はそのあとから数える
        step: (game, { now = 0 } = {}) => {
            const started = Date.now();
            const moved = runCpuStep(game, { elapsed: now - (game.turnStartedAt ?? now), online: true });
            game.turnStartedAt = now + (Date.now() - started);
            return moved;
        },
        progress: (game) => game.commands.length
    },

    // 自分で部屋を出た人は投了（負け）にする。切断は戻ってくるかもしれないので待ち、残った人が席を替えたら、CPU（ロビーで選んだ強さ）が続ける
    leaveEffect: (settings) => (settings?.variant === 'pair' ? 'cpu' : 'resign'),
    onPlayerGone: level.takeover({ onLeave: (game, seat) => !game.options.pair && game.applyCommand(seat, { type: 'resign' }) })
};
