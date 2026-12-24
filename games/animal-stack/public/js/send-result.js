// 終わった1局を、入口のページの「記録」に送る（勝ち負けのない遊びは null で、回数だけ）。id は局ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';

export function sendResult(state) {
    if (state.mode === 'two') return false; // 1台を2人で遊ぶ対戦は、誰の記録か分からないので送らない
    const outcome = state.mode === 'cpu' ? (state.over.loser === 1 ? 'win' : 'loss') : null;
    return recordResult({ game: 'animal-stack', id: `animal-stack-${state.seed}`, outcome });
}
