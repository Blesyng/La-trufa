package com.example.la_trufa.data

import android.content.Context
import android.content.SharedPreferences
import com.example.la_trufa.model.*
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory

class LocalDataManager(context: Context) {
    private val prefs: SharedPreferences = context.getSharedPreferences("LaTrufaPrefs", Context.MODE_PRIVATE)
    private val gson = Gson()

    private val retrofit = Retrofit.Builder()
        .baseUrl("https://la-doces.andersonfsantos.com/")
        .addConverterFactory(GsonConverterFactory.create())
        .build()

    private val apiService = retrofit.create(ApiService::class.java)

    suspend fun syncFromServer(): Boolean {
        return try {
            val response = apiService.syncAllData()
            if (response.isSuccessful) {
                val data = response.body() ?: return false
                
                // Salva o que veio do servidor localmente
                if (data.containsKey("recipes")) {
                    val recipesJson = gson.toJson(data["recipes"])
                    prefs.edit().putString("recipes", recipesJson).apply()
                }
                if (data.containsKey("orders")) {
                    val ordersJson = gson.toJson(data["orders"])
                    prefs.edit().putString("orders", ordersJson).apply()
                }
                if (data.containsKey("expenses")) {
                    val expensesJson = gson.toJson(data["expenses"])
                    prefs.edit().putString("expenses", expensesJson).apply()
                }
                true
            } else {
                false
            }
        } catch (e: Exception) {
            e.printStackTrace()
            false
        }
    }

    suspend fun pushToServer(key: String): Boolean {
        val dataToPush = when(key) {
            "recipes" -> getRecipes()
            "orders" -> getOrders()
            "expenses" -> getExpenses()
            else -> return false
        }
        
        return try {
            val response = apiService.saveData(key, dataToPush)
            response.isSuccessful
        } catch (e: Exception) {
            e.printStackTrace()
            false
        }
    }

    fun saveRecipes(recipes: Map<String, Recipe>) {
        val json = gson.toJson(recipes)
        prefs.edit().putString("recipes", json).apply()
    }

    fun getRecipes(): Map<String, Recipe> {
        val json = prefs.getString("recipes", null) ?: return emptyMap()
        val type = object : TypeToken<Map<String, Recipe>>() {}.type
        return gson.fromJson(json, type)
    }

    fun saveOrders(orders: List<Order>) {
        val json = gson.toJson(orders)
        prefs.edit().putString("orders", json).apply()
    }

    fun getOrders(): List<Order> {
        val json = prefs.getString("orders", null) ?: return emptyList()
        val type = object : TypeToken<List<Order>>() {}.type
        return gson.fromJson(json, type)
    }

    fun saveExpenses(expenses: List<ExtraExpense>) {
        val json = gson.toJson(expenses)
        prefs.edit().putString("expenses", json).apply()
    }

    fun getExpenses(): List<ExtraExpense> {
        val json = prefs.getString("expenses", null) ?: return emptyList()
        val type = object : TypeToken<List<ExtraExpense>>() {}.type
        return gson.fromJson(json, type)
    }

    fun saveConfig(key: String, value: String) {
        prefs.edit().putString(key, value).apply()
    }

    fun getConfig(key: String): String? {
        return prefs.getString(key, null)
    }

    fun exportAllData(): String {
        val data = BackupData(
            recipes = getRecipes(),
            orders = getOrders(),
            expenses = getExpenses()
        )
        return gson.toJson(data)
    }

    fun importAllData(json: String) {
        try {
            val data = gson.fromJson(json, BackupData::class.java)
            saveRecipes(data.recipes)
            saveOrders(data.orders)
            saveExpenses(data.expenses)
        } catch (e: Exception) {
            e.printStackTrace()
        }
    }
}
