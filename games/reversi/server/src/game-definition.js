/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * リバーシに隠す情報も乱数もない。黒が先手で、黒の席は create に渡される firstSeat（毎回ランダム）で決まる。待った（1手戻す）は、ローカルの対戦だけにする
 *
 * 協力（ロビーの設定 team が coop）：部屋は人2人のままで、相手の CPU は部屋の席にせず、ゲームの3つ目の席に足す。
 * ゲームの席 0・1 は部屋の席と同じ。部屋を出た人の席は CPU が引き継ぐ（相手の CPU も引き継ぐ CPU も、ロビーで選んだ強さ）。記録は、ふたりに同じ結果が付く。
 * 協力の先手は first（random・team・cpu。対戦では使わない）
 *
 * ロビーの設定：盤の大きさ（size。'6'・'8'・'10'。既定 '8'）と遊び方（rule。'normal'・'misere'。既定 normal）
 * どちらも options に入れて記録し、記録から同じゲームを再現する（既定のままなら options に入れない）
 */

import Game, { PLAYERS, COMMAND_FIELDS, RULES, normalizeOptions, specialConflict, threeConflict, numbersConflict, shapeConflict, SHAPES } from '../../public/js/game.js';
import { SIZES } from '../../public/js/rules.js';
import { GameError } from 'netplay-kit/server/room-service.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';
import { withClockDefinition, FISCHER_PRESETS } from '../../public/js/clock-kit.js';

const DEFAULT_SIZE = '8';

// 特別な手と一緒に使えない決まり（協力・ミゼール）は、理由を出して断る
function withCards(settings) {
    const shaped = shapeConflict({ gravity: settings.shape === 'gravity', hex: settings.shape === 'hex', holes: settings.holes === 'on', noCorners: settings.noCorners === 'on', opening: settings.opening, three: settings.count === '3', cards: settings.cards === 'on', numbers: settings.numbers === 'on' });
    if (shaped) throw new GameError(shaped);
    const reason = settings.cards === 'on' ? specialConflict({ coop: settings.team === 'coop', misere: settings.rule === 'misere', numbers: settings.numbers === 'on' }) : null;
    if (reason) throw new GameError(reason);
    const three = settings.count === '3'
        ? threeConflict({ coop: settings.team === 'coop', misere: settings.rule === 'misere', cards: settings.cards === 'on', opening: settings.opening, numbers: settings.numbers === 'on' })
        : null;
    if (three) throw new GameError(three);
    const numbers = settings.numbers === 'on' ? numbersConflict({ misere: settings.rule === 'misere' }) : null;
    if (numbers) throw new GameError(numbers);
    return settings;
}

// ロビーで決める盤の大きさ（文字で持つ）と遊び方（RULES の名前）
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ size: DEFAULT_SIZE, rule: 'normal', holes: 'off', opening: 'standard', cards: 'off', team: 'versus', first: 'random', noCorners: 'off', count: '2', numbers: 'off', shape: 'normal' }),
        validate: (patch, current) => withCards({
            size: SIZES.map(String).includes(String(patch?.size)) ? String(patch.size) : current?.size ?? DEFAULT_SIZE,
            rule: Object.hasOwn(RULES, patch?.rule) ? patch.rule : current?.rule ?? 'normal',
            holes: ['off', 'on'].includes(patch?.holes) ? patch.holes : current?.holes ?? 'off',
            opening: ['standard', 'random'].includes(patch?.opening) ? patch.opening : current?.opening ?? 'standard',
            team: ['versus', 'coop'].includes(patch?.team) ? patch.team : current?.team ?? 'versus',
            cards: ['off', 'on'].includes(patch?.cards) ? patch.cards : current?.cards ?? 'off',
            first: ['random', 'team', 'cpu'].includes(patch?.first) ? patch.first : current?.first ?? 'random',
            noCorners: ['off', 'on'].includes(patch?.noCorners) ? patch.noCorners : current?.noCorners ?? 'off',
            count: ['2', '3'].includes(patch?.count) ? patch.count : current?.count ?? '2',
            numbers: ['off', 'on'].includes(patch?.numbers) ? patch.numbers : current?.numbers ?? 'off',
            shape: Object.hasOwn(SHAPES, patch?.shape) ? patch.shape : current?.shape ?? 'normal'
        })
    }
});

