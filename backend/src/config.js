import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// Nạp biến môi trường từ thư mục backend/. Thứ tự ưu tiên (cao → thấp):
//   1. biến môi trường thật của hệ điều hành / PM2 / systemd
//   2. backend/.env          — chọn môi trường (APP_ENV=dev | deploy) + ghi đè riêng của máy này
//   3. backend/.env.<APP_ENV> — cấu hình đầy đủ của môi trường đó (.env.dev hoặc .env.deploy)
// dotenv không ghi đè biến đã có, nên nạp theo đúng thứ tự trên.
const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const loadEnvFile = (name) => {
  const file = path.join(backendDir, name);
  if (fs.existsSync(file)) dotenv.config({ path: file });
  return fs.existsSync(file);
};
loadEnvFile('.env');
const appEnv = process.env.APP_ENV || 'dev';
if (!['dev', 'deploy'].includes(appEnv)) throw new Error(`APP_ENV không hợp lệ: "${appEnv}" (chỉ nhận dev | deploy)`);
const modeFileLoaded = loadEnvFile(`.env.${appEnv}`);
if (!modeFileLoaded && appEnv === 'deploy') throw new Error('Thiếu file backend/.env.deploy');

const env = process.env;

export const config = {
  appEnv,
  env: env.NODE_ENV || (appEnv === 'deploy' ? 'production' : 'development'),
  port: Number(env.PORT) || 4000,
  host: env.HOST || '0.0.0.0',
  appUrl: env.APP_URL || 'http://localhost:5173',
  get https() {
    return this.appUrl.startsWith('https://');
  },
  corsOrigin: (env.CORS_ORIGIN || 'http://localhost:5173').split(',').map((s) => s.trim()),
  autoMigrate: (env.AUTO_MIGRATE ?? (appEnv === 'dev' ? 'true' : 'false')) === 'true',
  databaseUrl: env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/teacher_workspace',
  jwtSecret: env.JWT_SECRET || 'dev-secret-change-me',
  jwtExpiresIn: env.JWT_EXPIRES_IN || '7d',
  otpSecret: env.OTP_SECRET || env.JWT_SECRET || 'dev-otp-secret-change-me',
  otpTtlSeconds: Number(env.OTP_TTL_SECONDS) || 300,
  otpMaxAttempts: Number(env.OTP_MAX_ATTEMPTS) || 5,
  requireAdminMfa: env.REQUIRE_ADMIN_MFA === 'true',
  // Đường dẫn tương đối tính từ thư mục backend/ (không phụ thuộc thư mục đang đứng khi chạy lệnh)
  uploadDir: path.resolve(backendDir, env.UPLOAD_DIR || './uploads'),
  privateUploadDir: path.resolve(backendDir, env.PRIVATE_UPLOAD_DIR || './private-uploads'),
  frontendDist: path.resolve(backendDir, env.FRONTEND_DIST || '../frontend/dist'),
  maxUploadBytes: (Number(env.MAX_UPLOAD_MB) || 10) * 1024 * 1024,
  requireEmailVerification: (env.REQUIRE_EMAIL_VERIFICATION ?? 'true') !== 'false',
  smsProviderReady: env.SMS_PROVIDER_READY === 'true' || env.SMS_ENABLED === 'true',
  smtp: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT) || 587,
    secure: env.SMTP_SECURE === 'true',
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.MAIL_FROM || 'Lớp Học Trực Tuyến <no-reply@lophoctructuyen.com.vn>',
    allowSelfSigned: env.SMTP_ALLOW_SELF_SIGNED === 'true',
  },
  mail: {
    // ses  = Amazon SES qua API (HTTPS); smtp = máy chủ SMTP; console = chỉ in ra log.
    // Để trống: dùng smtp nếu có SMTP_HOST, ngược lại console.
    provider: (env.MAIL_PROVIDER || (env.SMTP_HOST ? 'smtp' : 'console')).toLowerCase(),
    replyTo: env.SES_REPLY_TO_EMAIL || env.MAIL_REPLY_TO || '',
    from: env.SES_FROM_EMAIL
      ? `${env.SES_FROM_NAME || 'Lớp Học Trực Tuyến'} <${env.SES_FROM_EMAIL}>`
      : (env.MAIL_FROM || 'Lớp Học Trực Tuyến <no-reply@lophoctructuyen.com.vn>'),
    sesRegion: env.AWS_REGION || env.SES_REGION || '',
    sesConfigurationSet: env.SES_CONFIGURATION_SET || '',
    sesEnabled: env.SES_EMAIL_ENABLED === 'true',
    sesDryRun: (env.SES_DRY_RUN ?? 'true') !== 'false',
    sesDailySendLimit: Math.max(0, Number(env.SES_DAILY_SEND_LIMIT) || 0),
  },
  openai: {
    apiKey: env.OPENAI_API_KEY || '',
    model: env.OPENAI_MODEL || 'gpt-5.4',
    baseURL: env.OPENAI_BASE_URL || undefined,
    // Proxy ra Internet (mạng công ty). Ưu tiên OPENAI_PROXY, sau đó HTTPS_PROXY chuẩn.
    proxy: env.OPENAI_PROXY || env.HTTPS_PROXY || env.https_proxy || '',
    dailyRequestLimit: Math.max(0, Number(env.OPENAI_DAILY_REQUEST_LIMIT) || 0),
  },
  sms: {
    provider: (env.SMS_PROVIDER || 'console').toLowerCase(),
    enabled: env.SMS_ENABLED === 'true',
    dryRun: (env.SMS_DRY_RUN ?? 'true') !== 'false',
    apiUrl: env.SMS_API_URL || '',
    apiToken: env.SMS_API_TOKEN || '',
    sender: env.SMS_SENDER || 'LHTT',
    dailySendLimit: Math.max(0, Number(env.SMS_DAILY_SEND_LIMIT) || 0),
  },
  localAi: {
    enabled: env.LOCAL_AI_ENABLED === 'true',
    baseURL: env.LOCAL_AI_BASE_URL || '',
    token: env.LOCAL_AI_API_TOKEN || '',
    model: env.LOCAL_AI_MODEL || 'local-default',
  },
  webPush: {
    publicKey: env.VAPID_PUBLIC_KEY || '',
    privateKey: env.VAPID_PRIVATE_KEY || '',
    subject: env.VAPID_SUBJECT || 'mailto:admin@lophoctructuyen.com.vn',
  },
  assistantRetentionDays: Math.max(1, Number(env.ASSISTANT_RETENTION_DAYS) || 365),
  // Chính sách lưu ảnh upload theo gói (worker dọn định kỳ, xem src/lib/uploadRetention.js):
  //   FREE/không subscription: freeDays ngày; VIP: vipDays ngày; SUPER_VIP: không xóa.
  uploadRetention: {
    freeDays: Math.max(1, Number(env.UPLOAD_RETENTION_FREE_DAYS) || 30),
    vipDays: Math.max(1, Number(env.UPLOAD_RETENTION_VIP_DAYS) || 365),
    batchLimit: Math.max(1, Number(env.UPLOAD_RETENTION_BATCH) || 500),
    intervalMs: Math.max(60000, Number(env.UPLOAD_RETENTION_INTERVAL_MS) || 86400000),
  },
  notificationWebhookSecret: env.NOTIFICATION_WEBHOOK_SECRET || '',
  webAssistant: {
    enabled: env.FEATURE_F09 === 'true',
    retentionDays: Math.max(1, Number(env.WA_RETENTION_DAYS) || 90),
    maxQuestionLen: Math.max(100, Number(env.WA_MAX_QUESTION_LEN) || 2000),
    rateLimitPerMinute: Math.max(1, Number(env.WA_RATE_PER_MINUTE) || 10),
  },
  chat: {
    enabled: env.FEATURE_F10 === 'true',
    maxMessageLen: Math.max(100, Number(env.CHAT_MAX_MSG_LEN) || 2000),
    rateLimitPerMinute: Math.max(1, Number(env.CHAT_RATE_PER_MINUTE) || 30),
    wsTokenTtlMs: Math.max(10000, Number(env.CHAT_WS_TOKEN_TTL_MS) || 60000),
  },
};

if (!['ses', 'smtp', 'console'].includes(config.mail.provider)) {
  throw new Error(`MAIL_PROVIDER không hợp lệ: "${config.mail.provider}" (chỉ nhận ses | smtp | console)`);
}
if (config.mail.provider === 'ses' && config.mail.sesEnabled && !config.mail.sesDryRun && !config.mail.sesRegion) {
  throw new Error('MAIL_PROVIDER=ses cần AWS_REGION (vd. ap-southeast-1)');
}
if (config.mail.provider === 'smtp' && !config.smtp.host) {
  throw new Error('MAIL_PROVIDER=smtp cần SMTP_HOST');
}

if (config.env === 'production' && (config.jwtSecret === 'dev-secret-change-me' || config.jwtSecret.length < 32)) {
  throw new Error('JWT_SECRET phải được đặt (>= 32 ký tự) khi chạy production');
}
