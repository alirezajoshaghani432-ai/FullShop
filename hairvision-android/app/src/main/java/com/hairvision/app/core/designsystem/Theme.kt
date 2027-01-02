package com.hairvision.app.core.designsystem

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

/*
 * HairVision design system — brand palette (Master Prompt §3):
 * Deep Violet #6941C6 · Soft Lavender #B9A1F5 · Warm Pink #F2A6C7
 * Background #F8F7FC · Text #201B2C / #777386
 * Light + Dark themes, single source of truth for every screen.
 */
object HvColors {
    val Primary = Color(0xFF6941C6)
    val PrimaryDeep = Color(0xFF4A2E99)
    val Lavender = Color(0xFFB9A1F5)
    val Pink = Color(0xFFF2A6C7)
    val Gold = Color(0xFFB45309)
    val TextDark = Color(0xFF201B2C)
    val TextMuted = Color(0xFF777386)
    val BgLight = Color(0xFFF8F7FC)
    val SurfaceLight = Color(0xFFFFFFFF)
    val BgDark = Color(0xFF14121D)
    val SurfaceDark = Color(0xFF1E1B29)
    val Ok = Color(0xFF0F9D58)
    val Warn = Color(0xFFD97706)
    val Err = Color(0xFFDC2626)
}

private val LightScheme = lightColorScheme(
    primary = HvColors.Primary,
    onPrimary = Color.White,
    secondary = HvColors.Lavender,
    onSecondary = HvColors.TextDark,
    tertiary = HvColors.Pink,
    background = HvColors.BgLight,
    onBackground = HvColors.TextDark,
    surface = HvColors.SurfaceLight,
    onSurface = HvColors.TextDark,
    surfaceVariant = Color(0xFFEFEDF7),
    onSurfaceVariant = HvColors.TextMuted,
    outlineVariant = Color(0xFFE3E0EE),
    error = HvColors.Err
)

private val DarkScheme = darkColorScheme(
    primary = HvColors.Lavender,
    onPrimary = HvColors.TextDark,
    secondary = HvColors.Primary,
    onSecondary = Color.White,
    tertiary = HvColors.Pink,
    background = HvColors.BgDark,
    onBackground = Color(0xFFEFEDF8),
    surface = HvColors.SurfaceDark,
    onSurface = Color(0xFFEFEDF8),
    surfaceVariant = Color(0xFF2A2638),
    onSurfaceVariant = Color(0xFFA9A3BC),
    outlineVariant = Color(0xFF38334A),
    error = Color(0xFFF87171)
)

val HvTypography = Typography(
    displaySmall = TextStyle(fontSize = 32.sp, fontWeight = FontWeight.ExtraBold, lineHeight = 38.sp),
    headlineMedium = TextStyle(fontSize = 24.sp, fontWeight = FontWeight.Bold, lineHeight = 30.sp),
    titleLarge = TextStyle(fontSize = 19.sp, fontWeight = FontWeight.Bold, lineHeight = 25.sp),
    titleMedium = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.SemiBold, lineHeight = 22.sp),
    bodyLarge = TextStyle(fontSize = 15.sp, lineHeight = 22.sp),
    bodyMedium = TextStyle(fontSize = 13.5.sp, lineHeight = 20.sp),
    labelLarge = TextStyle(fontSize = 14.sp, fontWeight = FontWeight.Bold),
    labelMedium = TextStyle(fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
)

@Composable
fun HairVisionTheme(darkTheme: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkScheme else LightScheme,
        typography = HvTypography,
        content = content
    )
}
