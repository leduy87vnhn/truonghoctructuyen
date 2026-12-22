-- 066: Thêm tập 2 và tập 3 Tự nhiên và Xã hội lớp 1 (file đặt trong MEDIA_DIR/cartoons/lop-1/tu-nhien-va-xa-hoi/).
-- Phim đã in sẵn phụ đề nên không gắn phụ đề rời. Sau khi chép video, chạy src/scripts/cartoonsHls.js để đóng gói HLS.
INSERT INTO cartoon_episodes (grade_level, subject_id, episode_no, title, summary, series_title, duration_sec,
                              video_source, video_file, thumbnail_file, status)
SELECT 1, s.id, v.no, v.title, v.summary, 'Thế giới quanh em', v.dur, 'server',
       'cartoons/lop-1/tu-nhien-va-xa-hoi/tap-0' || v.no || '.mp4',
       'cartoons/lop-1/tu-nhien-va-xa-hoi/tap-0' || v.no || '.jpg', 'PUBLISHED'
  FROM subjects s,
       (VALUES
         (2, 'Một buổi sáng cùng nhau',
          'Cả nhà Nam chia nhau việc nhà buổi sáng: bố nấu ăn, mẹ gấp quần áo, Nam đặt khăn, lau bàn, cất đồ chơi; biết hỏi trước khi giúp, việc nguy hiểm để người lớn làm; rồi cả nhà cùng ăn sáng, chơi xếp hình và đi dạo.', 137),
         (3, 'Chuyến tham quan ngôi nhà',
          'Mai mời Nam và Bíp tham quan căn hộ: phòng khách, bếp, chỗ ngủ, nhà vệ sinh và cảnh vật quanh nhà; có nhiều kiểu nhà khác nhau; nhớ địa chỉ nhà nhưng chỉ nói với người đáng tin cậy, không đăng lên mạng.', 132)
       ) AS v(no, title, summary, dur)
 WHERE s.code = 'NATURE_SOCIETY'
ON CONFLICT (grade_level, subject_id, episode_no) DO NOTHING;
-- Cập nhật thời lượng tập 1 sau khi làm lại (thêm ông, cảnh đi học, đá bóng, học bài)
UPDATE cartoon_episodes e SET duration_sec = 206
  FROM subjects s WHERE s.id = e.subject_id AND s.code = 'NATURE_SOCIETY' AND e.grade_level = 1 AND e.episode_no = 1;
