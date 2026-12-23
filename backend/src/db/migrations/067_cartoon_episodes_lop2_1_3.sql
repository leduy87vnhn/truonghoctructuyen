-- 067: Thêm tập 1–3 Tự nhiên và Xã hội lớp 2 (file đặt trong MEDIA_DIR/cartoons/lop-2/tu-nhien-va-xa-hoi/).
-- Phim đã in sẵn phụ đề nên không gắn phụ đề rời. Sau khi chép video, chạy src/scripts/cartoonsHls.js để đóng gói HLS.
INSERT INTO cartoon_episodes (grade_level, subject_id, episode_no, title, summary, series_title, duration_sec,
                              video_source, video_file, thumbnail_file, status)
SELECT 2, s.id, v.no, v.title, v.summary, 'Thế giới quanh em', v.dur, 'server',
       'cartoons/lop-2/tu-nhien-va-xa-hoi/tap-0' || v.no || '.mp4',
       'cartoons/lop-2/tu-nhien-va-xa-hoi/tap-0' || v.no || '.jpg', 'PUBLISHED'
  FROM subjects s,
       (VALUES
         (1, 'Cây ảnh ba thế hệ',
          'Xem album cùng bà, Nam và Mai xếp ảnh người thân thành từng hàng để nhận biết gia đình hai, ba, bốn thế hệ; mỗi gia đình một khác và ai cũng đáng được yêu thương; vẽ sơ đồ gia đình bằng tranh, không đăng ảnh riêng lên mạng.', 126),
         (2, 'Chiếc ghế dành cho bà',
          'Bà mỏi chân, Nam hỏi bà cần gì rồi mang ghế nhẹ cho bà, bố pha nước; cả nhà chơi ghép hình, nghe bà kể chuyện, gọi điện hỏi thăm ông bà ở xa; biết hỏi ý kiến, chờ đợi, nhường nhịn để quan tâm người thân.', 128),
         (3, 'Phóng viên nhí đi tìm nghề',
          'Nam làm phóng viên nhí phỏng vấn bố về nghề sửa xe với ba câu hỏi: tên nghề, việc làm, ích lợi; tìm hiểu thêm nghề giáo viên, người trồng rau, điều dưỡng; ghi sổ nghề và tôn trọng thông tin riêng của người thân.', 123)
       ) AS v(no, title, summary, dur)
 WHERE s.code = 'NATURE_SOCIETY'
ON CONFLICT (grade_level, subject_id, episode_no) DO NOTHING;
