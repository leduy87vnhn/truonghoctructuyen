import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { tx } from '../db/pool.js';
import { forbidden, validate } from '../lib/http.js';

const r=Router();
const schema=z.object({provider:z.string().trim().min(2).max(50),eventId:z.string().trim().min(2).max(300),messageId:z.string().trim().min(1).max(500),type:z.enum(['DELIVERED','BOUNCE','COMPLAINT','UNKNOWN']),recipient:z.string().email().nullish()});
r.post('/email',async(req,res)=>{const expected=config.notificationWebhookSecret,received=String(req.headers['x-webhook-secret']||'');if(!expected||received.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(received),Buffer.from(expected)))throw forbidden('WEBHOOK_SIGNATURE_INVALID');const d=validate(schema,req.body);const out=await tx(async c=>{const delivery=(await c.query(`SELECT * FROM notification_deliveries WHERE provider_message_id=$1 FOR UPDATE`,[d.messageId])).rows[0];const inserted=(await c.query(`INSERT INTO notification_provider_events(provider,external_event_id,delivery_id,event_type) VALUES($1,$2,$3,$4) ON CONFLICT(provider,external_event_id) DO NOTHING RETURNING id`,[d.provider,d.eventId,delivery?.id||null,d.type])).rows[0];if(!inserted)return{deduplicated:true};if(delivery){const status=d.type==='DELIVERED'?'DELIVERED':d.type==='UNKNOWN'?'UNKNOWN':'FAILED_PERMANENT';await c.query(`UPDATE notification_deliveries SET status=$2,updated_at=now() WHERE id=$1`,[delivery.id,status]);}if(d.recipient&&['BOUNCE','COMPLAINT'].includes(d.type)){const hash=crypto.createHash('sha256').update(d.recipient.toLowerCase()).digest('hex');await c.query(`INSERT INTO notification_suppressions(channel,destination_hash,reason) VALUES('EMAIL',$1,$2) ON CONFLICT(channel,destination_hash) DO UPDATE SET reason=excluded.reason,active=true`,[hash,d.type]);}return{accepted:true};});res.json(out);});
export default r;
