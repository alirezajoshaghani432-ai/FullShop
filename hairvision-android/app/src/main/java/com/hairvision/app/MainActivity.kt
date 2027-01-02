package com.hairvision.app

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.ComponentActivity
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.hairvision.app.core.designsystem.HairVisionTheme
import com.hairvision.app.core.navigation.RootNavGraph
import com.hairvision.app.data.preferences.SettingsDataStore
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject

/**
 * Single-activity host. Edge-to-edge, Material 3, dynamic theme + locale from DataStore.
 * Splash screen API covers the window until the first Compose frame is ready.
 */
@AndroidEntryPoint
class MainActivity : ComponentActivity() {

    @Inject lateinit var settings: SettingsDataStore

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            val theme by settings.themeFlow.collectAsStateWithLifecycle(initialValue = SettingsDataStore.Theme.SYSTEM)
            HairVisionTheme(darkTheme = theme == SettingsDataStore.Theme.DARK) {
                RootNavGraph()
            }
        }
    }
}
