// 抜けた面を、入口のページの「記録」に送る。id は面ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';

export function sendResult(game) {
    return recordResult({ game: 'block-roll', id: `block-roll-${game.level}-${game.stage}`, outcome: 'win' });
}
