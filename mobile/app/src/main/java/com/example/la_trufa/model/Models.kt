package com.example.la_trufa.model

import java.util.UUID

data class Ingredient(
    val id: String = UUID.randomUUID().toString(),
    val name: String,
    val pricePackage: Double,
    val weightPackage: Double,
    val unit: String,
    val quantityUsed: Double,
    val unitUsed: String,
    val realCost: Double
)

data class Recipe(
    val name: String,
    val category: String,
    val ingredients: List<Ingredient> = emptyList(),
    val hoursWorked: Double = 0.0,
    val hourValue: Double = 0.0,
    val yield: Int = 0,
    val profitMargin: Double = 0.0
)

data class OrderItem(
    val id: String = UUID.randomUUID().toString(),
    val recipeName: String,
    val itemType: String = "", // Ex: Ovo, Trufa, etc.
    val quantity: Int,
    val unitPrice: Double,
    val unitCost: Double,
    val subtotalSale: Double,
    val subtotalCost: Double
)

data class Order(
    val id: Long = System.currentTimeMillis(),
    val clientName: String,
    val deliveryDate: String,
    val items: List<OrderItem>,
    val totalSale: Double,
    val totalCost: Double,
    var status: String = "Pendente",
    val createdAt: String = java.time.LocalDateTime.now().toString()
)

data class ExtraExpense(
    val id: Long = System.currentTimeMillis(),
    val description: String,
    val date: String,
    val value: Double
)

data class BackupData(
    val recipes: Map<String, Recipe> = emptyMap(),
    val orders: List<Order> = emptyList(),
    val expenses: List<ExtraExpense> = emptyList()
)
