import * as webpush from 'web-push';
import { config } from '../config.js';

let configured = false;
function ensureConfigured() {
  if (configured) return;
  if (!config.webPush.publicKey || !config.webPush.privateKey) throw Object.assign(new Error('Web Push chưa được cấu hình'), { code: 'WEB_PUSH_NOT_CONFIGURED' });
  webpush.setVapidDetails(config.webPush.subject, config.webPush.publicKey, config.webPush.privateKey);
  configured = true;
}

export async function sendWebPush(subscription, payload) {
  ensureConfigured();
  return webpush.sendNotification({ endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } }, JSON.stringify(payload), { TTL: 3600, urgency: 'normal' });
}