const definition = {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,

    // ロビーの設定（CPU の強さは levelSettings が足す）
    settings: level,

    // 部屋の CPU の強さは、ロビーで選ぶ（強さのない部屋は「ふつう」）。乱数は使わない
    // 先手（黒）の席は beginMatch が決めた firstSeat（毎回ランダム）。席順は変えない
    create: ({ players, firstSeat, settings, random }) => {
        const size = Number(settings?.size);
        const coop = settings?.team === 'coop';
        // 3人は、部屋のふたりと CPU（3つ目の席）。黒の席は3つから引く
        // 盤の形（重力・六角）では、3人・穴・配置・札・番号は使わない（設定の検証が断る）
        const shape = settings?.shape === 'gravity' || settings?.shape === 'hex' ? settings.shape : null;
        const three = !shape && !coop && settings?.count === '3';
        const blackSeat = (coop ? { team: 0, cpu: 1 }[settings.first] : three ? Math.floor((random ?? Math.random)() * 3) : undefined) ?? firstSeat ?? 0;
        const options = { blackSeat, ...(coop ? { coop } : {}), ...(three ? { three } : {}), ...(!shape && settings?.noCorners === 'on' ? { noCorners: true } : {}), ...(shape !== 'hex' && SIZES.includes(size) ? { size } : {}), ...(shape ? { [shape]: true } : {}), ...(settings?.rule === 'misere' ? { misere: true } : {}) };
        // 穴と最初の配置は、サーバーの乱数のシードから決める（記録に残り、同じ盤を再現できる）
        const holes = !shape && settings?.holes === 'on';
        const opening = !shape && settings?.opening === 'random' && !three ? 'random' : 'standard';
        // 札も同じシードから配る
        const cards = !shape && !three && settings?.cards === 'on' && !specialConflict({ coop, misere: settings?.rule === 'misere' });
        const numbers = !shape && !three && settings?.numbers === 'on' && settings?.rule !== 'misere';
        if (holes || opening === 'random' || cards || numbers) Object.assign(options, { holes, opening, cards, numbers, seed: Math.floor((random ?? Math.random)() * 2 ** 32) });
        const roster = coop || three ? [...players, { name: 'CPU', isCPU: true }] : players;
        return new Game(level.players(roster, settings), normalizeOptions(options));
    },

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

    actions: {
        command({ game, seat, message, reject }) {
            // 操作の中身の検証と、記録する項目の絞り込みは Game.applyCommand が行う（断るときは状態を変えない）
            const command = message?.command;
            if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) {
                return reject('今はその操作はできません');
            }
            if (!game.applyCommand(seat, command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),

    // 利用者ごとの記録に使う結果：勝った席か、引き分け（winner が席でなければ引き分け）。協力は、ふたりとも勝ちか、ふたりとも負け
    result: (game) => {
        if (!game.isOver()) return null;
        if (!Number.isInteger(game.winner)) return { draw: true };
        // 3人で CPU が勝ったときは、順位を付けられないので null（回数だけ数える）
        return game.coop ? { coop: true, won: game.winner === 0 } : { winners: [game.winner] };
    },

    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 対戦中に自分で部屋を出たら負け（部屋の側で終える）。協力と3人では、CPU が席を引き継ぐ
    leaveEffect: (settings) => (settings?.team === 'coop' || settings?.count === '3' ? 'cpu' : 'lose'),

    // 協力で部屋を出た人の席と、切断したまま替えられた席は、CPU（ロビーで選んだ強さ）が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: level.takeover()
};

// ロビーの設定に持ち時間を足し、サーバーの時計で判定する（clock-kit.js）
export default withClockDefinition(definition, FISCHER_PRESETS);
