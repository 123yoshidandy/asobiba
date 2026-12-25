// 時間ありの1回を、入口のページの「記録」に送る（勝ち負けのない遊びなので、回数だけ）。id は回ごとに決まるので、二重には数えない
import { recordResult } from './netplay/user-stats.js';

export function sendResult(session) {
    return recordResult({ game: 'word-trail', id: `word-trail-${session.startedAt}`, outcome: null });
}
