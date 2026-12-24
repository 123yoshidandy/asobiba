// 1人で遊んだ PK戦を、入口のページの「記録」に送る。id は局ごとに決まるので、二重には数えない
import { judge } from './game.js';
import { recordResult } from './netplay/user-stats.js';

export function sendResult(state) {
    const winner = judge(state);
    const outcome = winner === 'you' ? 'win' : winner === 'cpu' ? 'loss' : 'draw';
    return recordResult({ game: 'penalty-kick', id: `penalty-kick-${state.seed}`, outcome });
}
