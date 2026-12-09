package org.sailyachtresearch.sailinsight

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.ReactNativeHost
import com.facebook.react.ReactPackage
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.facebook.react.defaults.DefaultReactNativeHost
import io.branch.rnbranch.RNBranchModule
import com.facebook.react.modules.network.NetworkingModule

class MainApplication : Application(), ReactApplication {

  override val reactNativeHost: ReactNativeHost =
    object : DefaultReactNativeHost(this) {
      override fun getPackages(): List<ReactPackage> = PackageList(this).packages
      override fun getJSMainModuleName(): String = "index"
      override fun getUseDeveloperSupport(): Boolean = BuildConfig.DEBUG
      override val isNewArchEnabled: Boolean = BuildConfig.IS_NEW_ARCHITECTURE_ENABLED
      override val isHermesEnabled: Boolean = BuildConfig.IS_HERMES_ENABLED
    }

  override val reactHost: ReactHost
    get() = getDefaultReactHost(applicationContext, reactNativeHost)

  override fun onCreate() {
    super.onCreate()
    if (BuildConfig.DEBUG && BuildConfig.SAIL_E2E) {
      // RN Android fetch does not enforce JS Request.redirect; prevent handing
      // credentials to a different host if the disposable server redirects.
      NetworkingModule.setCustomClientBuilder { builder ->
        builder.followRedirects(false).followSslRedirects(false)
      }
    }
    loadReactNative(this)

    RNBranchModule.getAutoInstance(this)
    RNBranchModule.enableLogging()
  }
}
