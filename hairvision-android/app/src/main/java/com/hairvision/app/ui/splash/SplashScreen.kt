package com.hairvision.app.ui.splash

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.scale
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import com.hairvision.app.core.navigation.Routes
import kotlinx.coroutines.delay

/**
 * Branded splash: logo fades/scales in, then routes based on onboarding + session state.
 */
@Composable
fun SplashScreen(nav: NavHostController, onboardingSeen: Boolean, hasSession: Boolean) {
    val alpha by animateFloatAsState(1f, tween(durationMillis = 600), label = "splashAlpha")
    val scale by animateFloatAsState(1f, tween(durationMillis = 600), label = "splashScale")

    LaunchedEffect(Unit) {
        delay(900)
        val target = when {
            !onboardingSeen -> Routes.ONBOARDING
            hasSession -> Routes.HOME
            else -> Routes.LOGIN
        }
        nav.navigate(target) { popUpTo(Routes.SPLASH) { inclusive = true } }
    }

    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Icon(
            imageVector = Icons.Filled.AutoAwesome,
            contentDescription = null,
            modifier = Modifier.size(84.dp).alpha(alpha).scale(scale),
            tint = MaterialTheme.colorScheme.primary
        )
    }
}
