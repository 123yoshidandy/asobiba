// 1人で遊んだ1局を、入口のページの「記録」に送る（オンラインはサーバーが記録する）。id は局ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';
import { judge } from './game.js';

export function sendResult(state) {
    const winner = judge(state);
    const outcome = winner === 'you' ? 'win' : winner === 'cpu' ? 'loss' : 'draw';
    return recordResult({ game: 'archery', id: `archery-${state.seed}`, outcome });
}
