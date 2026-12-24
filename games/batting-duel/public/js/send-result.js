// 終わった1局を、入口のページの「記録」に送る。id は局ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';

export function sendResult(state) {
    const [you, cpu] = state.score;
    const outcome = you > cpu ? 'win' : you < cpu ? 'loss' : 'draw';
    return recordResult({ game: 'batting-duel', id: `batting-duel-${state.seed}`, outcome });
}
