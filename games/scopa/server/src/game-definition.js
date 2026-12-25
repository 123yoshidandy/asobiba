/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・設定・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る。ほかの人の手札と山札は送らない
 * 部屋の設定で、目標の点（7点か11点）と CPU の強さを選ぶ
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS, TARGET_CHOICES, DEFAULT_TARGET, SCOPONE_PLAYERS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

// rule：'scopa' か 'scopone'（4人の2人組）
const defaults = () => ({ target: String(DEFAULT_TARGET), level: 'normal', rule: 'scopa' });

// 設定を確かめて、決まった形に直す（知らない項目は捨てる）
function validate(patch, current) {
    const next = { ...defaults(), ...current, ...patch };
    if (!TARGET_CHOICES.map(String).includes(String(next.target))) throw new Error('目標の点が正しくありません');
    if (typeof next.level !== 'string') throw new Error('CPU の強さが正しくありません');
    const rule = next.rule === 'scopone' ? 'scopone' : 'scopa';
    return { target: String(next.target), level: normalizeLevel(next.level), rule }; // 古い名前（hard など）は読み替える
}

const profileOf = (game) => PROFILES[normalizeLevel(game.options.cpuLevel)];

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,

    settings: { defaults, validate },
    canStart: (lobby) => (lobby.settings?.rule === 'scopone' && lobby.players.filter(p => !p.left).length !== SCOPONE_PLAYERS
        ? 'スコポーネは4人です。4人そろえてください（CPU も足せます）' : null),

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, settings, random }) => {
        const s = validate({}, settings);
        return new Game(players, { seed: Math.floor(random() * 2 ** 32), target: Number(s.target), cpuLevel: s.level, ...(s.rule === 'scopone' && players.length === SCOPONE_PLAYERS ? { scopone: true } : {}) });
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
    result: (game) => ({ winners: [...game.winners] }),

    // 手番の人が CPU なら進める
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0], profileOf(game)),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
