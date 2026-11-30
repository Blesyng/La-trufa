package com.example.la_trufa.adapter

import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageButton
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView
import com.example.la_trufa.R
import com.example.la_trufa.model.Ingredient
import java.text.NumberFormat
import java.util.Locale

class IngredientAdapter(
    private var ingredients: List<Ingredient>,
    private val onRemoveClick: (Ingredient) -> Unit
) : RecyclerView.Adapter<IngredientAdapter.IngredientViewHolder>() {

    class IngredientViewHolder(view: View) : RecyclerView.ViewHolder(view) {
        val tvName: TextView = view.findViewById(R.id.tvIngredientName)
        val tvDetails: TextView = view.findViewById(R.id.tvIngredientDetails)
        val tvCost: TextView = view.findViewById(R.id.tvIngredientCost)
        val btnRemove: ImageButton = view.findViewById(R.id.btnRemoveIngredient)
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): IngredientViewHolder {
        val view = LayoutInflater.from(parent.context)
            .inflate(R.layout.item_ingredient, parent, false)
        return IngredientViewHolder(view)
    }

    override fun onBindViewHolder(holder: IngredientViewHolder, position: Int) {
        val ingredient = ingredients[position]
        val brLocale = Locale("pt", "BR")
        val nf = NumberFormat.getCurrencyInstance(brLocale)

        holder.tvName.text = ingredient.name
        holder.tvDetails.text = "${ingredient.quantityUsed}${ingredient.unitUsed} de ${ingredient.weightPackage}${ingredient.unit}"
        holder.tvCost.text = nf.format(ingredient.realCost)
        
        holder.btnRemove.setOnClickListener { onRemoveClick(ingredient) }
    }

    override fun getItemCount() = ingredients.size

    fun updateData(newIngredients: List<Ingredient>) {
        ingredients = newIngredients
        notifyDataSetChanged()
    }
}
