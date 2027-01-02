package com.hairvision.app.core.navigation

import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.PhotoLibrary
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.hairvision.app.R

/** Type-safe route table — no string routes scattered across screens. */
object Routes {
    const val SPLASH = "splash"
    const val ONBOARDING = "onboarding"
    const val LOGIN = "auth/login"
    const val REGISTER = "auth/register"
    const val FORGOT = "auth/forgot"
    const val HOME = "home"
    const val EXPLORE = "explore"
    const val STUDIO = "studio"
    const val STUDIO_COMPARE = "studio/compare/{jobId}"
    const val CREATIONS = "creations"
    const val PROJECTS = "projects"
    const val TEMPLATES = "templates"
    const val EDITOR = "editor/{projectId}"

    fun editor(projectId: String) = "editor/$projectId"
    const val PROFILE = "profile"
    const val SUBSCRIPTION = "subscription"

    fun compare(jobId: String) = "studio/compare/$jobId"
}

private data class BottomItem(val route: String, val labelRes: Int, val icon: ImageVector)

private val bottomItems = listOf(
    BottomItem(Routes.HOME, R.string.home, Icons.Filled.Home),
    BottomItem(Routes.EXPLORE, R.string.explore, Icons.Filled.Search),
    BottomItem(Routes.STUDIO, R.string.studio, Icons.Filled.AutoAwesome),
    BottomItem(Routes.PROJECTS, R.string.projects, Icons.Filled.PhotoLibrary),
    BottomItem(Routes.PROFILE, R.string.profile, Icons.Filled.Person)
)

@Composable
fun RootNavGraph() {
    val nav = rememberNavController()
    val backStack by nav.currentBackStackEntryAsState()
    val current = backStack?.destination?.route

    Scaffold(
        bottomBar = {
            if (current in bottomItems.map { it.route }) {
                NavigationBar {
                    bottomItems.forEach { item ->
                        NavigationBarItem(
                            selected = current == item.route,
                            onClick = { nav.goTo(item.route) },
                            icon = { Icon(item.icon, contentDescription = stringResource(item.labelRes)) },
                            label = { Text(stringResource(item.labelRes)) }
                        )
                    }
                }
            }
        }
    ) { padding ->
        NavHost(nav, startDestination = Routes.SPLASH, modifier = Modifier.padding(padding)) {
            splashScreen(nav)
            onboardingScreen(nav)
            authGraph(nav)
            homeScreen(nav)
            exploreGraph(nav)
            studioGraph(nav)
            compareScreen(nav)
            projectsScreen(nav)
            templatesScreen(nav)
            editorScreen(nav)
            creationsScreen(nav)
            profileScreen(nav)
            subscriptionScreen(nav)
        }
    }
}

fun NavHostController.goTo(route: String) {
    navigate(route) {
        popUpTo(graph.findStartDestination().id) { saveState = true }
        launchSingleTop = true
        restoreState = true
    }
}
