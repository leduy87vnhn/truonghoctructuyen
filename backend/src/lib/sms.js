import crypto from 'node:crypto';
import { config } from '../config.js';
import { reserveDailyUsage } from './dailyLimits.js';
import { query } from '../db/pool.js';

export async function smsRuntimeState() {
  const row=(await query(`SELECT enabled,dry_run FROM system_channel_settings WHERE channel='SMS'`)).rows[0]||{enabled:false,dry_run:true};
  if (!config.sms.enabled) return { sends:false,status:'disabled',adminEnabled:Boolean(row.enabled),environmentEnabled:false,dryRun:true };
  if (!row.enabled) return { sends:false,status:'disabled',adminEnabled:false,environmentEnabled:true,dryRun:Boolean(row.dry_run) };
  if (config.sms.dryRun || row.dry_run) return { sends:false,status:'dry_run',adminEnabled:true,environmentEnabled:true,dryRun:true };
  return { sends:true,status:'sent',adminEnabled:true,environmentEnabled:true,dryRun:false };
}

export async function sendSms({ to, body, category = 'GENERAL' }) {
  const state = await smsRuntimeState();
  if (!state.sends) return { status: state.status, messageId: null };
  await reserveDailyUsage({ channel: 'SMS', category, environmentMaximum: config.sms.dailySendLimit });
  if (config.sms.provider !== 'http' || !config.sms.apiUrl || !config.sms.apiToken) throw Object.assign(new Error('SMS HTTP provider is not configured'), { code: 'SMS_PROVIDER_NOT_CONFIGURED' });
  const response = await fetch(config.sms.apiUrl, { method: 'POST', headers: { authorization: `Bearer ${config.sms.apiToken}`, 'content-type': 'application/json' }, body: JSON.stringify({ to, message: body, sender: config.sms.sender }) });
  if (!response.ok) throw Object.assign(new Error(`SMS provider returned ${response.status}`), { code: response.status === 429 ? 'SMS_THROTTLED' : 'SMS_PROVIDER_FAILED' });
  const data = await response.json().catch(() => ({}));
  return { status: 'sent', messageId: String(data.messageId || data.id || crypto.randomUUID()) };
}
