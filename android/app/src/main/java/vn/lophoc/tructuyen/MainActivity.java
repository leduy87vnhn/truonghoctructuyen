package vn.lophoc.tructuyen;

import android.annotation.SuppressLint;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.ProgressBar;
import android.widget.Toast;

import java.io.File;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.webkit.WebViewAssetLoader;

/**
 * Màn hình chính: bọc toàn bộ giao diện web của LopHocTrucTuyen trong WebView.
 * - Điều hướng trong cùng tên miền ở trong app; link khác mở ra trình duyệt.
 * - Hỗ trợ chọn ảnh/tệp từ thư viện và chụp ảnh bằng camera (bài làm, hồ sơ...).
 * - Hỗ trợ tải tệp (đề PDF, ma trận Excel, file APK...) qua DownloadManager.
 */
public class MainActivity extends AppCompatActivity {

    /** Tên miền web chính — mọi đường dẫn tại đây được mở trong WebView. */
    private static final String HOME_URL = "https://lophoctructuyen.com.vn/";

    private WebView webView;
    private ProgressBar progress;
    private ValueCallback<Uri[]> uploadCallback;
    private Uri cameraImageUri;
    private final ActivityResultLauncher<Intent> cameraLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (result.getResultCode() == RESULT_OK && result.getData() != null && cameraImageUri != null) {
                    deliverResult(new Uri[]{cameraImageUri});
                } else {
                    deliverResult(null);
                }
                cameraImageUri = null;
            });
    private final ActivityResultLauncher<Intent> fileChooserLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (result.getResultCode() == RESULT_OK && result.getData() != null) {
                    deliverResult(new Uri[]{result.getData().getData()});
                } else {
                    deliverResult(null);
                }
            });

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        progress = findViewById(R.id.progress);
        webView = findViewById(R.id.webview);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        // Quan trọng cho layout mobile mới (topbar sticky + cuộn trong .main):
        // - Overview mode ép trang nhỏ lại khiến position:sticky/100dvh bị lỗi, nội dung lấp lên title
        // - Overview mode còn thu nhỏ khung nhìn theo chiều dọc → kéo giãn (overscroll) phá position:fixed
        s.setSupportZoom(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setLoadWithOverviewMode(false);
        s.setUseWideViewPort(false);
        s.setAllowFileAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString(s.getUserAgentString() + " LopHocApp/1.0");
        // Cho phép lưu cookie đăng nhập giữa các lần mở app
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        webView.setBackgroundColor(0xFFFFFFFF);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                // Trong cùng tên miền → để WebView tự tải; link ngoài → mở trình duyệt hệ thống
                if (isInternal(url)) return false;
                openExternal(url);
                return true;
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (uploadCallback != null) uploadCallback.onReceiveValue(null);
                uploadCallback = callback;
                // input có capture="environment" (chụp ảnh bài làm) → mở camera trực tiếp
                if (params.isCaptureEnabled()) {
                    openCamera();
                    return true;
                }
                Intent intent = params.createIntent();
                try {
                    fileChooserLauncher.launch(intent);
                } catch (ActivityNotFoundException e) {
                    uploadCallback = null;
                    Toast.makeText(MainActivity.this, "Không mở được trình chọn tệp", Toast.LENGTH_SHORT).show();
                }
                return true;
            }
        });
        webView.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String ua, String disp, String mime, long len) {
                startDownload(url, disp, mime);
            }
        });

        webView.loadUrl(HOME_URL);
    }

    private boolean isInternal(Uri url) {
        String host = url.getHost();
        if (host == null) return false;
        host = host.replaceFirst("^(www\\.)", "");
        return host.equals("lophoctructuyen.com.vn");
    }

    private void openExternal(Uri url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, url));
        } catch (ActivityNotFoundException ignored) {
            Toast.makeText(this, "Không mở được liên kết", Toast.LENGTH_SHORT).show();
        }
    }

    private void startDownload(String url, String disp, String mime) {
        try {
            String name = Uri.parse(url).getLastPathSegment();
            if (name == null || name.isEmpty()) name = disp != null ? disp : "tai-xuong";
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            req.setTitle(name);
            req.setMimeType(mime);
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
            req.addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url));
            ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(req);
            Toast.makeText(this, "Đang tải " + name, Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, "Không tải được tệp", Toast.LENGTH_SHORT).show();
        }
    }

    private void openCamera() {
        Intent take = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
        try {
            File photo = new File(getExternalCacheDir(), "lop-hoc-" + System.currentTimeMillis() + ".jpg");
            cameraImageUri = androidx.core.content.FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", photo);
            take.putExtra(MediaStore.EXTRA_OUTPUT, cameraImageUri);
            take.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            cameraLauncher.launch(take);
        } catch (Exception e) {
            // Không cấp được URI (thiếu provider/thư mục) → bỏ qua, người dùng chọn lại từ thư viện
            cameraImageUri = null;
            uploadCallback = null;
            Toast.makeText(this, "Không mở được camera", Toast.LENGTH_SHORT).show();
        }
    }

    private void deliverResult(Uri[] result) {
        if (uploadCallback != null) {
            uploadCallback.onReceiveValue(result);
            uploadCallback = null;
        }
    }

    /** Nút máy: quay lại các trang web trước đó, thoát khi đã ở trang đầu. */
    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) webView.destroy();
        super.onDestroy();
    }
}