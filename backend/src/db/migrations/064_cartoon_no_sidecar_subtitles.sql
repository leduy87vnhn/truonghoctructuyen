-- 064: Phim hoạt hình đã in sẵn phụ đề trong hình, không gắn thêm phụ đề rời (bị trùng, đè lên nhau).
-- Chỉ dùng subtitle_file cho video KHÔNG có phụ đề in sẵn (admin tự tải lên).
UPDATE cartoon_episodes SET subtitle_file = NULL, updated_at = now()
 WHERE subtitle_file = 'cartoons/lop-1/tu-nhien-va-xa-hoi/tap-01.vtt';
