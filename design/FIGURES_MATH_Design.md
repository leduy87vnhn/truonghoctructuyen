# Công thức toán và hình vẽ trong đề thi

## Mục tiêu
- Hiển thị công thức toán đúng chuẩn trên web, PDF và Word. Trong Word, công thức là phương trình gốc, sửa được.
- Vẽ hình chính xác cho đề do AI tạo hoặc giáo viên soạn: hình phẳng, hình không gian, đồ thị hàm số, bảng biến thiên.
- Nhập đề có sẵn (ảnh chụp/scan, DOCX) mà vẫn giữ được hình vẽ của đề gốc, không cần GPU.

## 1. Công thức: LaTeX trong `$…$`
| Nơi | Cách dựng | File |
|---|---|---|
| Web | KaTeX (`MathText`) | `frontend/src/components/MathText.jsx` |
| PDF | MathJax → SVG → `svg-to-pdfkit`; dàn dòng chữ + công thức tự viết | `backend/src/lib/examPaperPdf.js` |
| Word (đề + đáp án) | MathJax → MathML → OMML (bộ chuyển tự viết, không dùng thư viện LGPL) | `backend/src/lib/mathtex.js`, `examPaperDocx.js` |
| Word bài tập, văn bản thường | LaTeX → chữ Unicode (x², √2, 3/4) | `latexToPlain` |

- Prompt AI dùng chung `MATH_GUIDE` (`lib/ai.js`).
- `parseAiJson` sửa lỗi AI quên nhân đôi dấu `\` (ví dụ `\frac` bị JSON hiểu thành `\f`).

## 2. Hình vẽ: mô tả dựng hình, server tự tính tọa độ
AI và giáo viên **không bao giờ** cho tọa độ pixel. Họ chỉ viết lệnh dựng hình, máy tính ra tọa độ chính xác: vuông là vuông, trung điểm nằm đúng giữa. Cạnh khuất của hình không gian tự vẽ nét đứt.

```
geometry                                space
triangle ABC right=A AB=3 AC=4          pyramid S.ABCD base=square side=4 h=5 apex=A
foot H A BC                             midpoint M SC
segment AH dashed                       segment AM
rightangle AHB                          section MNPQ

plot                                    vartable
graph y=x^3-3x+1 label="(C)"            x: -inf, -1, 1, +inf
asymptote x=1                           y': +, 0, -, 0, +
                                        y: -inf, 3, -1, +inf
```

Danh sách lệnh đầy đủ:
- `FIGURE_GUIDE` trong `backend/src/lib/ai.js`, cũng là phần gửi cho AI
- `HELP` trong `frontend/src/components/FigureEditor.jsx`

Bộ dựng nằm ở `backend/src/lib/figures/`:
- `geometry.js`: hình phẳng, hệ trục Oxy
- `solid.js`: chóp, lăng trụ, hộp, nón, trụ, cầu; phép chiếu song song; cạnh khuất xác định theo pháp tuyến mặt
- `plot.js`: đồ thị; tự chọn khung nhìn quanh nghiệm, cực trị và các điểm đã cho
- `expr.js`: bộ phân tích biểu thức, không dùng `eval`
- `vartable.js`: bảng biến thiên, bảng xét dấu

**Dữ liệu** `question_versions.illustration` (jsonb, không cần migration) có 3 dạng:
- `{type:'figure', kind, spec, svg, width, height}`: server **luôn dựng lại** `svg` từ `spec` khi lưu, và bỏ qua SVG do client gửi lên.
- `{type:'image', url:'/uploads/…png', width, height}`: chỉ nhận ảnh đã tải lên hệ thống.
- Dạng tọa độ cũ `{lines, circles, labels}`: vẫn hiển thị như trước.

Web hiển thị SVG bằng `<img src="data:…">`, nên mã trong SVG không chạy được.

**API**
- `POST /questions/figure-preview {spec}`: xem trước hình khi soạn.
- `POST /questions/illustration-image`: giáo viên tải ảnh lên. Ảnh được chuẩn hóa về PNG, bỏ metadata.
- Lưu câu hỏi có mô tả hình sai: trả lỗi `400 FIGURE_INVALID`, kèm số dòng lỗi.

## 3. Nhập đề có hình (chạy trên CPU)
1. Ảnh trang đề đi qua **PP-DocLayoutV3** (PaddlePaddle, Apache-2.0, ONNX khoảng 130 MB) chạy bằng `onnxruntime-node` trên CPU (`lib/layout.js`). Model tìm vùng `image`/`chart`, rồi cắt từng hình ra PNG.
2. Ảnh gửi cho AI có khung đỏ và nhãn H1, H2… quanh mỗi hình. Với DOCX, ảnh nhúng được thay bằng mốc `[[H1]]` trong văn bản.
3. AI (Qwen4 trên basalt hoặc OpenAI) đọc đề, viết công thức bằng LaTeX, và trả `figure_ids` cho câu nào dùng hình nào. Ô li hay khung trống để học sinh làm bài thì bỏ qua.
4. `attachFigures` gắn ảnh gốc vào câu hỏi. Câu dùng nhiều hình thì các hình được ghép thành một ảnh. Ảnh cắt không dùng đến bị xóa.

Đo thử:
- Nhận diện mất khoảng 2 giây/trang trên CPU i3-4160 (4 luồng). Các trang chạy tuần tự để không chiếm hết CPU máy chủ web.
- Đề Toán 2 hai trang: AI ghép đúng 4/4 hình và bỏ qua đúng 2 ô li.

Không có file model thì luồng nhập đề vẫn chạy như cũ, chỉ không cắt được hình.

## 4. Triển khai
```bash
cd backend && npm ci --omit=dev && npm run models:download   # tải model, có kiểm tra SHA-256; chỉ cần chạy một lần
```
- Biến tùy chọn: `LAYOUT_MODEL_PATH` (đường dẫn model) và `LAYOUT_THREADS` (số luồng CPU, mặc định 4).
- Thư mục `backend/models/` không đưa lên git.

## Hạn chế hiện tại
- PDF chỉ có chữ: không lấy được hình. PDF scan cần tải từng trang dưới dạng ảnh (giữ như trước).
- DOCX: phương trình Word gốc (OMML) trong file nguồn chưa được đọc sang LaTeX. Ảnh EMF/WMF bị bỏ qua.
- Mỗi câu hỏi chỉ có một hình minh họa. Nhiều hình sẽ được ghép thành một ảnh.
