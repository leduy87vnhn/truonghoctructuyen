# Trạng thái triển khai theo design

Cập nhật: 2026-12-06. Đây là checklist kỹ thuật; không đồng nghĩa đã deploy hoặc chạy migration production.

## Nguyên tắc greenfield đã chốt

- Chưa có production data hoặc user thật: không duy trì tương thích ngược, không backfill và không dual-write.
- Mỗi khái niệm chỉ có một mô hình chuẩn theo design; xóa cột, endpoint và nhánh code MVP cũ sau khi consumer đã chuyển sang mô hình chuẩn.
- Trước lần chạy đầu tiên, các migration đang phát triển sẽ được gộp thành baseline khởi tạo sạch. Migration seed tài khoản Dev Admin được tách riêng nếu vẫn cần.
- Không dùng `ALTER`/`UPDATE` chỉ để nâng schema chưa từng triển khai. Không giữ alias API cũ.
- Vẫn không chạy migration production cho đến khi chủ dự án yêu cầu.

## Đã triển khai

- P1 / CORE-01 foundation: `Person` tách `User`, contact, session/challenge, scoped role assignment, auth version và audit foundation.
- CORE-03 foundation: cấu hình xác thực có phiên bản; quản trị tài khoản và audit hiện hữu.
- CORE-02 foundation: danh mục trường, cấp học, chống trùng theo khóa nghiệp vụ, yêu cầu xác thực, Dev Admin duyệt, grant quản trị trường, năm học/học kỳ.
- F01 foundation: lớp có ba trạng thái liên kết trường, năm học có cấu trúc, lớp bộ môn dùng roster lớp chính, lifecycle enrollment và `Student → Person`.
- CORE-01 relationship foundation: profile giáo viên/phụ huynh, guardian permissions, invitation/link request và merge request.
- F01 transactions: import preview/commit, join request, subject teacher assignment, transfer và rollover/clone idempotent.
- F02 foundation: policy/version, loại đánh giá, assessment, optimistic grade revisions và publication snapshot.
- F03 foundation: structured assignment versions, stable question IDs, recipient snapshot, per-student extension, immutable submission revisions và OCR job.
- F04 foundation: transactional outbox, campaign audience snapshot, multi-channel delivery, preferences, quiet hours, retry state và cancellation.
- F05 foundation: provider/model job snapshot, rubric version, OCR result, per-question proposal, teacher review, quota ledger và reviewed-grade link sang F02.
- F06 foundation: calendar event/revision, recurrence/exception, conflict warning, teaching plan, assignment deadline projection và private ICS export.
- F07 foundation: analytics lớp/bài giao/học sinh chỉ đọc snapshot điểm đã công bố; có mẫu số, nguồn dữ liệu, report job và support alert cần xác nhận.
- F08 foundation: hội thoại/message/task riêng theo giáo viên, task allowlist, worker lease/retry, artifact preview hash và write action bắt buộc xác nhận.
- CORE-04 foundation: danh mục/version Free-VIP-Super VIP, giá snapshot, yêu cầu nâng cấp, chứng từ trong private storage, Dev Admin đối soát và cấp subscription một năm; chưa chốt giá trả phí trong code.
- Web: tra cứu/tạo trường, gửi yêu cầu xác thực, hàng đợi Dev Admin; domain/deployment production đã cấu hình.
- Web canonical mới: F02 gradebook theo policy/version/publication, F03 assignment revision/publish, F06 calendar/ICS, F07 published-snapshot analytics và F08 assistant conversation/queue đã có màn hình sử dụng `/api/v1`.

## Còn phải triển khai để đạt đầy đủ acceptance criteria

- CORE-01: đã có transaction merge Person, conflict guard/history, email contact-change challenge UI, Person/account-link/guardian management UI và merge decision UI; còn kiểm thử FK merge trên PostgreSQL và SMS contact adapter.
- CORE-02: upload/download chứng cứ riêng tư, profile change request, member invitation, class link request, merge preview/execute và UI chi tiết/lịch sử.
- F01: UI transfer/rollover/join request, guardian participation và merge sau khi F02/F03 ổn định.
- F02: đã có UI policy mặc định/assessment/grade grid/publication và portal snapshot học sinh/phụ huynh; còn paste atomic, policy preview/activate nâng cao và export.
- F03: đã có UI editor revision, publish recipient snapshot, portal nộp revision cho học sinh/phụ huynh và DOCX export; còn OCR review và private upload finalize.
- F04: đã có campaign UI, audience preview/confirm, email delivery worker/retry/attempt log, Web Push subscription/sender/service worker và hộp thư portal phụ huynh; còn provider webhook.
- F05: đã có provider-neutral worker, fake-provider contract test, queue monitor và review UI; còn OCR/vision adapter hoàn chỉnh, apply-grade UI và provider integration test.
- F06: đã có calendar UI cho draft/publish, conflict warning, ICS, recurrence expansion/exception engine có unit test, teaching-plan UI và reminder outbox; còn hoàn thiện reminder UI và kiểm thử timezone/DST.
- F07: đã có published-snapshot dashboard, denominator/source metadata và export job; còn term comparison, parent report worker và quy tắc sinh teacher-confirmed support alert.
- F08: đã có conversation/message/task UI, worker, allowlist và write confirmation API; còn artifact confirmation UI, quota limit và retention cleanup.
- CORE-04: còn UI cấu hình/activate version gói và routing, enforcement entitlement/quota atomic trên F05/F08, job hết hạn subscription, usage dashboard, concurrency/integration/E2E tests và hardening tải chứng từ có xác thực.
- INFRA-01: theo design phải triển khai ở repository `truonghoctructuyen-local-ai` riêng sau lệnh riêng; web repo chỉ giữ client/adapter/mock và tuyệt đối không chứa inference/CUDA/PyTorch.
- Kiểm thử: cần PostgreSQL test cô lập, API/integration/concurrency/E2E và acceptance tests theo từng tài liệu. Unit hiện tại chưa thay thế các gate này.

## Migration

- `003` đến `013` đang là migration làm việc tạm thời; sẽ được gộp vào baseline sạch trước lần chạy đầu tiên.
- Production giữ `AUTO_MIGRATE=false`; chỉ chạy migration khi chủ dự án yêu cầu.
