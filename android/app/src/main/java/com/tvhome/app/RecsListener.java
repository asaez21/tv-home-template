package com.tvhome.app;

import android.app.Notification;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Collects the "recommendation" notifications that streaming apps (Netflix, Tubi, ...)
 * post for the TV home screen: real titles, descriptions, posters and a link that
 * opens the title. Needs notification access, granted once with
 *   adb shell cmd notification allow_listener com.tvhome.app/com.tvhome.app.RecsListener
 */
public class RecsListener extends NotificationListenerService {

    static final Map<String, StatusBarNotification> RECS = new ConcurrentHashMap<>();
    static volatile boolean connected = false;

    static boolean isRecommendation(StatusBarNotification sbn) {
        Notification n = sbn.getNotification();
        return n != null && Notification.CATEGORY_RECOMMENDATION.equals(n.category);
    }

    static List<StatusBarNotification> current() {
        return new ArrayList<>(RECS.values());
    }

    @Override
    public void onListenerConnected() {
        connected = true;
        RECS.clear();
        StatusBarNotification[] all;
        try {
            all = getActiveNotifications();
        } catch (RuntimeException e) {
            // Right after an install or update Android can still be re-binding the listener and
            // refuse this call (SecurityException). New ones still arrive through onNotificationPosted.
            return;
        }
        if (all == null) return;
        for (StatusBarNotification sbn : all) {
            if (isRecommendation(sbn)) RECS.put(sbn.getKey(), sbn);
        }
    }

    @Override
    public void onListenerDisconnected() {
        connected = false;
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (isRecommendation(sbn)) RECS.put(sbn.getKey(), sbn);
    }

    @Override
    public void onNotificationRemoved(StatusBarNotification sbn) {
        RECS.remove(sbn.getKey());
    }
}
