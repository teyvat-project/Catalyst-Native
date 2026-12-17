package com.natsuneko.catalyst.restorecredential

import android.app.KeyguardManager
import android.content.Context
import android.os.Build
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CreateRestoreCredentialRequest
import androidx.credentials.CreateRestoreCredentialResponse
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetRestoreCredentialOption
import androidx.credentials.RestoreCredential
import androidx.credentials.exceptions.NoCredentialException
import androidx.credentials.exceptions.restorecredential.E2eeUnavailableException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Credential Manager の Restore Credentials を JS から呼び出すための薄いラッパー。
 * 端末に保存された鍵は、Google のクラウドバックアップ経由で新しい端末へ引き継がれ、
 * 再ログイン操作なしでセッションを復元するために使われる。
 */
class CatalystRestoreCredentialModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CatalystRestoreCredential")

    // Restore Credentials は API 28 以降でのみ利用できる
    Function("isAvailable") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.P }

    AsyncFunction("createAsync") Coroutine { requestJson: String ->
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      val credentialManager = CredentialManager.create(activity)

      // isCloudBackupEnabled = true で、クラウドバックアップ経由で新しい端末へ引き継がれる。
      // 画面ロック (PIN・パターン・パスワード) か Android のバックアップがオフの端末では
      // E2eeUnavailableException になるので、Google の推奨どおりクラウドなしで作り直す。
      // この鍵は機種変更時の端末間の直接転送でだけ引き継がれる
      var cloudBackup = true
      val response =
        try {
          credentialManager.createCredential(activity, CreateRestoreCredentialRequest(requestJson, true))
        } catch (_: E2eeUnavailableException) {
          cloudBackup = false
          credentialManager.createCredential(activity, CreateRestoreCredentialRequest(requestJson, false))
        }

      // deviceSecure は、クラウドに保存できなかった理由 (画面ロックかバックアップか) を JS 側で見分けるために返す
      val keyguard = activity.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
      mapOf(
        "responseJson" to (response as CreateRestoreCredentialResponse).responseJson,
        "cloudBackup" to cloudBackup,
        "deviceSecure" to (keyguard?.isDeviceSecure ?: true)
      )
    }

    AsyncFunction("getAsync") Coroutine { requestJson: String ->
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      val credentialManager = CredentialManager.create(activity)

      try {
        val response =
          credentialManager.getCredential(
            activity,
            GetCredentialRequest(listOf(GetRestoreCredentialOption(requestJson)))
          )
        (response.credential as RestoreCredential).authenticationResponseJson
      } catch (_: NoCredentialException) {
        // 鍵がないのは異常ではないので、例外にせず null で JS 側へ伝える
        null
      }
    }

    AsyncFunction("clearAsync") Coroutine { ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      CredentialManager.create(context)
        .clearCredentialState(
          ClearCredentialStateRequest(ClearCredentialStateRequest.TYPE_CLEAR_RESTORE_CREDENTIAL)
        )
    }
  }
}
