package com.chatly.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** يعيد تشغيل خدمة الإشعارات بعد إقلاع الهاتف أو تحديث التطبيق. */
public class BootReceiver extends BroadcastReceiver {
  @Override
  public void onReceive(Context context, Intent intent) {
    try {
      ChatlyService.start(context.getApplicationContext());
    } catch (Throwable ignored) {
    }
  }
}
