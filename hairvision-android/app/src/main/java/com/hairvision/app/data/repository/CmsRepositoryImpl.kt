package com.hairvision.app.data.repository

import com.hairvision.app.data.preferences.SettingsDataStore
import com.hairvision.app.data.remote.api.HairVisionApi
import com.hairvision.app.data.remote.dto.BannerDto
import com.hairvision.app.data.remote.dto.RemoteConfigDto
import com.hairvision.app.domain.model.Banner
import com.hairvision.app.domain.model.RemoteConfig
import com.hairvision.app.domain.repository.CmsRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Remote configuration from the admin dashboard's CMS. Content and feature
 * toggles arrive over the wire — publishing in the dashboard changes the app
 * without a Play release. (Native-only things like new permissions still need an APK.)
 */
@Singleton
class CmsRepositoryImpl @Inject constructor(
    private val api: HairVisionApi,
    private val settings: SettingsDataStore
) : CmsRepository {

    override fun remoteConfig(): Flow<RemoteConfig> = settings.languageFlow.map { _ ->
        lastConfig ?: RemoteConfig(appName = "HairVision", heroTitle = "", heroSubtitle = "", banners = emptyList(),
            sectionOrder = DEFAULT_SECTIONS, maintenanceMode = false, maintenanceMessage = null,
            minSupportedVersion = "1.0.0", forceUpdate = false, supportEmail = null, termsUrl = null, privacyUrl = null)
    }

    override suspend fun refreshRemoteConfig(): Result<Unit> = runCatching {
        lastConfig = api.remoteConfig().toDomain()
    }

    override suspend fun banners(): List<Banner> = lastConfig?.banners ?: emptyList()

    private fun RemoteConfigDto.toDomain() = RemoteConfig(
        appName = appName ?: "HairVision",
        heroTitle = heroTitle ?: "",
        heroSubtitle = heroSubtitle ?: "",
        banners = banners.map { it.toDomain() },
        sectionOrder = sectionOrder.ifEmpty { DEFAULT_SECTIONS },
        maintenanceMode = maintenanceMode,
        maintenanceMessage = maintenanceMessage,
        minSupportedVersion = minSupportedVersion ?: "1.0.0",
        forceUpdate = forceUpdate,
        supportEmail = supportEmail,
        termsUrl = termsUrl,
        privacyUrl = privacyUrl
    )

    private fun BannerDto.toDomain() = Banner(
        id = id, title = title, subtitle = subtitle, ctaLabel = ctaLabel,
        targetRoute = targetRoute, imageUrl = imageUrl, gradientCss = gradientCss
    )

    companion object {
        val DEFAULT_SECTIONS = listOf("hero", "banners", "trending", "recommended", "men", "women", "colors", "recent", "favorites", "cta")
        @Volatile private var lastConfig: RemoteConfig? = null
    }
}
