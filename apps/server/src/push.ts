import webpush, { type PushSubscription } from "web-push";
export function subscription(x: unknown): PushSubscription {
  if (!x || typeof x !== "object") throw Error("push");
  const s = x as PushSubscription;
  const url = new URL(s.endpoint);
  const allowed = [
    "web.push.apple.com",
    "fcm.googleapis.com",
    "updates.push.services.mozilla.com",
    "wns.windows.com",
    "notify.windows.com",
  ];
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    !allowed.some((d) => url.hostname === d || url.hostname.endsWith("." + d)) ||
    typeof s.keys?.auth !== "string" ||
    typeof s.keys?.p256dh !== "string" ||
    Buffer.from(s.keys.auth, "base64url").length !== 16 ||
    Buffer.from(s.keys.p256dh, "base64url").length !== 65
  )
    throw Error("push");
  return { endpoint: url.href, keys: { auth: s.keys.auth, p256dh: s.keys.p256dh } };
}
export function notifier(subject: string, publicKey: string, privateKey: string) {
  webpush.setVapidDetails(subject, publicKey, privateKey);
  return async (
    sub: PushSubscription,
    lang: string,
    kind: "review" | "risk" | "health" | "missed" | "test" | "brief",
  ) => {
    const ko = {
      review: "야간 감시가 끝났어요. 어젯밤 알림이 필요했는지 알려 주세요.",
      risk: "감시 기준에 도달했어요. 앱에서 확인하세요.",
      health: "감시 상태가 바뀌었어요. 앱에서 확인하세요.",
      missed: "통화가 확인되지 않았어요. 앱을 확인하세요.",
      test: "테스트 알림이 도착했어요.",
      brief: "아침 브리핑이 도착했어요.",
    };
    const en = {
      review: "Your watch has ended. Was the interruption worth it?",
      risk: "Watch threshold reached. Check the app.",
      health: "Monitoring status changed. Check the app.",
      missed: "Unconfirmed call. Check the app.",
      test: "Push test received.",
      brief: "Your morning brief is ready.",
    };
    await webpush.sendNotification(subscription(sub), JSON.stringify({ body: (lang === "ko" ? ko : en)[kind] }), {
      TTL: 60,
      urgency: kind === "review" || kind === "brief" ? "normal" : "high",
      timeout: 5000,
    });
  };
}
