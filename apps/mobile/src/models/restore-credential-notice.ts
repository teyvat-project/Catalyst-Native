import * as Sentry from "@sentry/react-native";
import * as SecureStore from "expo-secure-store";
import { Alert, Linking } from "react-native";

/** 鍵をクラウドに保存できなかった理由 */
export type CloudBackupUnavailableReason = "screen-lock" | "backup";

/** 案内を出した理由の記録。同じ理由では一度しか出さない */
const NOTICE_KEY = "restore_credential_notice";

const NOTICES: Record<CloudBackupUnavailableReason, { message: string; intent: string }> = {
  "screen-lock": {
    message:
      "この端末は画面ロックが設定されていないため、Catalyst のログイン情報を Google のバックアップに保存できませんでした。\n\n画面ロック (PIN・パターン・パスワード) を設定すると、機種変更のあとも自動でログインできるようになります。",
    intent: "android.settings.SECURITY_SETTINGS",
  },
  backup: {
    message:
      "この端末は Google のバックアップがオフになっているため、Catalyst のログイン情報をバックアップに保存できませんでした。\n\n端末の設定の「Google」→「バックアップ」でバックアップをオンにすると、機種変更のあとも自動でログインできるようになります。",
    intent: "android.settings.SETTINGS",
  },
};

const openSettings = (intent: string) => {
  Linking.sendIntent(intent).catch(() => Linking.openSettings());
};

/**
 * 鍵をクラウドに保存できなかったことを、理由ごとに一度だけ案内する。
 * 起動のたびに出すと邪魔なので、同じ理由で出したことがあれば何もしない
 */
export const notifyCloudBackupUnavailable = async (reason: CloudBackupUnavailableReason): Promise<void> => {
  try {
    if ((await SecureStore.getItemAsync(NOTICE_KEY)) === reason) return;
    await SecureStore.setItemAsync(NOTICE_KEY, reason);
  } catch {
    // 記録を読み書きできないときは、毎回出すよりは出さない側に倒す
    return;
  }

  // 端末の設定が原因でアプリの不具合ではないので、エラーではなく件数を見るための info として一度だけ送る
  Sentry.captureMessage("Restore Credentials: cloud backup unavailable", {
    level: "info",
    tags: { restore_credential_cloud_unavailable: reason },
  });

  Alert.alert("機種変更時の自動ログインについて", NOTICES[reason].message, [
    { text: "あとで", style: "cancel" },
    { text: "設定を開く", onPress: () => openSettings(NOTICES[reason].intent) },
  ]);
};

/** クラウドに保存できたら記録を消し、また使えなくなったときに改めて案内できるようにする */
export const clearCloudBackupNotice = async (): Promise<void> => {
  await SecureStore.deleteItemAsync(NOTICE_KEY).catch(() => {});
};
