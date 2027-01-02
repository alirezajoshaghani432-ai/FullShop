package com.hairvision.app.di

import javax.inject.Qualifier

/** Marks the plain (un-authenticated) OkHttpClient used by the token refresh loop. */
@Qualifier
@Retention(AnnotationRetention.RUNTIME)
annotation class RawClient
