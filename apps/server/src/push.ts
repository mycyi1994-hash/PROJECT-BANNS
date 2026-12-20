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
      review: "감시가 끝났어요. 어젯밤 알림이 필요했는지 한 번만 눌러 알려 주세요.",
      risk: "청산가까지 거리가 정하신 기준 안으로 들어왔어요. 앱을 열어 확인해 주세요.",
      health: "감시 상태가 바뀌었어요. 계좌를 제대로 읽고 있는지 앱에서 확인해 주세요.",
      missed: "전화를 받지 못하셨어요. 앱에서 지금 상태를 확인해 주세요.",
      test: "알림이 잘 와요. 밤에도 이렇게 알려 드릴게요.",
      brief: "아침 브리핑이 도착했어요.",
    };
    const en = {
      review: "Your watch has ended. One tap: was last night's alert needed?",
      risk: "Your position came inside your distance-to-liquidation limit. Open the app to check.",
      health: "Your watch status changed. Open the app to check it can still read your account.",
      missed: "You missed the call. Open the app to see where things stand.",
      test: "Notifications work. This is how I will reach you at night.",
      brief: "Your morning brief is ready.",
    };
    await webpush.sendNotification(subscription(sub), JSON.stringify({ body: (lang === "ko" ? ko : en)[kind] }), {
      TTL: 60,
      urgency: kind === "review" || kind === "brief" ? "normal" : "high",
      timeout: 5000,
    });
  };
}
