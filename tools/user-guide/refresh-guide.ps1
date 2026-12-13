param([string]$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path)

$artifactDir = Join-Path $ProjectRoot 'artifacts/user-guide'
$pptxPath = Join-Path $artifactDir 'Huong-dan-su-dung-LopHocTrucTuyen.pptx'
$pdfPath = Join-Path $artifactDir 'Huong-dan-su-dung-LopHocTrucTuyen.pdf'
$publicPdf = Join-Path $ProjectRoot 'frontend/public/docs/Huong-dan-su-dung-LopHocTrucTuyen.pdf'

$powerPoint = New-Object -ComObject PowerPoint.Application
$powerPoint.Visible = 1
$presentation = $powerPoint.Presentations.Open($pptxPath, $false, $false, $false)
try {
  for ($i = $presentation.Slides.Count; $i -ge 1; $i--) {
    $slide = $presentation.Slides.Item($i)
    $remove = $false
    foreach ($shape in $slide.Shapes) {
      if ($shape.HasTextFrame -and $shape.TextFrame.HasText -and $shape.TextFrame.TextRange.Text -like 'CẬP NHẬT 13/12/2026*') { $remove = $true; break }
    }
    if ($remove) { $slide.Delete() }
  }

  foreach ($slide in $presentation.Slides) {
    foreach ($shape in $slide.Shapes) {
      if (-not $shape.HasTextFrame -or -not $shape.TextFrame.HasText) { continue }
      $text = $shape.TextFrame.TextRange.Text
      $text = $text.Replace('http://lophoctructuyen.com.vn:8602', 'https://lophoctructuyen.com.vn')
      $text = $text.Replace('09/12/2026', '13/12/2026')
      $shape.TextFrame.TextRange.Text = $text
    }
  }

  function Add-GuideSlide([string]$title, [string[]]$bullets) {
    $slide = $presentation.Slides.Add($presentation.Slides.Count + 1, 12)
    $bg = $slide.Shapes.AddShape(1, 0, 0, 960, 540)
    $bg.Fill.ForeColor.RGB = 16579836
    $bg.Line.Visible = 0
    $bar = $slide.Shapes.AddShape(1, 0, 0, 960, 8)
    $bar.Fill.ForeColor.RGB = 16735067
    $bar.Line.Visible = 0
    $tag = $slide.Shapes.AddTextbox(1, 45, 28, 860, 25)
    $tag.TextFrame.TextRange.Text = 'CẬP NHẬT 13/12/2026'
    $tag.TextFrame.TextRange.Font.Name = 'Aptos'
    $tag.TextFrame.TextRange.Font.Size = 11
    $tag.TextFrame.TextRange.Font.Bold = $true
    $tag.TextFrame.TextRange.Font.Color.RGB = 16735067
    $heading = $slide.Shapes.AddTextbox(1, 45, 62, 870, 52)
    $heading.TextFrame.TextRange.Text = $title
    $heading.TextFrame.TextRange.Font.Name = 'Aptos Display'
    $heading.TextFrame.TextRange.Font.Size = 28
    $heading.TextFrame.TextRange.Font.Bold = $true
    $heading.TextFrame.TextRange.Font.Color.RGB = 3679264
    $body = $slide.Shapes.AddTextbox(1, 65, 135, 820, 335)
    $body.TextFrame.TextRange.Text = ($bullets | ForEach-Object { "• $_" }) -join "`r`n`r`n"
    $body.TextFrame.TextRange.Font.Name = 'Aptos'
    $body.TextFrame.TextRange.Font.Size = 17
    $body.TextFrame.TextRange.Font.Color.RGB = 4738144
    $footer = $slide.Shapes.AddTextbox(1, 45, 505, 870, 20)
    $footer.TextFrame.TextRange.Text = 'LOPHOCTRUCTUYEN.COM.VN'
    $footer.TextFrame.TextRange.Font.Name = 'Aptos'
    $footer.TextFrame.TextRange.Font.Size = 8
    $footer.TextFrame.TextRange.Font.Color.RGB = 10066329
  }

  Add-GuideSlide 'Ra đề, Kho đề và xuất bản' @(
    'Mục Ra đề dùng một quy trình thống nhất: nhập thông tin hoặc tải DOCX/PDF/nhiều ảnh; chọn AI hay thủ công; nhập/tải ma trận; kiểm tra, cấu hình và xuất bản.',
    'Kho đề thi hỗ trợ tìm đề theo lớp, môn, loại kiểm tra và thời gian; có thể lưu đề, giao lại cho nhiều lớp hoặc nhân bản để chỉnh sửa.',
    'Có thể xáo trộn khi học sinh làm bài nhưng file xuất giữ thứ tự gốc. Khi cần, bật “Hiển thị ô điểm và lời phê” để thêm vùng Điểm/Nhận xét vào DOCX và PDF.',
    'Trong lúc AI tạo hoặc đọc đề, màn hình hiển thị hoạt cảnh, công đoạn, đồng hồ và tiến trình ước lượng.'
  )
  Add-GuideSlide 'Trợ Lý, Chat và quy tắc cộng đồng' @(
    'Trợ Lý ưu tiên tài liệu hướng dẫn và tài liệu giáo dục đã công bố, kèm tham khảo; đồng thời vẫn có thể chào hỏi và trả lời câu hỏi tổng quát.',
    'Chat có Cộng Đồng Giáo Viên, Cộng Đồng Phụ Huynh và Nhóm Bạn Cùng Tiến dành riêng cho học sinh. Mỗi tài khoản tối đa 100 tin trong 60 phút trên mọi kênh.',
    'Không đăng nội dung chính trị, dung tục, thù ghét, quấy rối, tấn công hoặc bắt nạt; không dùng website để gây hại, xâm nhập, phát tán mã độc hay lừa đảo.',
    'Không khai thác dữ liệu cá nhân cho mục đích trái phép. Khi đăng ký, người dùng phải đọc và đồng ý Điều khoản sử dụng và Quy tắc cộng đồng.'
  )

  $presentation.Save()
  $presentation.SaveAs($pdfPath, 32)
} finally {
  $presentation.Close()
  $powerPoint.Quit()
  [Runtime.InteropServices.Marshal]::ReleaseComObject($presentation) | Out-Null
  [Runtime.InteropServices.Marshal]::ReleaseComObject($powerPoint) | Out-Null
}
Copy-Item -LiteralPath $pdfPath -Destination $publicPdf -Force
Write-Output $pptxPath
Write-Output $pdfPath
