package com.hairvision.app

import android.app.Application
import dagger.hilt.android.HiltAndroidApp

@HiltAndroidApp
class HairVisionApp : Application() {
    override fun onCreate() {
        super.onCreate()
        com.hairvision.app.ui.editor.AppContextHolder.init(this)
    }
}
