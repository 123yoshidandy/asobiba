/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・オプション・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 五目並べに隠す情報はない。乱数は、始めるときにどちらの席が黒かを決めるシードだけ（ビューには入れない）
 * 待った（1手戻す）は、ローカルの対戦だけにする
 *
 * 協力（ロビーの設定 team が coop）：部屋は人2人のままで、相手の CPU は部屋の席にせず、ゲームの3つ目の席に足す。
 * ゲームの席 0・1 は部屋の席と同じ。部屋を出た人の席は CPU が引き継ぐ（相手の CPU も引き継ぐ CPU も、ロビーで選んだ強さ）。記録は、ふたりに同じ結果が付く
 *
 * 3人（ロビーの設定 count が '3'）：部屋の3人（CPU も可）が3色で打つ。部屋を出た人の席は CPU が引き継いで、残りで続ける
 *
 * 持ち時間（ロビーの設定 clock）：時刻はサーバーが決める
 * - 手番が始まった時刻（turnStartedAt。サーバーの時刻）を記録と一緒に保存し、操作が届いた時刻との差を、その手にかかった時間にする
 * - 時間切れは、次の操作が届いたときと、期限（deadline）で確かめる。Lambda はタイマーを持てないので、期限は届いたメッセージのたびに見る
 *   （端末は、相手の時計が0になったら ping を送る）
 * - CPU は考えた時間も自分の時計で使い、人の手番はそのあとから数える
 */

import Game, { PLAYERS, TRIO_PLAYERS, COMMAND_FIELDS, CLOCK_PRESETS, VARIANTS, normalizeOptions, clockOption, trioConflict, specialConflict, renjuConflict, orderConflict } from '../../public/js/game.js';
import { SIZES, FIELDS } from '../../public/js/rules.js';
import { createGameView } from '../../public/js/game-view.js';
import { GameError } from 'netplay-kit/server/room-service.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

const DEFAULT_SIZE = '15';

// 盤の形を確かめて足す。重力と消える石は組み合わせないので、あとから選んだ方を残す
function withField(patch, current, settings) {
    let field = Object.hasOwn(FIELDS, patch?.field) ? patch.field : current?.field ?? 'plain';
    if (field === 'gravity' && (settings.variant === 'vanish' || (settings.variant === 'special' && !Object.hasOwn(patch ?? {}, 'variant')))) {
        if (Object.hasOwn(patch ?? {}, 'field')) settings.variant = 'standard';
        else field = 'plain';
    }
    return { ...settings, field };
}

// 特別な手と一緒に使えない決まりは、理由を出して断る（人数を3人にしたときは、withCount が特別な手を外す）
function withSpecial(settings) {
    if (settings.variant === 'renju') {
        const why = renjuConflict({ size: settings.size, field: settings.field });
        if (why) throw new GameError(why);
    }
    if (settings.variant === 'order') {
        const why = orderConflict({ coop: settings.team === 'coop', swap: settings.swap === 'on', field: settings.field });
        if (why) throw new GameError(why);
    }
    if (settings.variant !== 'special') return settings;
    const reason = specialConflict({ coop: settings.team === 'coop', swap: settings.swap === 'on', field: settings.field });
    if (reason) throw new GameError(reason);
    return settings;
}

// 人数（'2'・'3'。設定がない古い部屋は2人）。3人で使えない決まりは、選ぼうとしたら理由を出して断り、人数を3人にしたときは外す
function withCount(patch, current, settings) {
    const count = ['2', '3'].includes(patch?.count) ? patch.count : current?.count ?? '2';
    if (count !== '3') return { ...settings, count };
    const chosen = (next) => trioConflict({
        coop: next.team === 'coop', swap: next.swap === 'on', variant: next.variant, clock: next.clock && next.clock !== 'none'
    });
    const reason = patch?.count === undefined ? chosen({ ...patch }) : null;
    if (reason) throw new GameError(reason);
    return { ...settings, count, team: 'versus', swap: 'off', clock: 'none', variant: ['misere', 'special', 'renju', 'caro', 'order'].includes(settings.variant) ? 'standard' : settings.variant };
}

// ロビーで決める盤の大きさ（文字で持つ。'15'・'10'）と持ち時間（CLOCK_PRESETS の名前。既定はなし）と遊び方（VARIANTS の名前。既定はふつう）
// とスワップ（'off'・'on'。既定は off。黒の最初の1手のあと、白が色を入れ替えられる。入れ替えは操作 swap として記録に残る）
const level = levelSettings(normalizeLevel, {
    base: {
        // team（versus・coop）と、協力の先手 first（random・team・cpu。対戦では使わない）
        defaults: () => ({ size: DEFAULT_SIZE, clock: 'none', variant: 'standard', swap: 'off', field: 'plain', team: 'versus', first: 'random', count: '2' }),
        validate: (patch, current) => withSpecial(withCount(patch, current, withField(patch, current, {
            size: SIZES.map(String).includes(String(patch?.size)) ? String(patch.size) : current?.size ?? DEFAULT_SIZE,
            clock: Object.hasOwn(CLOCK_PRESETS, patch?.clock) ? patch.clock : current?.clock ?? 'none',
            variant: Object.hasOwn(VARIANTS, patch?.variant) ? patch.variant : current?.variant ?? 'standard',
            swap: ['off', 'on'].includes(patch?.swap) ? patch.swap : current?.swap ?? 'off',
            team: ['versus', 'coop'].includes(patch?.team) ? patch.team : current?.team ?? 'versus',
            first: ['random', 'team', 'cpu'].includes(patch?.first) ? patch.first : current?.first ?? 'random'
        })))
    }
});

