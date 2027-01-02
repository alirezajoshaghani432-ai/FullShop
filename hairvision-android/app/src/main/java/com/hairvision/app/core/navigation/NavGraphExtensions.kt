package com.hairvision.app.core.navigation

import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.composable
import androidx.navigation.navArgument
import com.hairvision.app.ui.auth.ForgotPasswordScreen
import com.hairvision.app.ui.auth.LoginScreen
import com.hairvision.app.ui.auth.RegisterScreen
import com.hairvision.app.ui.compare.CompareScreen
import com.hairvision.app.ui.creations.CreationsScreen
import com.hairvision.app.ui.explore.ExploreScreen
import com.hairvision.app.ui.home.HomeScreen
import com.hairvision.app.ui.onboarding.OnboardingScreen
import com.hairvision.app.ui.profile.ProfileScreen
import com.hairvision.app.ui.splash.SplashScreen
import com.hairvision.app.ui.studio.StudioScreen
import com.hairvision.app.ui.subscription.SubscriptionScreen

/**
 * Central wiring of every screen into the NavHost — one file so the full
 * navigation map is reviewable at a glance.
 */

fun NavGraphBuilder.splashScreen(nav: NavHostController) {
    composable(Routes.SPLASH) {
        // Session + onboarding flags are read from DataStore at boot; the simple
        // Phase 1 default routes new installs through onboarding.
        SplashScreen(nav, onboardingSeen = false, hasSession = false)
    }
}

fun NavGraphBuilder.onboardingScreen(nav: NavHostController) {
    composable(Routes.ONBOARDING) {
        OnboardingScreen(nav, onSeen = { /* Phase 1: DataStore flag via settings.markOnboardingSeen() */ })
    }
}

fun NavGraphBuilder.authGraph(nav: NavHostController) {
    composable(Routes.LOGIN) { LoginScreen(nav) }
    composable(Routes.REGISTER) { RegisterScreen(nav) }
    composable(Routes.FORGOT) { ForgotPasswordScreen() }
}

fun NavGraphBuilder.homeScreen(nav: NavHostController) {
    composable(Routes.HOME) { HomeScreen(nav) }
}

fun NavGraphBuilder.exploreGraph(nav: NavHostController) {
    composable(Routes.EXPLORE) { ExploreScreen(nav) }
}

fun NavGraphBuilder.studioGraph(nav: NavHostController) {
    composable(Routes.STUDIO) { StudioScreen(nav) }
}

fun NavGraphBuilder.compareScreen(nav: NavHostController) {
    composable(
        Routes.STUDIO_COMPARE,
        arguments = listOf(navArgument("jobId") { type = NavType.StringType })
    ) { CompareScreen(nav) }
}

fun NavGraphBuilder.creationsScreen(nav: NavHostController) {
    composable(Routes.CREATIONS) { CreationsScreen(nav) }
}

fun NavGraphBuilder.templatesScreen(nav: NavHostController) {
    composable(Routes.TEMPLATES) { com.hairvision.app.ui.editor.TemplatesScreen(nav) }
}

fun NavGraphBuilder.editorScreen(nav: NavHostController) {
    composable(
        Routes.EDITOR,
        arguments = listOf(navArgument("projectId") { type = NavType.StringType })
    ) { backStackEntry ->
        com.hairvision.app.ui.editor.EditorScreen(
            nav,
            projectId = backStackEntry.arguments?.getString("projectId") ?: "new"
        )
    }
}

fun NavGraphBuilder.projectsScreen(nav: NavHostController) {
    composable(Routes.PROJECTS) { com.hairvision.app.ui.projects.ProjectsScreen(nav) }
}

fun NavGraphBuilder.profileScreen(nav: NavHostController) {
    composable(Routes.PROFILE) { ProfileScreen(nav) }
}

fun NavGraphBuilder.subscriptionScreen(nav: NavHostController) {
    composable(Routes.SUBSCRIPTION) { SubscriptionScreen(nav) }
}
