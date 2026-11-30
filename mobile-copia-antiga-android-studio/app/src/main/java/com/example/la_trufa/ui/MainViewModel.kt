package com.example.la_trufa.ui

import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.la_trufa.data.LocalDataManager
import com.example.la_trufa.model.*
import kotlinx.coroutines.launch

class MainViewModel(private val dataManager: LocalDataManager) : ViewModel() {

    private val _recipes = MutableLiveData<Map<String, Recipe>>()
    val recipes: LiveData<Map<String, Recipe>> = _recipes

    private val _orders = MutableLiveData<List<Order>>()
    val orders: LiveData<List<Order>> = _orders

    private val _expenses = MutableLiveData<List<ExtraExpense>>()
    val expenses: LiveData<List<ExtraExpense>> = _expenses

    init {
        loadDataAndSync()
    }

    private fun loadDataAndSync() {
        // Carrega local primeiro para ser rápido
        _recipes.value = dataManager.getRecipes()
        _orders.value = dataManager.getOrders()
        _expenses.value = dataManager.getExpenses()

        // Sincroniza com o servidor em segundo plano
        viewModelScope.launch {
            if (dataManager.syncFromServer()) {
                reloadData() // Atualiza a tela se vier algo novo
            }
        }
    }

    // --- Calculation Logic ---

    fun calculateIngredientCost(
        price: Double,
        weight: Double,
        unit: String,
        used: Double,
        unitUsed: String
    ): Double {
        val weightBase = convertToBaseUnit(weight, unit)
        val usedBase = convertToBaseUnit(used, unitUsed)
        return if (weightBase > 0) (price / weightBase) * usedBase else 0.0
    }

    private fun convertToBaseUnit(value: Double, unit: String): Double {
        return when (unit.lowercase()) {
            "kg", "l" -> value * 1000
            else -> value
        }
    }

    fun calculatePricing(
        ingredients: List<Ingredient>,
        hoursWorked: Double,
        hourValue: Double,
        yield: Int,
        profitMargin: Double
    ): PricingResult {
        val totalIngredientsCost = ingredients.sumOf { it.realCost }
        val laborCost = hoursWorked * hourValue
        val partialCost = totalIngredientsCost + laborCost
        val fixedCosts = partialCost * 0.10
        val totalProductionCost = partialCost + fixedCosts
        
        val unitCost = if (yield > 0) totalProductionCost / yield else 0.0
        val suggestedPrice = if (yield > 0) unitCost * (1 + (profitMargin / 100)) else 0.0

        return PricingResult(
            totalIngredientsCost,
            laborCost,
            fixedCosts,
            totalProductionCost,
            unitCost,
            suggestedPrice
        )
    }

    data class PricingResult(
        val totalIngredientsCost: Double,
        val laborCost: Double,
        val fixedCosts: Double,
        val totalProductionCost: Double,
        val unitCost: Double,
        val suggestedPrice: Double
    )

    // --- Data Management ---

    fun saveRecipe(recipe: Recipe) {
        val currentRecipes = _recipes.value?.toMutableMap() ?: mutableMapOf()
        currentRecipes[recipe.name] = recipe
        _recipes.value = currentRecipes
        dataManager.saveRecipes(currentRecipes)
        syncToServer("recipes")
    }

    fun deleteRecipe(recipeName: String) {
        val currentRecipes = _recipes.value?.toMutableMap() ?: mutableMapOf()
        currentRecipes.remove(recipeName)
        _recipes.value = currentRecipes
        dataManager.saveRecipes(currentRecipes)
        syncToServer("recipes")
    }

    fun saveOrder(order: Order) {
        val currentOrders = _orders.value?.toMutableList() ?: mutableListOf()
        val index = currentOrders.indexOfFirst { it.id == order.id }
        if (index != -1) {
            currentOrders[index] = order
        } else {
            currentOrders.add(order)
        }
        _orders.value = currentOrders
        dataManager.saveOrders(currentOrders)
        syncToServer("orders")
    }

    fun deleteOrder(orderId: Long) {
        val currentOrders = _orders.value?.filter { it.id != orderId } ?: emptyList()
        _orders.value = currentOrders
        dataManager.saveOrders(currentOrders)
        syncToServer("orders")
    }

    fun saveExpense(expense: ExtraExpense) {
        val currentExpenses = _expenses.value?.toMutableList() ?: mutableListOf()
        currentExpenses.add(expense)
        _expenses.value = currentExpenses
        dataManager.saveExpenses(currentExpenses)
        syncToServer("expenses")
    }

    fun deleteExpense(expenseId: Long) {
        val currentExpenses = _expenses.value?.filter { it.id != expenseId } ?: emptyList()
        _expenses.value = currentExpenses
        dataManager.saveExpenses(currentExpenses)
        syncToServer("expenses")
    }

    private fun syncToServer(key: String) {
        viewModelScope.launch {
            dataManager.pushToServer(key)
        }
    }

    // --- Backup and Sync ---

    fun exportData(): String {
        return dataManager.exportAllData()
    }

    fun importData(json: String): Boolean {
        return try {
            dataManager.importAllData(json)
            reloadData()
            true
        } catch (e: Exception) {
            false
        }
    }

    fun reloadData() {
        _recipes.value = dataManager.getRecipes()
        _orders.value = dataManager.getOrders()
        _expenses.value = dataManager.getExpenses()
    }
}
