package com.hairvision.app.di

import com.hairvision.app.ai.AiTransformationEngine
import com.hairvision.app.ai.RealAiTransformationEngine
import com.hairvision.app.data.repository.AuthRepositoryImpl
import com.hairvision.app.data.repository.CatalogRepositoryImpl
import com.hairvision.app.data.repository.CmsRepositoryImpl
import com.hairvision.app.data.repository.GenerationRepositoryImpl
import com.hairvision.app.data.repository.SubscriptionRepositoryImpl
import com.hairvision.app.domain.repository.AuthRepository
import com.hairvision.app.domain.repository.CatalogRepository
import com.hairvision.app.domain.repository.CmsRepository
import com.hairvision.app.domain.repository.GenerationRepository
import com.hairvision.app.domain.repository.SubscriptionRepository
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
abstract class RepositoryModule {
    @Binds @Singleton abstract fun authRepository(impl: AuthRepositoryImpl): AuthRepository
    @Binds @Singleton abstract fun catalogRepository(impl: CatalogRepositoryImpl): CatalogRepository
    @Binds @Singleton abstract fun cmsRepository(impl: CmsRepositoryImpl): CmsRepository
    @Binds @Singleton abstract fun generationRepository(impl: GenerationRepositoryImpl): GenerationRepository
    @Binds @Singleton abstract fun subscriptionRepository(impl: SubscriptionRepositoryImpl): SubscriptionRepository
}

@Module
@InstallIn(SingletonComponent::class)
abstract class AiModule {
    /**
     * One swappable AI integration point: switching provider happens here (or on
     * the backend) — never in the UI layer. No mock engine ships in release.
     */
    @Binds @Singleton abstract fun aiEngine(impl: RealAiTransformationEngine): AiTransformationEngine
}
