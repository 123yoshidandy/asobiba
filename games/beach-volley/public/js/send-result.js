// 終わった CPU 戦を、入口のページの「記録」に送る。id は試合ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';

export function sendResult(state) {
    if (state.two) return null;     // 2人で遊んだ試合は送らない
    const outcome = state.points[0] > state.points[1] ? 'win' : 'loss';
    return recordResult({ game: 'beach-volley', id: `beach-volley-${state.seed}`, outcome });
}
