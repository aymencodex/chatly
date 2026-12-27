package com.chatly.app;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import java.util.ArrayList;
import java.util.List;

/**
 * غلاف أندرويد خفيف لـ Chatly: يعرض الموقع المنشور داخل WebView
 * ويدعم رفع الملفات، الميكروفون/الكاميرا (الرسائل الصوتية والمكالمات)، والتنزيلات.
 */
public class MainActivity extends Activity {
  // عنوان الموقع المنشور (غيّره هنا أو في build.ps1 عبر -StartUrl ثم أعد البناء)
  public static final String START_URL = "https://chatly-xlun.onrender.com/app";

  private static final int FILE_CHOOSER = 1001;
  private static final int PERMISSION_REQUEST = 1002;

  private WebView web;
  private ProgressBar progress;
  private ValueCallback<Uri[]> filePathCallback;
  private PermissionRequest pendingPermission;

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);

    FrameLayout root = new FrameLayout(this);
    root.setBackgroundColor(Color.parseColor("#0b0f19"));

    web = new WebView(this);
    web.setBackgroundColor(Color.parseColor("#0b0f19"));
    root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

    progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
    progress.setMax(100);
    progress.setProgressTintList(android.content.res.ColorStateList.valueOf(Color.parseColor("#4c7dff")));
    progress.setBackgroundColor(Color.TRANSPARENT);
    FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(3));
    root.addView(progress, lp);
    progress.setVisibility(ProgressBar.GONE);

    setContentView(root);

    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    s.setUserAgentString(s.getUserAgentString() + " ChatlyAndroid/1.3");
    if (Build.VERSION.SDK_INT >= 26) s.setSafeBrowsingEnabled(true);
    CookieManager.getInstance().setAcceptCookie(true);
    CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

    web.setWebViewClient(new WebViewClient() {
      @Override
      public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri uri = request.getUrl();
        String host = uri.getHost();
        String path = uri.getPath();
        String appHost = Uri.parse(START_URL).getHost();
        boolean sameHost = host != null && host.equalsIgnoreCase(appHost);
        boolean download = path != null && path.startsWith("/download/");
        if (sameHost && !download) return false;
        openExternal(uri);
        return true;
      }
    });

    web.setWebChromeClient(new WebChromeClient() {
      @Override
      public void onProgressChanged(WebView view, int newProgress) {
        if (newProgress >= 100) {
          progress.setVisibility(ProgressBar.GONE);
        } else {
          progress.setVisibility(ProgressBar.VISIBLE);
          progress.setProgress(newProgress);
        }
      }

      @Override
      public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
        if (filePathCallback != null) filePathCallback.onReceiveValue(null);
        filePathCallback = callback;
        Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        String[] accept = params.getAcceptTypes();
        String first = (accept != null && accept.length > 0 && accept[0] != null) ? accept[0].trim() : "";
        boolean images = first.startsWith("image/") || first.contains("image");
        if (images) {
          intent.setType("image/*");
        } else {
          intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] {
              "image/*", "application/pdf", "application/msword",
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
              "application/vnd.ms-excel",
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              "application/vnd.ms-powerpoint",
              "application/vnd.openxmlformats-officedocument.presentationml.presentation",
              "text/plain", "text/csv", "application/zip"
          });
        }
        try {
          startActivityForResult(Intent.createChooser(intent, "اختر ملفاً"), FILE_CHOOSER);
        } catch (Exception e) {
          filePathCallback = null;
          return false;
        }
        return true;
      }

      @Override
      public void onPermissionRequest(final PermissionRequest request) {
        runOnUiThread(() -> handlePermissionRequest(request));
      }
    });

    web.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> openExternal(Uri.parse(url)));

    if (savedInstanceState != null) {
      web.restoreState(savedInstanceState);
    } else {
      web.loadUrl(START_URL);
    }
  }

  private int dp(int value) {
    return Math.round(value * getResources().getDisplayMetrics().density);
  }

  private void openExternal(Uri uri) {
    try {
      startActivity(new Intent(Intent.ACTION_VIEW, uri));
    } catch (Exception ignored) {
    }
  }

  private void handlePermissionRequest(PermissionRequest request) {
    String[] resources = request.getResources();
    List<String> needed = new ArrayList<>();
    for (String r : resources) {
      if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)
          && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
        if (!needed.contains(Manifest.permission.RECORD_AUDIO)) needed.add(Manifest.permission.RECORD_AUDIO);
      }
      if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)
          && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
        if (!needed.contains(Manifest.permission.CAMERA)) needed.add(Manifest.permission.CAMERA);
      }
    }
    if (needed.isEmpty()) {
      request.grant(resources);
      return;
    }
    if (pendingPermission != null) pendingPermission.deny();
    pendingPermission = request;
    requestPermissions(needed.toArray(new String[0]), PERMISSION_REQUEST);
  }

  @Override
  public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
    if (requestCode == PERMISSION_REQUEST && pendingPermission != null) {
      PermissionRequest req = pendingPermission;
      pendingPermission = null;
      boolean ok = grantResults.length > 0;
      for (int g : grantResults) {
        if (g != PackageManager.PERMISSION_GRANTED) ok = false;
      }
      if (ok) req.grant(req.getResources());
      else req.deny();
      return;
    }
    super.onRequestPermissionsResult(requestCode, permissions, grantResults);
  }

  @Override
  protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    if (requestCode == FILE_CHOOSER) {
      if (filePathCallback == null) return;
      Uri[] results = null;
      if (resultCode == RESULT_OK && data != null) {
        if (data.getClipData() != null) {
          int count = data.getClipData().getItemCount();
          results = new Uri[count];
          for (int i = 0; i < count; i++) results[i] = data.getClipData().getItemAt(i).getUri();
        } else if (data.getData() != null) {
          results = new Uri[] { data.getData() };
        }
      }
      filePathCallback.onReceiveValue(results);
      filePathCallback = null;
      return;
    }
    super.onActivityResult(requestCode, resultCode, data);
  }

  @Override
  protected void onSaveInstanceState(Bundle outState) {
    super.onSaveInstanceState(outState);
    if (web != null) web.saveState(outState);
  }

  @Override
  protected void onPause() {
    if (web != null) web.onPause();
    super.onPause();
  }

  @Override
  protected void onResume() {
    super.onResume();
    if (web != null) web.onResume();
  }

  @Override
  protected void onDestroy() {
    if (web != null) {
      web.destroy();
      web = null;
    }
    super.onDestroy();
  }

  @Override
  public void onBackPressed() {
    if (web != null && web.canGoBack()) web.goBack();
    else super.onBackPressed();
  }
}
