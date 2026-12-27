package com.chatly.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ProgressBar;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * غلاف أندرويد خفيف لـ Chatly: يعرض الموقع المنشور داخل WebView
 * ويدعم رفع الملفات، الميكروفون/الكاميرا (الرسائل الصوتية والمكالمات)، والتنزيلات.
 * إضافة: خدمة خلفية تُبقي الإشعارات والمكالمات شغالة حتى بعد الخروج من التطبيق.
 */
public class MainActivity extends Activity {
  // عنوان الموقع المنشور (غيّره هنا أو في build.ps1 عبر -StartUrl ثم أعد البناء)
  public static final String START_URL = "https://chatly-xlun.onrender.com/app";

  private static final int FILE_CHOOSER = 1001;
  private static final int PERMISSION_REQUEST = 1002;
  private static final int NOTIFICATION_PERMISSION_REQUEST = 1003;

  private WebView web;
  private ProgressBar progress;
  private ValueCallback<Uri[]> filePathCallback;
  private PermissionRequest pendingPermission;
  private final Handler ui = new Handler(Looper.getMainLooper());
  private String pendingOpenUser;
  private String pendingOpenName;
  private boolean incomingCallLaunch;

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    ChatlyService.start(getApplicationContext());
    handleLaunchIntent(getIntent());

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
    s.setUserAgentString(s.getUserAgentString() + " ChatlyAndroid/1.4");
    if (Build.VERSION.SDK_INT >= 26) s.setSafeBrowsingEnabled(true);
    CookieManager.getInstance().setAcceptCookie(true);
    CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

    web.addJavascriptInterface(new Bridge(), "ChatlyNative");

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

      @Override
      public void onPageFinished(WebView view, String url) {
        ui.postDelayed(MainActivity.this::nudgePage, 300);
        ui.postDelayed(MainActivity.this::nudgePage, 1500);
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

    askNotificationPermission();
    maybeAskBattery();
    if (incomingCallLaunch) {
      ui.postDelayed(() -> setCallScreenFlags(false), 70000);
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

  // ---------- الجسر بين صفحة الويب والتطبيق ----------

  public class Bridge {
    @JavascriptInterface
    public void ready() {
      try {
        ChatlyService.kick(MainActivity.this);
      } catch (Throwable ignored) {
      }
      ui.post(() -> {
        nudgePage();
        ui.postDelayed(MainActivity.this::nudgePage, 700);
      });
    }

    @JavascriptInterface
    public void kick() {
      try {
        ChatlyService.kick(MainActivity.this);
      } catch (Throwable ignored) {
      }
    }

    @JavascriptInterface
    public String takePendingCall() {
      return ChatlyService.takePendingCall();
    }

    @JavascriptInterface
    public void callShown() {
      ChatlyService.onCallShown();
    }

    @JavascriptInterface
    public void callEnded() {
      ChatlyService.onCallEnded();
      runOnUiThread(() -> setCallScreenFlags(false));
    }

    @JavascriptInterface
    public String takePendingChat() {
      synchronized (MainActivity.this) {
        if (pendingOpenUser == null) return null;
        String u = pendingOpenUser;
        String n = pendingOpenName;
        pendingOpenUser = null;
        pendingOpenName = null;
        try {
          JSONObject o = new JSONObject();
          o.put("username", u);
          o.put("name", n != null ? n : u);
          return o.toString();
        } catch (Exception e) {
          return null;
        }
      }
    }
  }

  private void nudgePage() {
    WebView w = web;
    if (w == null) return;
    try {
      w.evaluateJavascript("window.__chatlyNativeResume&&window.__chatlyNativeResume()", null);
    } catch (Throwable ignored) {
    }
  }

  // ---------- التنبيهات/المكالمات القادمة من الإشعار ----------

  private void handleLaunchIntent(Intent intent) {
    if (intent == null) return;
    String u = intent.getStringExtra("openChat");
    String n = intent.getStringExtra("openName");
    if (u != null && !u.isEmpty()) {
      synchronized (this) {
        pendingOpenUser = u;
        pendingOpenName = n != null ? n : u;
      }
    }
    if (intent.getBooleanExtra("incomingCall", false)) {
      incomingCallLaunch = true;
      setCallScreenFlags(true);
    }
    intent.removeExtra("openChat");
    intent.removeExtra("openName");
    intent.removeExtra("incomingCall");
  }

  private void setCallScreenFlags(boolean on) {
    try {
      if (on) {
        if (Build.VERSION.SDK_INT >= 27) {
          setShowWhenLocked(true);
          setTurnScreenOn(true);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
            | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
      } else {
        if (Build.VERSION.SDK_INT >= 27) {
          setShowWhenLocked(false);
          setTurnScreenOn(false);
        }
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
            | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
      }
    } catch (Throwable ignored) {
    }
  }

  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
    handleLaunchIntent(intent);
    ui.postDelayed(this::nudgePage, 300);
    ui.postDelayed(this::nudgePage, 1200);
  }

  // ---------- طلب الصلاحيات ----------

  private void askNotificationPermission() {
    if (Build.VERSION.SDK_INT >= 33) {
      if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
        try {
          requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, NOTIFICATION_PERMISSION_REQUEST);
        } catch (Throwable ignored) {
        }
      }
    }
  }

  private void maybeAskBattery() {
    if (Build.VERSION.SDK_INT < 23) return;
    try {
      PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
      if (pm == null || pm.isIgnoringBatteryOptimizations(getPackageName())) return;
      SharedPreferences sp = getSharedPreferences("chatly_bg", MODE_PRIVATE);
      if (sp.getBoolean("battery_asked", false)) return;
      sp.edit().putBoolean("battery_asked", true).apply();
      new AlertDialog.Builder(this)
          .setTitle("باش تبقى الإشعارات والمكالمات شغالة")
          .setMessage("خلي Chatly يخدم في الخلفية حتى بعد ما تخرج من التطبيق: اختر «سماح» في النافذة التالية.")
          .setPositiveButton("سماح", (d, w) -> openBatterySettings())
          .setNegativeButton("لاحقاً", null)
          .show();
    } catch (Throwable ignored) {
    }
  }

  private void openBatterySettings() {
    try {
      Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()));
      startActivity(i);
    } catch (Throwable t) {
      try {
        startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
      } catch (Throwable ignored) {
      }
    }
  }

  // ---------- WebView permissions ----------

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

  // ---------- دورة الحياة ----------

  @Override
  protected void onSaveInstanceState(Bundle outState) {
    super.onSaveInstanceState(outState);
    if (web != null) web.saveState(outState);
  }

  @Override
  protected void onResume() {
    super.onResume();
    ChatlyService.setVisible(true);
    ChatlyService.start(getApplicationContext());
    if (web != null) web.onResume();
    ui.postDelayed(this::nudgePage, 400);
    ui.postDelayed(this::nudgePage, 1500);
  }

  @Override
  protected void onPause() {
    ChatlyService.setVisible(false);
    if (web != null) web.onPause();
    super.onPause();
  }

  @Override
  protected void onStop() {
    ChatlyService.setVisible(false);
    super.onStop();
  }

  @Override
  protected void onDestroy() {
    ui.removeCallbacksAndMessages(null);
    if (web != null) {
      web.destroy();
      web = null;
    }
    super.onDestroy();
  }

  @Override
  public void onBackPressed() {
    if (web != null && web.canGoBack()) web.goBack();
    else moveTaskToBack(true);
  }
}
