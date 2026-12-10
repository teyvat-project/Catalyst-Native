import { requireOptionalNativeModule } from "expo";

export type CreateRestoreCredentialResult = {
  /** 登録結果 (RegistrationResponseJSON) の JSON 文字列 */
  responseJson: string;
  /**
   * 鍵をクラウドバックアップに保存できたか。
   * false なら端末が E2EE に対応していない (画面ロックかバックアップがオフ) ため、端末上だけに保存した
   */
  cloudBackup: boolean;
  /** 画面ロック (PIN・パターン・パスワード) が設定されているか */
  deviceSecure: boolean;
};

export type CatalystRestoreCredentialModule = {
  isAvailable(): boolean;
  createAsync(requestJson: string): Promise<CreateRestoreCredentialResult>;
  /** 認証結果 (AuthenticationResponseJSON) の JSON 文字列を返す。鍵がなければ null */
  getAsync(requestJson: string): Promise<string | null>;
  clearAsync(): Promise<void>;
};

/** modules/catalyst-restore-credential の Android 実装。iOS / Web ではネイティブ側が存在しないので null になる */
export const CatalystRestoreCredential =
  requireOptionalNativeModule<CatalystRestoreCredentialModule>("CatalystRestoreCredential");
