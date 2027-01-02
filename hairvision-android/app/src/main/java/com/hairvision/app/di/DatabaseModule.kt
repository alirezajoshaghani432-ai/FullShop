package com.hairvision.app.di

import android.content.Context
import androidx.room.Room
import com.hairvision.app.data.local.FavoriteDao
import com.hairvision.app.data.local.GenerationDao
import com.hairvision.app.data.local.HairstyleDao
import com.hairvision.app.data.local.EditorProjectDao
import com.hairvision.app.data.local.HvDatabase
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object DatabaseModule {

    @Provides
    @Singleton
    fun provideDatabase(@ApplicationContext context: Context): HvDatabase =
        Room.databaseBuilder(context, HvDatabase::class.java, "hairvision.db")
            .addMigrations(HvDatabase.MIGRATION_1_2)
            .fallbackToDestructiveMigration() // Phase 1: schema evolves with the app
            .build()

    @Provides fun hairstyleDao(db: HvDatabase): HairstyleDao = db.hairstyleDao()
    @Provides fun generationDao(db: HvDatabase): GenerationDao = db.generationDao()
    @Provides fun favoriteDao(db: HvDatabase): FavoriteDao = db.favoriteDao()

    @Provides fun editorProjectDao(db: HvDatabase): EditorProjectDao = db.editorProjectDao()
}
