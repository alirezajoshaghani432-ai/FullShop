package com.hairvision.app.ui.onboarding

import androidx.annotation.DrawableRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import com.hairvision.app.R
import com.hairvision.app.core.designsystem.HvShapes
import com.hairvision.app.core.navigation.Routes
import com.hairvision.app.data.preferences.SettingsDataStore
import kotlinx.coroutines.launch

/** Four-page editorial onboarding: upload → explore → preview → save. */
@Composable
fun OnboardingScreen(nav: NavHostController, onSeen: suspend () -> Unit) {
    val pages = listOf(
        Page(R.drawable.ic_launcher_foreground, stringResource(R.string.onboarding_1_title), stringResource(R.string.onboarding_1_body)),
        Page(R.drawable.ic_launcher_foreground, stringResource(R.string.onboarding_2_title), stringResource(R.string.onboarding_2_body)),
        Page(R.drawable.ic_launcher_foreground, stringResource(R.string.onboarding_3_title), stringResource(R.string.onboarding_3_body)),
        Page(R.drawable.ic_launcher_foreground, stringResource(R.string.onboarding_4_title), stringResource(R.string.onboarding_4_body))
    )
    val pager = rememberPagerState(pageCount = { pages.size })
    val scope = rememberCoroutineScope()

    fun finish() {
        scope.launch {
            onSeen()
            nav.navigate(Routes.LOGIN) { popUpTo(Routes.ONBOARDING) { inclusive = true } }
        }
    }

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.End) {
            TextButton(onClick = { finish() }) { Text(stringResource(R.string.skip)) }
        }

        HorizontalPager(state = pager, modifier = Modifier.weight(1f)) { index ->
            val page = pages[index]
            Column(
                Modifier.fillMaxSize().padding(horizontal = 32.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center
            ) {
                Image(
                    painter = painterResource(page.imageRes),
                    contentDescription = null,
                    modifier = Modifier.fillMaxWidth().height(260.dp).clip(HvShapes.Card),
                    contentScale = ContentScale.Crop
                )
                Spacer(Modifier.height(36.dp))
                Text(page.title, style = MaterialTheme.typography.headlineMedium, textAlign = TextAlign.Center)
                Spacer(Modifier.height(12.dp))
                Text(
                    page.body,
                    style = MaterialTheme.typography.bodyLarge,
                    textAlign = TextAlign.Center,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
            repeat(pages.size) { i ->
                val active = pager.currentPage == i
                Box(
                    Modifier
                        .padding(4.dp)
                        .size(if (active) 10.dp else 7.dp)
                        .clip(CircleShape)
                        .background(if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceVariant)
                )
            }
        }

        Button(
            onClick = {
                if (pager.currentPage == pages.size - 1) finish()
                else scope.launch { pager.animateScrollToPage(pager.currentPage + 1) }
            },
            modifier = Modifier.fillMaxWidth().padding(24.dp)
        ) {
            Text(stringResource(if (pager.currentPage == pages.size - 1) R.string.get_started else R.string.next))
        }
    }
}

private data class Page(@DrawableRes val imageRes: Int, val title: String, val body: String)
