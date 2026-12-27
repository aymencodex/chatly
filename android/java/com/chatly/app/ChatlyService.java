package com.chatly.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.webkit.CookieManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * خدمة أمامية (Foreground Service) تُبقي اتصال WebSocket مع Chatly شغالاً
 * حتى بعد خروج المستخدم من التطبيق، وتُظهر إشعارات الرسائل والمكالمات
 * (مع رنين وتحويل مباشر لشاشة المكالمة) بشكل أصلي في أندرويد.
 */
public class ChatlyService extends Service {
  static final String ACTION_RECONNECT = "com.chatly.app.RECONNECT";
  static final String ACTION_DECLINE = "com.chatly.app.DECLINE_CALL";

  private static final String CH_SERVICE = "chatly_service";
  private static final String CH_MSG = "chatly_messages";
  private static final String CH_CALL = "chatly_calls";
  private static final String CH_MISSED = "chatly_missed";
  private static final int ID_SERVICE = 1000;
  private static final int ID_CALL = 1001;
  private static final int ID_MSG_BASE = 2000;
  private static final int ID_MISSED_BASE = 3000;
  private static final String UA = "ChatlyAndroid/1.6.0";
  private static final long CALL_TTL_MS = 45000L;

  private static final Object LOCK = new Object();
  private static volatile boolean visible;
  private static volatile Context appCtx;
  private static volatile ChatlyService inst;
  private static JSONObject pendingCall;
  private static long pendingCallAt;

  private volatile boolean running;
  private volatile boolean wakeFlag;
  private volatile MiniWs currentWs;
  private Thread worker;
  private Handler main;
  private NotificationManager nm;
  private ConnectivityManager cm;
  private ConnectivityManager.NetworkCallback netCallback;
  private String statusText = "الإشعارات والمكالمات مفعّلة";
  private String myUsername = "";
  private final Map<String, String> names = new HashMap<>();
  private final Map<String, String> groups = new HashMap<>();
  private final java.util.Set<String> muted = new java.util.HashSet<>();
  private MediaPlayer player;
  private Vibrator vibrator;

  // ---------- واجهة ثابتة تستدعيها الواجهة (MainActivity) ----------

  static void setVisible(boolean v) {
    visible = v;
  }

  static void start(Context c) {
    if (c == null) return;
    appCtx = c.getApplicationContext();
    try {
      Intent i = new Intent(c, ChatlyService.class);
      if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
      else c.startService(i);
    } catch (Throwable ignored) {
    }
  }

  static void kick(Context c) {
    if (c == null) return;
    appCtx = c.getApplicationContext();
    try {
      Intent i = new Intent(c, ChatlyService.class).setAction(ACTION_RECONNECT);
      if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
      else c.startService(i);
    } catch (Throwable ignored) {
    }
  }

  /** يعيد آخر مكالمة واردة معلّقة (JSON) ويمسحها، أو null. */
  static String takePendingCall() {
    JSONObject p;
    long at;
    synchronized (LOCK) {
      p = pendingCall;
      at = pendingCallAt;
      pendingCall = null;
      pendingCallAt = 0;
    }
    clearPendingPrefs();
    if (p == null) return null;
    if (System.currentTimeMillis() - at > CALL_TTL_MS) return null;
    return p.toString();
  }

  /** صفحة الويب أظهرت شاشة المكالمة الواردة: أوقف الرنين والإشعار. */
  static void onCallShown() {
    clearPending();
    ChatlyService s = inst;
    if (s != null) s.main.post(s::stopRingingAndCancelCall);
    else cancelCallNotif();
  }

  /** انتهت المكالمة أو رُفضت من التطبيق. */
  static void onCallEnded() {
    onCallShown();
  }

  // ---------- دورة حياة الخدمة ----------

