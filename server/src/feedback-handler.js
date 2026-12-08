/**
 * 要望・不具合の受け付けの HTTP API（API Gateway の HTTP API から呼ばれる Lambda の入口。docs/feedback.md）
 * ビルド: npm run build:server（server/dist/feedback-handler.mjs。template.yaml の Handler: feedback-handler.handler）
 */

import { createFeedbackHandler } from './feedback.js';
import { DynamoFeedbackStore } from './feedback-store.js';

export const handler = createFeedbackHandler({ store: new DynamoFeedbackStore(process.env.FEEDBACK_TABLE_NAME) });
