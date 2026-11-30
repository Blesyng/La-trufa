package com.example.la_trufa.data

import com.example.la_trufa.model.*
import retrofit2.Response
import retrofit2.http.*

interface ApiService {
    @GET("api/app/sync")
    suspend fun syncAllData(): Response<Map<String, Any>>

    @POST("api/app/save/{key}")
    suspend fun saveData(
        @Path("key") key: String,
        @Body data: Any
    ): Response<Map<String, Any>>
}
