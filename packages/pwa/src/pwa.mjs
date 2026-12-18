/**
 * ES モジュールから Pwa を使うための入口（中身は pwa.js）
 *   import { preventZoom, registerServiceWorker, openFeedback } from './pwa.mjs';
 */

import './pwa.js';

export const { preventZoom, registerServiceWorker, openFeedback } = globalThis.Pwa;
