import * as Sentry from "@sentry/react-native";
import * as SecureStore from "expo-secure-store";
import { Alert, Linking } from "react-native";
import { clearCloudBackupNotice, notifyCloudBackupUnavailable } from "./restore-credential-notice";

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));
jest.mock("@sentry/react-native", () => ({
  captureMessage: jest.fn(),
}));

const NOTICE_KEY = "restore_credential_notice";

const mockedGetItem = SecureStore.getItemAsync as jest.Mock;
const mockedSetItem = SecureStore.setItemAsync as jest.Mock;
const mockedDeleteItem = SecureStore.deleteItemAsync as jest.Mock;
const mockedCaptureMessage = Sentry.captureMessage as jest.Mock;

let alertSpy: jest.SpyInstance;
let sendIntentSpy: jest.SpyInstance;
let openSettingsSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockedGetItem.mockResolvedValue(null);
  mockedSetItem.mockResolvedValue(undefined);
  mockedDeleteItem.mockResolvedValue(undefined);
  alertSpy = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  sendIntentSpy = jest.spyOn(Linking, "sendIntent").mockResolvedValue(undefined);
  openSettingsSpy = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

/** Alert のボタンを押したことにする */
const press = (label: string) => {
  const buttons = alertSpy.mock.calls[0][2] as { text: string; onPress?: () => void }[];
  buttons.find((b) => b.text === label)?.onPress?.();
};

describe("notifyCloudBackupUnavailable", () => {
  it("画面ロックがない端末には、画面ロックの案内を出し、設定を開くとセキュリティ設定を開く", async () => {
    await notifyCloudBackupUnavailable("screen-lock");

    expect(mockedSetItem).toHaveBeenCalledWith(NOTICE_KEY, "screen-lock");
    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy.mock.calls[0][1]).toContain("画面ロック");

    press("設定を開く");
    expect(sendIntentSpy).toHaveBeenCalledWith("android.settings.SECURITY_SETTINGS");
  });

  it("バックアップがオフの端末には、バックアップの案内を出し、設定を開くと端末の設定を開く", async () => {
    await notifyCloudBackupUnavailable("backup");

    expect(alertSpy.mock.calls[0][1]).toContain("バックアップ");
    expect(alertSpy.mock.calls[0][1]).not.toContain("画面ロック");

    press("設定を開く");
    expect(sendIntentSpy).toHaveBeenCalledWith("android.settings.SETTINGS");
  });

  it("設定の画面を開けなければ、アプリの設定を開く", async () => {
    sendIntentSpy.mockRejectedValue(new Error("No Activity found"));

    await notifyCloudBackupUnavailable("screen-lock");
    press("設定を開く");
    await new Promise(process.nextTick);

    expect(openSettingsSpy).toHaveBeenCalledTimes(1);
  });

  it("Sentry にはエラーではなく info で一度だけ送る", async () => {
    await notifyCloudBackupUnavailable("backup");

    expect(mockedCaptureMessage).toHaveBeenCalledWith("Restore Credentials: cloud backup unavailable", {
      level: "info",
      tags: { restore_credential_cloud_unavailable: "backup" },
    });
  });

  it("同じ理由で案内したことがあれば、何も出さない", async () => {
    mockedGetItem.mockResolvedValue("screen-lock");

    await notifyCloudBackupUnavailable("screen-lock");

    expect(alertSpy).not.toHaveBeenCalled();
    expect(mockedCaptureMessage).not.toHaveBeenCalled();
    expect(mockedSetItem).not.toHaveBeenCalled();
  });

  it("理由が変われば (画面ロックを設定したがバックアップはオフなど)、新しい理由で案内する", async () => {
    mockedGetItem.mockResolvedValue("screen-lock");

    await notifyCloudBackupUnavailable("backup");

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(mockedSetItem).toHaveBeenCalledWith(NOTICE_KEY, "backup");
  });

  it("記録を読み書きできなければ、案内を出さない (毎回出さないように)", async () => {
    mockedSetItem.mockRejectedValue(new Error("keystore"));

    await expect(notifyCloudBackupUnavailable("backup")).resolves.toBeUndefined();

    expect(alertSpy).not.toHaveBeenCalled();
  });
});

describe("clearCloudBackupNotice", () => {
  it("記録を消す。失敗しても例外を投げない", async () => {
    mockedDeleteItem.mockRejectedValue(new Error("keystore"));

    await expect(clearCloudBackupNotice()).resolves.toBeUndefined();

    expect(mockedDeleteItem).toHaveBeenCalledWith(NOTICE_KEY);
  });
});