export default {
    minPlayers: PLAYERS,
    maxPlayers: TRIO_PLAYERS,
    maxPlayersFor: (settings) => (settings.count === '3' ? TRIO_PLAYERS : PLAYERS),   // 部屋に入れる人数は、人数の設定に合わせる
    allowCpu: true,
    // 部屋の人数は、設定の人数（2人か3人）にそろえて始める
    canStart: (lobby) => {
        const want = lobby.settings?.count === '3' ? TRIO_PLAYERS : PLAYERS;
        const have = lobby.players.filter(p => !p.left).length;
        if (have === want) return null;
        return want === TRIO_PLAYERS ? '3人の設定です。3人そろえてください（CPU も足せます）' : '2人の設定です。人数を3人にするか、1人外してください';
    },
    // 乱数は先手（黒）の席を決めるだけで、隠れた情報も先の乱数もない
    perfectInformation: true,

    // ロビーの設定（CPU の強さは levelSettings が足す）
    settings: level,

    // 黒の席はサーバーの乱数で決める（シードをオプションに残し、記録から同じ席を再現する）
    create: ({ players, settings, random, now }) => {
        const clock = clockOption(settings?.clock);
        const seed = Math.floor((random ?? Math.random)() * 2 ** 32);
        let variant = Object.hasOwn(VARIANTS, settings?.variant) ? settings.variant : 'standard';
        if (variant === 'special' && specialConflict({ coop: settings?.team === 'coop', swap: settings?.swap === 'on', field: settings?.field, trio: settings?.count === '3' })) variant = 'standard';
        if (variant === 'renju' && renjuConflict({ size: settings?.size, field: settings?.field, trio: settings?.count === '3' })) variant = 'standard';
        if (variant === 'order' && orderConflict({ coop: settings?.team === 'coop', swap: settings?.swap === 'on', field: settings?.field, trio: settings?.count === '3' })) variant = 'standard';
        const swap = settings?.swap === 'on';
        const field = Object.hasOwn(FIELDS, settings?.field) && !(settings.field === 'gravity' && variant === 'vanish') ? settings.field : 'plain';
        const trio = settings?.count === '3' && players.length === TRIO_PLAYERS;
        const coop = !trio && settings?.team === 'coop';
        const black = coop ? { team: 0, cpu: 1 }[settings.first] : undefined; // 決めていなければシードで決める
        const teamOptions = coop ? { coop, ...(black === undefined ? {} : { black }) } : {};
        const merged = { seed, field, ...(settings?.size ? { size: Number(settings.size) } : {}), ...(clock ? { clock } : {}), variant, ...(swap ? { swap } : {}), ...teamOptions };
        if (trio) {
            const options = normalizeOptions({ seed, field, trio, ...(settings?.size ? { size: Number(settings.size) } : {}), variant: ['misere', 'special', 'renju', 'caro', 'order'].includes(variant) ? 'standard' : variant });
            const game = new Game(level.players(players, settings), options);
            game.turnStartedAt = now ?? 0;
            return game;
        }
        let checked;
        try {
            checked = normalizeOptions(merged);
        } catch {
            checked = normalizeOptions({ seed, field, ...(clock ? { clock } : {}), variant, ...(swap ? { swap } : {}), ...teamOptions });
        }
        const roster = coop ? [...players, { name: 'CPU', isCPU: true }] : players;
        const game = new Game(level.players(roster, settings), checked);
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

    // 利用者ごとの記録に使う結果：勝った席か、引き分け。協力は、ふたりとも勝ちか、ふたりとも負け
    result: (game) => {
        if (!game.isOver()) return null;
        if (game.winner === null) return { draw: true };
        return game.coop ? { coop: true, won: game.winner === 0 } : { winners: [game.winner] };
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
    // 協力は2人が味方なので、自分で出ても CPU が引き継ぐ
    leaveEffect: (settings) => (settings?.team === 'coop' || settings?.count === '3' ? 'cpu' : 'resign'),
    onPlayerGone: level.takeover({ onLeave: (game, seat) => !game.coop && !game.trio && game.applyCommand(seat, { type: 'resign' }) })
};