  @Override
  public void onCreate() {
    super.onCreate();
    inst = this;
    appCtx = getApplicationContext();
    main = new Handler(Looper.getMainLooper());
    nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
    createChannels();
    loadPendingFromPrefs();
    ensureForeground();
    running = true;
    worker = new Thread(this::loop, "chatly-ws");
    worker.setDaemon(true);
    worker.start();
    registerNetwork();
    restorePendingCallIfAny();
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    String action = intent != null ? intent.getAction() : null;
    // يجب استدعاء startForeground بعد كل startForegroundService
    ensureForeground();
    if (ACTION_RECONNECT.equals(action)) {
      wake();
    } else if (ACTION_DECLINE.equals(action)) {
      declinePending();
    }
    return START_STICKY;
  }

  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }

  @Override
  public void onTaskRemoved(Intent rootIntent) {
    // نبقى شغالين حتى لو مسح المستخدم التطبيق من قائمة التطبيقات الأخيرة
    super.onTaskRemoved(rootIntent);
  }

  @Override
  public void onDestroy() {
    running = false;
    wake();
    if (netCallback != null && cm != null) {
      try {
        cm.unregisterNetworkCallback(netCallback);
      } catch (Throwable ignored) {
      }
    }
    stopRinging();
    if (inst == this) inst = null;
    super.onDestroy();
  }

  // ---------- الإشعارات والقنوات ----------

  private void createChannels() {
    if (Build.VERSION.SDK_INT < 26) return;
    try {
      NotificationChannel svc = new NotificationChannel(CH_SERVICE, "Chatly — الخدمة في الخلفية", NotificationManager.IMPORTANCE_LOW);
      svc.setDescription("تُبقي إشعارات الرسائل والمكالمات شغالة");
      svc.setShowBadge(false);
      svc.setSound(null, null);
      nm.createNotificationChannel(svc);

      NotificationChannel msg = new NotificationChannel(CH_MSG, "الرسائل", NotificationManager.IMPORTANCE_HIGH);
      msg.setDescription("إشعارات الرسائل الجديدة");
      AudioAttributes attrs = new AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
      msg.setSound(Settings.System.DEFAULT_NOTIFICATION_URI, attrs);
      msg.enableVibration(true);
      msg.setVibrationPattern(new long[] { 0, 250, 200 });
      msg.enableLights(true);
      msg.setLightColor(Color.parseColor("#4c7dff"));
      nm.createNotificationChannel(msg);

      NotificationChannel call = new NotificationChannel(CH_CALL, "المكالمات الواردة", NotificationManager.IMPORTANCE_HIGH);
      call.setDescription("المكالمات الصوتية والمرئية الواردة");
      call.setSound(null, null);
      call.enableVibration(false);
      call.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
      nm.createNotificationChannel(call);

      NotificationChannel missed = new NotificationChannel(CH_MISSED, "المكالمات الفائتة", NotificationManager.IMPORTANCE_HIGH);
      missed.setDescription("إشعارات المكالمات الفائتة");
      AudioAttributes mattrs = new AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_NOTIFICATION)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
      missed.setSound(Settings.System.DEFAULT_NOTIFICATION_URI, mattrs);
      missed.enableVibration(true);
      missed.setVibrationPattern(new long[] { 0, 300, 150, 300 });
      missed.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
      nm.createNotificationChannel(missed);
    } catch (Throwable ignored) {
    }
  }

  @SuppressWarnings("deprecation")
  private Notification.Builder baseBuilder(String channel) {
    if (Build.VERSION.SDK_INT >= 26) return new Notification.Builder(this, channel);
    return new Notification.Builder(this);
  }

  private PendingIntent openAppIntent(int requestCode, String openChat, String openName, boolean incomingCall) {
    Intent open = new Intent(this, MainActivity.class);
    open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    if (openChat != null) {
      open.putExtra("openChat", openChat);
      if (openName != null) open.putExtra("openName", openName);
    }
    if (incomingCall) open.putExtra("incomingCall", true);
    int flags = PendingIntent.FLAG_UPDATE_CURRENT;
    if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
    return PendingIntent.getActivity(this, requestCode, open, flags);
  }

  private Notification buildServiceNotification() {
    PendingIntent pi = openAppIntent(0, null, null, false);
    Notification.Builder b = baseBuilder(CH_SERVICE)
        .setSmallIcon(R.drawable.ic_stat_chat)
        .setContentTitle("Chatly")
        .setContentText(statusText)
        .setContentIntent(pi)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setShowWhen(false)
        .setCategory(Notification.CATEGORY_SERVICE);
    if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_LOW);
    return b.build();
  }

  private void ensureForeground() {
    Notification n = buildServiceNotification();
    try {
      if (Build.VERSION.SDK_INT >= 29) {
        startForeground(ID_SERVICE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
      } else {
        startForeground(ID_SERVICE, n);
      }
    } catch (Throwable t) {
      try {
        startForeground(ID_SERVICE, n);
      } catch (Throwable ignored) {
      }
    }
  }

  private void updateStatus(final String text) {
    statusText = text;
    if (!running) return;
    main.post(() -> {
      try {
        nm.notify(ID_SERVICE, buildServiceNotification());
      } catch (Throwable ignored) {
      }
    });
  }

  private static void cancelCallNotif() {
    Context c = appCtx;
    if (c == null) return;
    try {
      NotificationManager m = (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE);
      if (m != null) m.cancel(ID_CALL);
    } catch (Throwable ignored) {
    }
  }

  private void stopRingingAndCancelCall() {
    stopRinging();
    try {
      nm.cancel(ID_CALL);
    } catch (Throwable ignored) {
    }
  }

  // ---------- المكالمات ----------

  private void showIncomingCall(JSONObject call, String from, String name, boolean video) {
    stopRingingAndCancelCall();
    PendingIntent pi = openAppIntent(ID_CALL, from, name, true);
    Intent dec = new Intent(this, ChatlyService.class).setAction(ACTION_DECLINE);
    int flags = PendingIntent.FLAG_UPDATE_CURRENT;
    if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
    PendingIntent decPi = PendingIntent.getService(this, ID_CALL + 1, dec, flags);

    String title = video ? "مكالمة فيديو واردة" : "مكالمة صوتية واردة";
    String text = name + " يتصل بك…";
    Notification.Builder b = baseBuilder(CH_CALL)
        .setSmallIcon(R.drawable.ic_stat_chat)
        .setContentTitle(title)
        .setContentText(text)
        .setCategory(Notification.CATEGORY_CALL)
        .setPriority(Notification.PRIORITY_MAX)
        .setFullScreenIntent(pi, true)
        .setContentIntent(pi)
        .setOngoing(true)
        .setAutoCancel(false)
        .setVisibility(Notification.VISIBILITY_PUBLIC)
        .setShowWhen(false)
        .addAction(0, "رفض", decPi);
    if (Build.VERSION.SDK_INT >= 26) b.setTimeoutAfter(CALL_TTL_MS + 1000L);
    if (Build.VERSION.SDK_INT >= 31) {
      try {
        b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
      } catch (Throwable ignored) {
      }
    }
    try {
      nm.notify(ID_CALL, b.build());
    } catch (Throwable ignored) {
    }
    startRinging();
  }

  private void startRinging() {
    stopRinging();
    try {
      Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
      if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
      if (uri != null) {
        player = new MediaPlayer();
        player.setAudioAttributes(new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        player.setDataSource(this, uri);
        player.setLooping(true);
        player.prepare();
        player.start();
      }
    } catch (Throwable t) {
      if (player != null) {
        try {
          player.release();
        } catch (Throwable ignored) {
        }
        player = null;
      }
    }
    try {
      vibrator = (Vibrator) getSystemService(VIBRATOR_SERVICE);
      if (vibrator != null && vibrator.hasVibrator()) {
        long[] pattern = new long[] { 0, 900, 700 };
        if (Build.VERSION.SDK_INT >= 26) {
          vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
        } else {
          vibrateLegacy(vibrator, pattern);
        }
      }
    } catch (Throwable ignored) {
    }
  }

  @SuppressWarnings("deprecation")
  private void vibrateLegacy(Vibrator v, long[] pattern) {
    v.vibrate(pattern, 0);
  }

  private void stopRinging() {
    if (player != null) {
      try {
        if (player.isPlaying()) player.stop();
      } catch (Throwable ignored) {
      }
      try {
        player.release();
      } catch (Throwable ignored) {
      }
      player = null;
    }
    if (vibrator != null) {
      try {
        vibrator.cancel();
      } catch (Throwable ignored) {
      }
      vibrator = null;
    }
  }

  private void handleCall(JSONObject m) {
    JSONObject data = m.optJSONObject("data");
    if (data == null) return;
    String kind = data.optString("kind", "");
    String from = m.optString("from", "");
    if (from.isEmpty()) return;
    if ("offer".equals(kind)) {
      String name = m.optString("name", "");
      if (name.isEmpty()) name = displayName(from);
      try {
        m.put("name", name);
      } catch (Throwable ignored) {
      }
      // نخزّن العرض دائماً حتى لا تضيع المكالمة لو كان اتصال الصفحة منقطعاً لحظياً
      savePending(m);
      scheduleExpiry();
      if (visible) return; // الواجهة مفتوحة: صفحة الويب تعرض المكالمة بنفسها (وتستدعي callShown)
      final boolean video = data.optBoolean("video", false);
      final String caller = from;
      final String callerName = name;
      main.post(() -> showIncomingCall(m, caller, callerName, video));
    } else if ("end".equals(kind)) {
      boolean match;
      synchronized (LOCK) {
        match = pendingCall != null && from.equals(pendingCall.optString("from", ""));
      }
      if (match) {
        clearPending();
        main.post(this::stopRingingAndCancelCall);
      }
    }
  }

  private void scheduleExpiry() {
    main.postDelayed(this::expirePending, CALL_TTL_MS + 1000L);
  }

  private void expirePending() {
    boolean expired = false;
    synchronized (LOCK) {
      if (pendingCall != null && System.currentTimeMillis() - pendingCallAt > CALL_TTL_MS) {
        pendingCall = null;
        pendingCallAt = 0;
        expired = true;
      }
    }
    if (expired) {
      clearPendingPrefs();
      stopRingingAndCancelCall();
    }
  }

  private void declinePending() {
    JSONObject p;
    synchronized (LOCK) {
      p = pendingCall;
      pendingCall = null;
      pendingCallAt = 0;
    }
    clearPendingPrefs();
    main.post(this::stopRingingAndCancelCall);
    if (p == null) return;
    final String from = p.optString("from", "");
    if (from.isEmpty()) return;
    Thread t = new Thread(() -> {
      String cookie = getCookie();
      if (cookie != null) postSignalEnd(cookie, from);
    }, "chatly-decline");
    t.setDaemon(true);
    t.start();
  }

  private void postSignalEnd(String cookie, String from) {
    HttpURLConnection c = null;
    try {
      c = (HttpURLConnection) new URL(baseUrl() + "/chat/signal").openConnection();
      c.setRequestMethod("POST");
      c.setConnectTimeout(8000);
      c.setReadTimeout(8000);
      c.setDoOutput(true);
      c.setRequestProperty("Content-Type", "application/json");
      c.setRequestProperty("Accept", "application/json");
      c.setRequestProperty("Cookie", cookie);
      c.setRequestProperty("User-Agent", UA);
      JSONObject data = new JSONObject();
      data.put("kind", "end");
      JSONObject body = new JSONObject();
      body.put("to", from);
      body.put("data", data);
      byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
      c.setFixedLengthStreamingMode(bytes.length);
      OutputStream os = c.getOutputStream();
      os.write(bytes);
      os.flush();
      os.close();
      c.getResponseCode();
    } catch (Throwable ignored) {
    } finally {
      if (c != null) c.disconnect();
    }
  }

  // ---------- حفظ المكالمة المعلّقة ----------

  private static void savePending(JSONObject call) {
    long now = System.currentTimeMillis();
    synchronized (LOCK) {
      pendingCall = call;
      pendingCallAt = now;
    }
    Context c = appCtx;
    if (c == null) return;
    try {
      c.getSharedPreferences("chatly_bg", Context.MODE_PRIVATE).edit()
          .putString("pending_call", call.toString())
          .putLong("pending_at", now).apply();
    } catch (Throwable ignored) {
    }
  }

  private static void clearPendingPrefs() {
    Context c = appCtx;
    if (c == null) return;
    try {
      c.getSharedPreferences("chatly_bg", Context.MODE_PRIVATE).edit()
          .remove("pending_call").remove("pending_at").apply();
    } catch (Throwable ignored) {
    }
  }

  private static void clearPending() {
    synchronized (LOCK) {
      pendingCall = null;
      pendingCallAt = 0;
    }
    clearPendingPrefs();
  }

  private void loadPendingFromPrefs() {
    try {
      SharedPreferences sp = getSharedPreferences("chatly_bg", MODE_PRIVATE);
      String raw = sp.getString("pending_call", null);
      long at = sp.getLong("pending_at", 0);
      if (raw == null) return;
      if (System.currentTimeMillis() - at > CALL_TTL_MS) {
        sp.edit().remove("pending_call").remove("pending_at").apply();
        return;
      }
      JSONObject p = new JSONObject(raw);
      synchronized (LOCK) {
        if (pendingCall == null) {
          pendingCall = p;
          pendingCallAt = at;
        }
      }
    } catch (Throwable ignored) {
    }
  }

  private void restorePendingCallIfAny() {
    JSONObject p;
    long at;
    synchronized (LOCK) {
      p = pendingCall;
      at = pendingCallAt;
    }
    if (p == null || visible) return;
    if (System.currentTimeMillis() - at > CALL_TTL_MS) {
      clearPending();
      return;
    }
    JSONObject data = p.optJSONObject("data");
    String from = p.optString("from", "");
    String name = p.optString("name", from);
    if (from.isEmpty() || data == null) return;
    final JSONObject call = p;
    final boolean video = data.optBoolean("video", false);
    main.post(() -> showIncomingCall(call, from, name, video));
  }

  // ---------- إشعارات الرسائل ----------

  private String displayName(String username) {
    synchronized (names) {
      String n = names.get(username);
      if (n != null && !n.isEmpty()) return n;
    }
    return "@" + username;
  }

  private String groupName(String id) {
    synchronized (groups) {
      return groups.get(id);
    }
  }

  private static String preview(JSONObject m) {
    String kind = m.optString("kind", "");
    String body = m.optString("body", "");
    String name = m.optString("name", "");
    if ("image".equals(kind)) return "📷 صورة";
    if ("voice".equals(kind)) return "🎤 رسالة صوتية";
    if ("file".equals(kind)) return "📎 " + (name.isEmpty() ? "ملف" : name);
    if ("once".equals(kind)) return "👁️ صورة (تُعرض مرة واحدة)";
    if ("sticker".equals(kind)) return "🔒 ملصق";
    if (body.isEmpty()) return "رسالة جديدة";
    if (body.startsWith("e2e")) return "🔒 رسالة جديدة";
    return body.length() > 140 ? body.substring(0, 140) + "…" : body;
  }

  private void showMessageNotification(JSONObject m, String sender) {
    String groupId = m.optString("group", "");
    if ("null".equals(groupId)) groupId = "";
    String senderName = displayName(sender);
    String title;
    String openTarget;
    String openName;
    if (!groupId.isEmpty()) {
      String g = groupName(groupId);
      title = senderName + " · " + (g != null ? g : "مجموعة");
      openTarget = "g:" + groupId;
      openName = g != null ? g : "مجموعة";
    } else {
      title = senderName;
      openTarget = sender;
      openName = senderName;
    }
    String text = preview(m);
    int id = ID_MSG_BASE + (openTarget.hashCode() & 0x7FF);
    PendingIntent pi = openAppIntent(id, openTarget, openName, false);
    Notification.Builder b = baseBuilder(CH_MSG)
        .setSmallIcon(R.drawable.ic_stat_chat)
        .setContentTitle(title)
        .setContentText(text)
        .setStyle(new Notification.BigTextStyle().bigText(text))
        .setAutoCancel(true)
        .setContentIntent(pi)
        .setCategory(Notification.CATEGORY_MESSAGE)
        .setShowWhen(true)
        .setWhen(System.currentTimeMillis());
    if (Build.VERSION.SDK_INT < 26) {
      b.setPriority(Notification.PRIORITY_HIGH);
      b.setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE);
    }
    try {
      nm.notify(id, b.build());
    } catch (Throwable ignored) {
    }
  }

  // ---------- الاتصال بالخادم ----------

  static String baseUrl() {
    try {
      URL u = new URL(MainActivity.START_URL);
      return u.getProtocol() + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "");
    } catch (Throwable t) {
      return "https://chatly-xlun.onrender.com";
    }
  }

  private String getCookie() {
    final String[] res = new String[1];
    final CountDownLatch latch = new CountDownLatch(1);
    Runnable r = () -> {
      try {
        res[0] = CookieManager.getInstance().getCookie(baseUrl());
      } catch (Throwable ignored) {
      } finally {
        latch.countDown();
      }
    };
    try {
      if (Looper.myLooper() == Looper.getMainLooper()) {
        r.run();
      } else {
        main.post(r);
        latch.await(4, TimeUnit.SECONDS);
      }
    } catch (Throwable ignored) {
    }
    return res[0];
  }

  private static String readAll(InputStream is) throws Exception {
    if (is == null) return null;
    try {
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      byte[] buf = new byte[4096];
      int n;
      while ((n = is.read(buf)) >= 0) {
        out.write(buf, 0, n);
        if (out.size() > 512_000) break;
      }
      return new String(out.toByteArray(), StandardCharsets.UTF_8);
    } finally {
      try {
        is.close();
      } catch (Throwable ignored) {
      }
    }
  }

  private static String httpGet(String url, String cookie) {
    HttpURLConnection c = null;
    try {
      c = (HttpURLConnection) new URL(url).openConnection();
      c.setConnectTimeout(8000);
      c.setReadTimeout(8000);
      c.setRequestProperty("Cookie", cookie);
      c.setRequestProperty("Accept", "application/json");
      c.setRequestProperty("User-Agent", UA);
      int code = c.getResponseCode();
      if (code != 200) return null;
      return readAll(c.getInputStream());
    } catch (Throwable t) {
      return null;
    } finally {
      if (c != null) c.disconnect();
    }
  }

  private boolean fetchSessionAndData(String cookie) {
    String meJson = httpGet(baseUrl() + "/auth/me", cookie);
    if (meJson == null) return false;
    try {
      JSONObject me = new JSONObject(meJson);
      String u = me.optString("username", "");
      if (u.isEmpty()) return false;
      myUsername = u;
    } catch (Throwable t) {
      return false;
    }
    try {
      String fr = httpGet(baseUrl() + "/chat/friends", cookie);
      if (fr != null) {
        JSONArray arr = new JSONArray(fr);
        Map<String, String> next = new HashMap<>();
        for (int i = 0; i < arr.length(); i++) {
          JSONObject r = arr.optJSONObject(i);
          if (r == null) continue;
          String u = r.optString("username", "");
          String n = r.optString("name", "");
          if (!u.isEmpty()) next.put(u, n.isEmpty() ? u : n);
        }
        synchronized (names) {
          names.clear();
          names.putAll(next);
        }
      }
    } catch (Throwable ignored) {
    }
    try {
      String gr = httpGet(baseUrl() + "/chat/groups", cookie);
      if (gr != null) {
        JSONArray arr = new JSONArray(gr);
        Map<String, String> next = new HashMap<>();
        for (int i = 0; i < arr.length(); i++) {
          JSONObject g = arr.optJSONObject(i);
          if (g == null) continue;
          String id = g.optString("id", "");
          String name = g.optString("name", "");
          if (!id.isEmpty()) next.put(id, name.isEmpty() ? "مجموعة" : name);
        }
        synchronized (groups) {
          groups.clear();
          groups.putAll(next);
        }
      }
    } catch (Throwable ignored) {
    }
    try {
      String pr = httpGet(baseUrl() + "/chat/prefs", cookie);
      if (pr != null) {
        JSONArray arr = new JSONArray(pr);
        java.util.Set<String> next = new java.util.HashSet<>();
        for (int i = 0; i < arr.length(); i++) {
          JSONObject p = arr.optJSONObject(i);
          if (p != null && p.optBoolean("muted", false)) {
            String conv = p.optString("conv", "");
            if (!conv.isEmpty()) next.add(conv);
          }
        }
        synchronized (muted) {
          muted.clear();
          muted.addAll(next);
        }
      }
    } catch (Throwable ignored) {
    }
    return true;
  }

  private void fetchPrefs(String cookie) {
    try {
      String pr = httpGet(baseUrl() + "/chat/prefs", cookie);
      if (pr == null) return;
      JSONArray arr = new JSONArray(pr);
      java.util.Set<String> next = new java.util.HashSet<>();
      for (int i = 0; i < arr.length(); i++) {
        JSONObject p = arr.optJSONObject(i);
        if (p != null && p.optBoolean("muted", false)) {
          String conv = p.optString("conv", "");
          if (!conv.isEmpty()) next.add(conv);
        }
      }
      synchronized (muted) {
        muted.clear();
        muted.addAll(next);
      }
    } catch (Throwable ignored) {
    }
  }

  private boolean isMuted(String conv) {
    synchronized (muted) {
      return muted.contains(conv);
    }
  }

  private void showMissedCall(String from, String name, boolean video) {
    if (from == null || from.isEmpty()) return;
    if (name == null || name.isEmpty()) name = displayName(from);
    int id = ID_MISSED_BASE + (from.hashCode() & 0x3FF);
    PendingIntent pi = openAppIntent(id, from, name, false);
    Notification.Builder b = baseBuilder(CH_MISSED)
        .setSmallIcon(R.drawable.ic_stat_chat)
        .setContentTitle("مكالمة فائتة")
        .setContentText(name + (video ? " · مكالمة فيديو" : " · مكالمة صوتية"))
        .setStyle(new Notification.BigTextStyle().bigText(name + (video ? " — مكالمة فيديو فائتة" : " — مكالمة صوتية فائتة")))
        .setAutoCancel(true)
        .setContentIntent(pi)
        .setCategory(Notification.CATEGORY_MISSED_CALL)
        .setShowWhen(true)
        .setWhen(System.currentTimeMillis());
    if (Build.VERSION.SDK_INT < 26) {
      b.setPriority(Notification.PRIORITY_HIGH);
      b.setDefaults(Notification.DEFAULT_SOUND | Notification.DEFAULT_VIBRATE);
    }
    try {
      nm.notify(id, b.build());
    } catch (Throwable ignored) {
    }
  }

  private void refreshPrefsAsync() {
    Thread t = new Thread(() -> {
      try {
        String cookie = getCookie();
        if (cookie != null && cookie.contains("sid=")) fetchPrefs(cookie);
      } catch (Throwable ignored) {
      }
    }, "chatly-prefs");
    t.setDaemon(true);
    t.start();
  }

  private void handlePush(String text) {
    try {
      JSONObject m = new JSONObject(text);
      String type = m.optString("type", "");
      if ("call".equals(type)) {
        handleCall(m);
        return;
      }
      if ("call-missed".equals(type)) {
        String from = m.optString("from", "");
        String name = m.optString("name", "");
        boolean video = m.optBoolean("video", false);
        boolean wasRinging;
        synchronized (LOCK) {
          wasRinging = pendingCall != null && from.equals(pendingCall.optString("from", ""));
        }
        if (wasRinging) {
          clearPending();
          main.post(this::stopRingingAndCancelCall);
        }
        if (!visible) main.post(() -> showMissedCall(from, name, video));
        return;
      }
      if ("prefs".equals(type)) {
        refreshPrefsAsync();
        return;
      }
      if (!m.has("sender")) return;
      String sender = m.optString("sender", "");
      if (sender.isEmpty() || sender.equals(myUsername)) return;
      if (visible) return; // التطبيق مفتوح أمام المستخدم
      String gid = m.optString("group", "");
      if ("null".equals(gid)) gid = "";
      String conv = gid.isEmpty() ? sender : "g:" + gid;
      if (isMuted(conv)) return;
      showMessageNotification(m, sender);
    } catch (Throwable ignored) {
    }
  }

  private void loop() {
    int failures = 0;
    while (running) {
      wakeFlag = false;
      MiniWs ws = null;
      final boolean[] opened = { false };
      try {
        String cookie = getCookie();
        if (cookie == null || !cookie.contains("sid=")) {
          updateStatus("افتح التطبيق وسجّل الدخول لتفعيل الإشعارات");
          idle(4000);
          continue;
        }
        if (!fetchSessionAndData(cookie)) {
          updateStatus("افتح التطبيق وسجّل الدخول لتفعيل الإشعارات");
          idle(8000);
          continue;
        }
        if (wakeFlag || !running) continue;
        String host = new URL(baseUrl()).getHost();
        int port = new URL(baseUrl()).getPort();
        if (port <= 0) port = new URL(baseUrl()).getDefaultPort();
        ws = new MiniWs(host, port, "/ws", cookie, new MiniWs.Listener() {
          @Override
          public void onOpen() {
            opened[0] = true;
            updateStatus("متصل — الإشعارات والمكالمات مفعّلة");
          }

          @Override
          public void onText(String msg) {
            handlePush(msg);
          }

          @Override
          public void onClosed(Throwable reason) {
            if (running) updateStatus("جارٍ إعادة الاتصال…");
          }
        });
        currentWs = ws;
        ws.run();
      } catch (Throwable ignored) {
      } finally {
        currentWs = null;
        if (ws != null) ws.close();
      }
      if (!running) break;
      if (opened[0]) failures = 0;
      else failures = Math.min(failures + 1, 4);
      long wait = opened[0] ? 1000L : Math.min(12000L, 1500L * (1L << failures));
      if (wakeFlag) wait = 200L;
      idle(wait);
    }
  }

  private void idle(long ms) {
    long end = System.currentTimeMillis() + ms;
    while (running && System.currentTimeMillis() < end) {
      if (wakeFlag) break;
      try {
        Thread.sleep(Math.min(200L, Math.max(1L, end - System.currentTimeMillis())));
      } catch (InterruptedException e) {
        break;
      }
    }
  }

  private void wake() {
    wakeFlag = true;
    MiniWs w = currentWs;
    if (w != null) w.close();
  }

  private void registerNetwork() {
    try {
      cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
      if (cm == null) return;
      netCallback = new ConnectivityManager.NetworkCallback() {
        @Override
        public void onAvailable(Network network) {
          wake();
        }
      };
      cm.registerDefaultNetworkCallback(netCallback);
    } catch (Throwable ignored) {
    }
  }
}
