/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・設定・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る。ほかの人の手札と交換の札は送らない
 * 部屋の設定で、対戦の形（個人戦・チーム戦。チーム戦は4人のときだけ）・ラウンドの数・ルールの組（入門・ふつう・全部入り）・ローカルルール（革命・8切り・都落ち・階段・縛り・スペ3返し・11バック・7渡し・10捨て・5飛び・9リバース・禁止上がり）・CPU の強さを選ぶ
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS, RULES, ROUND_CHOICES, DEFAULT_ROUNDS, PRESETS, presetOf } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

const RULE_KEYS = Object.keys(RULES);
const TEAMS = ['solo', 'team'];
const defaults = () => ({
    team: 'solo',
    rounds: String(DEFAULT_ROUNDS),
    preset: 'standard',
    ...Object.fromEntries(RULE_KEYS.map(key => [key, RULES[key].default ? 'on' : 'off'])),
    level: 'normal'
});

// 設定を確かめて、決まった形に直す（知らない項目は捨てる）
function validate(patch, current) {
    // 組を選んだら、そのルールに切り替える（あわせて届いた個々のルールが勝つ）。'custom' は組でない状態
    const picked = patch?.preset;
    if (picked !== undefined && picked !== 'custom' && !Object.hasOwn(PRESETS, picked)) throw new Error('ルールの組が正しくありません');
    const presetPatch = Object.hasOwn(PRESETS, picked ?? '')
        ? Object.fromEntries(RULE_KEYS.map(key => [key, PRESETS[picked].rules[key] ? 'on' : 'off']))
        : {};
    const next = { ...defaults(), ...current, ...presetPatch, ...patch };
    if (!ROUND_CHOICES.map(String).includes(String(next.rounds))) throw new Error('ラウンドの数が正しくありません');
    if (!TEAMS.includes(next.team)) throw new Error('対戦の形が正しくありません');
    const result = { team: next.team, rounds: String(next.rounds) };
    for (const key of RULE_KEYS) {
        if (next[key] !== 'on' && next[key] !== 'off') throw new Error(`${RULES[key].label}の設定が正しくありません`);
        result[key] = next[key];
    }
    result.preset = presetOf(Object.fromEntries(RULE_KEYS.map(key => [key, result[key] === 'on']))) ?? 'custom';
    if (typeof next.level !== 'string') throw new Error('CPU の強さが正しくありません');
    result.level = normalizeLevel(next.level); // 古い名前（hard など）は読み替える
    return result;
}

const profileOf = (game) => PROFILES[normalizeLevel(game.options.cpuLevel)];

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,

    settings: { defaults, validate },

    // シードは共通部品の乱数から作る（テストでは乱数を固定できる）
    create: ({ players, settings, random }) => {
        const s = validate({}, settings);
        return new Game(players, {
            seed: Math.floor(random() * 2 ** 32),
            rounds: Number(s.rounds),
            team: s.team === 'team',
            rules: Object.fromEntries(RULE_KEYS.map(key => [key, s[key] === 'on'])),
            cpuLevel: s.level
        });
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

    // 交換のときはまだ選んでいない人、出すときは手番の人のうち、CPU なら進める
    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game, cpuActors(game)[0], profileOf(game)),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: cpuTakesOver()
};
