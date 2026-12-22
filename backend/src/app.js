import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { config } from './config.js';
import { authRequired, optionalAuth, requireSystemAdmin, workspaceContext } from './middleware/auth.js';
import adminRoutes from './modules/admin.js';
import { errorHandler, notFound } from './lib/http.js';
import { listSubjects } from './lib/subjects.js';
import { query as dbQuery } from './db/pool.js';
import authRoutes from './modules/auth.js';
import workspaceRoutes from './modules/workspaces.js';
import classRoutes from './modules/classes.js';
import questionRoutes from './modules/questions.js';
import examRoutes from './modules/exams.js';
import assignmentRoutes from './modules/assignments.js';
import gradingRoutes from './modules/grading.js';
import studentPortalRoutes from './modules/student.js';
import aiRoutes from './modules/ai.js';
import { dashboardRouter, reportsRouter } from './modules/dashboard.js';
import { materialsRouter, notificationsRouter, studentsRouter } from './modules/misc.js';
import schoolRoutes from './modules/schools.js';
import identityRoutes from './modules/identity.js';
import gradebookRoutes from './modules/gradebook.js';
import assignmentVersionRoutes from './modules/assignmentVersions.js';
import submissionsV2Routes from './modules/submissionsV2.js';
import notificationCampaignRoutes from './modules/notificationCampaigns.js';
import subscriptionRoutes from './modules/subscriptions.js';
import notificationWebhookRoutes from './modules/notificationWebhooks.js';
import aiGradingRoutes from './modules/aiGrading.js';
import calendarRoutes from './modules/calendar.js';
import analyticsRoutes from './modules/analytics.js';
import assistantV2Routes from './modules/assistantV2.js';
import knowledgeRoutes, { knowledgeAdminRouter } from './modules/knowledge.js';
import parentPortalRoutes from './modules/parentPortal.js';
import studentPortalV2Routes from './modules/studentPortalV2.js';
import webAssistantRoutes, { waAdminRouter } from './modules/webAssistant.js';
import chatRoutes, { chatAdminRouter } from './modules/chat.js';
import selfGradeRoutes from './modules/selfGrade.js';
import classJoinRoutes from './modules/classJoin.js';
import selfStudyRoutes from './modules/selfStudy.js';
import publicAssignmentRoutes from './modules/publicAssignments.js';
import knowledgeSummaryRoutes from './modules/knowledgeSummaries.js';
import { introVideoAdminRouter, mediaStatic, siteRouter } from './modules/siteMedia.js';
import cartoonRoutes, { cartoonsAdminRouter, cartoonStreamRouter } from './modules/cartoons.js';
import { examErrorsAdminRouter } from './modules/examGenErrors.js';
import { visitStatsRouter, visitsRouter } from './modules/siteVisits.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      // Site có thể chạy qua HTTP bằng IP (chưa có tên miền/HTTPS) => không ép nâng cấp https, không gửi HSTS
      strictTransportSecurity: config.https,
      crossOriginOpenerPolicy: config.https,
      originAgentCluster: config.https,
      contentSecurityPolicy: {
        directives: {
          'upgrade-insecure-requests': config.https ? [] : null,
          'img-src': ["'self'", 'data:', 'blob:', 'https://i.ytimg.com'],
          // Nhúng video YouTube (phim hoạt hình, video giới thiệu dạng link), Google Drive, Vimeo
          'frame-src': ["'self'", 'https://www.youtube-nocookie.com', 'https://www.youtube.com', 'https://drive.google.com', 'https://player.vimeo.com'],
          'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'],
        },
      },
    }),
  );
  app.use(cors({ origin: config.corsOrigin, credentials: true }));
  app.use(express.json({ limit: '2mb' }));
  if (config.env !== 'test') app.use(morgan('dev'));

  // File upload (ảnh bài làm, học liệu). Tên file ngẫu nhiên, không liệt kê được.
  app.use('/uploads', express.static(config.uploadDir, { maxAge: '7d', index: false }));

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/webhooks/notifications', notificationWebhookRoutes);

  // Không cần workspace
  // Video giới thiệu: file trong MEDIA_DIR (ngoài repo) + cấu hình công khai cho trang chủ/đăng nhập
  app.use('/api/media', mediaStatic);
  app.use('/api/site', siteRouter);
  app.use('/api/cartoon-stream', cartoonStreamRouter);
  // Đếm lượt truy cập trang chủ (công khai, không cần đăng nhập)
  app.use('/api/site', visitsRouter);
  app.use('/api/auth', authRoutes);
  app.use('/api/class-join', classJoinRoutes);
  app.use('/api/public-assignments', optionalAuth, publicAssignmentRoutes);
  // Danh mục môn học chuẩn (GDPT 2018) cho các ô chọn môn
  app.get('/api/subjects', authRequired, async (_req, res) => res.json(await listSubjects({ query: dbQuery })));
  app.use('/api/workspaces', authRequired, workspaceRoutes);
  app.use('/api/notifications', authRequired, notificationsRouter);
  app.use('/api/student', authRequired, studentPortalRoutes);
  app.use('/api/parent', authRequired, parentPortalRoutes);
  app.use('/api/v1', authRequired, subscriptionRoutes);
  app.use('/api/v1', authRequired, studentPortalV2Routes);
  app.use('/api/admin/intro-video', authRequired, requireSystemAdmin, introVideoAdminRouter);
  app.use('/api/admin/exam-errors', authRequired, requireSystemAdmin, examErrorsAdminRouter);
  app.use('/api/admin/cartoons', authRequired, requireSystemAdmin, cartoonsAdminRouter);
  // Thống kê lượt truy cập — đặt trước '/api/admin' bắt chung
  app.use('/api/admin', authRequired, requireSystemAdmin, visitStatsRouter);
  app.use('/api/admin', authRequired, requireSystemAdmin, adminRoutes);
  app.use('/api/admin/web-assistant', authRequired, waAdminRouter);
  app.use('/api/admin/knowledge', authRequired, knowledgeAdminRouter);
  app.use('/api/admin/chat', authRequired, requireSystemAdmin, chatAdminRouter);
  app.use('/api/schools', authRequired, schoolRoutes);

  // Nghiệp vụ theo workspace (header X-Workspace-Id bắt buộc)
  const ws = [authRequired, workspaceContext];
  app.use('/api/identity', ws, identityRoutes);
  app.use('/api/v1', ws, gradebookRoutes);
  app.use('/api/v1', ws, assignmentVersionRoutes);
  app.use('/api/v1', ws, submissionsV2Routes);
  app.use('/api/v1', ws, notificationCampaignRoutes);
  app.use('/api/v1', ws, aiGradingRoutes);
  app.use('/api/v1', ws, calendarRoutes);
  app.use('/api/v1', ws, analyticsRoutes);
  app.use('/api/v1', ws, assistantV2Routes);
  app.use('/api/web-assistant', authRequired, webAssistantRoutes);
  app.use('/api/self-grade', authRequired, selfGradeRoutes);
  app.use('/api/self-study', authRequired, selfStudyRoutes);
  app.use('/api/knowledge-summaries', authRequired, knowledgeSummaryRoutes);
  app.use('/api/cartoons', authRequired, cartoonRoutes);
  app.use('/api/knowledge', authRequired, knowledgeRoutes);
  app.use('/api/chat', authRequired, chatRoutes);
  app.use('/api/dashboard', ws, dashboardRouter);
  app.use('/api/classes', ws, classRoutes);
  app.use('/api/students', ws, studentsRouter);
  app.use('/api/materials', ws, materialsRouter);
  app.use('/api/questions', ws, questionRoutes);
  app.use('/api/exams', ws, examRoutes);
  app.use('/api/assignments', ws, assignmentRoutes);
  app.use('/api/grading', ws, gradingRoutes);
  app.use('/api/reports', ws, reportsRouter);
  app.use('/api/ai', ws, aiRoutes);

  app.use('/api', () => {
    throw notFound('ROUTE_NOT_FOUND');
  });

  // Production: phục vụ luôn bản build của frontend (frontend/dist) => chỉ cần 1 server
  if (fs.existsSync(path.join(config.frontendDist, 'index.html'))) {
    app.use(express.static(config.frontendDist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/|uploads\/).*/, (_req, res) => res.sendFile(path.join(config.frontendDist, 'index.html')));
  }
  app.use(errorHandler);
  return app;
}
