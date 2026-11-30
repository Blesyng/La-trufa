package com.example.la_trufa.ui

import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.Spinner
import android.widget.TextView
import androidx.fragment.app.Fragment
import androidx.fragment.app.activityViewModels
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.example.la_trufa.R
import com.example.la_trufa.adapter.IngredientAdapter
import com.example.la_trufa.data.LocalDataManager
import com.example.la_trufa.model.Ingredient
import com.example.la_trufa.model.Recipe
import com.github.mikephil.charting.charts.PieChart
import com.github.mikephil.charting.data.PieData
import com.github.mikephil.charting.data.PieDataSet
import com.github.mikephil.charting.data.PieEntry
import com.github.mikephil.charting.utils.ColorTemplate
import java.text.NumberFormat
import java.util.Locale

class RecipesFragment : Fragment() {

    private val viewModel: MainViewModel by activityViewModels {
        ViewModelFactory(LocalDataManager(requireContext()))
    }

    private lateinit var ingredientAdapter: IngredientAdapter
    private val currentIngredients = mutableListOf<Ingredient>()

    override fun onCreateView(
        inflater: LayoutInflater, container: ViewGroup?,
        savedInstanceState: Bundle?
    ): View? {
        val view = inflater.inflate(R.layout.fragment_recipes, container, false)

        setupRecyclerView(view)
        setupCategorySpinner(view)
        setupAddIngredient(view)
        setupPricingInputs(view)
        setupSuggestUnit(view)
        setupSaveButton(view)

        return view
    }

    private fun setupRecyclerView(view: View) {
        val rvIngredients = view.findViewById<RecyclerView>(R.id.rvIngredients)
        ingredientAdapter = IngredientAdapter(currentIngredients) { ingredient ->
            currentIngredients.remove(ingredient)
            ingredientAdapter.updateData(currentIngredients.toList())
            updatePricing()
        }
        rvIngredients.adapter = ingredientAdapter
        rvIngredients.layoutManager = LinearLayoutManager(context)
    }

    private fun setupCategorySpinner(view: View) {
        val spinner = view.findViewById<Spinner>(R.id.spinnerCategory)
        val categories = arrayOf("Trufas & Bombons", "Copos & Bolos de Pote", "Bolos & Tortas", "Outros")
        val adapter = ArrayAdapter(requireContext(), android.R.layout.simple_spinner_item, categories)
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item)
        spinner.adapter = adapter
    }

    private fun setupAddIngredient(view: View) {
        val btnAdd = view.findViewById<Button>(R.id.btnAddIngredient)
        
        // Setup unit spinners
        val units = arrayOf("g", "kg", "ml", "L", "Un")
        val unitAdapter = ArrayAdapter(requireContext(), android.R.layout.simple_spinner_item, units)
        unitAdapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item)
        
        view.findViewById<Spinner>(R.id.spinnerIngUnit).adapter = unitAdapter
        view.findViewById<Spinner>(R.id.spinnerIngUnitUsed).adapter = unitAdapter

        btnAdd.setOnClickListener {
            val name = view.findViewById<EditText>(R.id.etIngName).text.toString()
            val price = view.findViewById<EditText>(R.id.etIngPrice).text.toString().toDoubleOrNull() ?: 0.0
            val weight = view.findViewById<EditText>(R.id.etIngWeight).text.toString().toDoubleOrNull() ?: 0.0
            val used = view.findViewById<EditText>(R.id.etIngUsed).text.toString().toDoubleOrNull() ?: 0.0
            
            val unit = view.findViewById<Spinner>(R.id.spinnerIngUnit).selectedItem.toString()
            val unitUsed = view.findViewById<Spinner>(R.id.spinnerIngUnitUsed).selectedItem.toString()

            val cost = viewModel.calculateIngredientCost(price, weight, unit, used, unitUsed)
            
            val ingredient = Ingredient(
                name = name,
                pricePackage = price,
                weightPackage = weight,
                unit = unit,
                quantityUsed = used,
                unitUsed = unitUsed,
                realCost = cost
            )

            currentIngredients.add(ingredient)
            ingredientAdapter.updateData(currentIngredients.toList())
            updatePricing()
        }
    }

    private fun setupPricingInputs(view: View) {
        // Add listeners to pricing inputs to update totals in real-time
        val inputs = listOf(R.id.etHoursWorked, R.id.etHourValue, R.id.etYield, R.id.etProfitMargin)
        inputs.forEach { id ->
            view.findViewById<EditText>(id).addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                    updatePricing()
                }
                override fun afterTextChanged(s: Editable?) {}
            })
        }
    }

    private fun setupSuggestUnit(view: View) {
        val etIngName = view.findViewById<EditText>(R.id.etIngName)
        val spinnerUnit = view.findViewById<Spinner>(R.id.spinnerIngUnit)
        val spinnerUnitUsed = view.findViewById<Spinner>(R.id.spinnerIngUnitUsed)

        etIngName.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                val name = s.toString().lowercase()
                when {
                    name.contains("leite") || name.contains("suco") || name.contains("oleo") -> {
                        setSpinnerSelection(spinnerUnit, "ml")
                        setSpinnerSelection(spinnerUnitUsed, "ml")
                    }
                    name.contains("chocolate") || name.contains("farinha") || name.contains("acucar") -> {
                        setSpinnerSelection(spinnerUnit, "g")
                        setSpinnerSelection(spinnerUnitUsed, "g")
                    }
                    name.contains("ovo") || name.contains("unidade") -> {
                        setSpinnerSelection(spinnerUnit, "Un")
                        setSpinnerSelection(spinnerUnitUsed, "Un")
                    }
                }
            }
            override fun afterTextChanged(s: Editable?) {}
        })
    }

    private fun setSpinnerSelection(spinner: Spinner, value: String) {
        val adapter = spinner.adapter as ArrayAdapter<String>
        val position = adapter.getPosition(value)
        if (position >= 0) spinner.setSelection(position)
    }

    private fun updatePricing() {
        val view = view ?: return
        val hours = view.findViewById<EditText>(R.id.etHoursWorked).text.toString().toDoubleOrNull() ?: 0.0
        val hourVal = view.findViewById<EditText>(R.id.etHourValue).text.toString().toDoubleOrNull() ?: 0.0
        val yield = view.findViewById<EditText>(R.id.etYield).text.toString().toIntOrNull() ?: 0
        val margin = view.findViewById<EditText>(R.id.etProfitMargin).text.toString().toDoubleOrNull() ?: 0.0

        val result = viewModel.calculatePricing(currentIngredients, hours, hourVal, yield, margin)
        
        val nf = NumberFormat.getCurrencyInstance(Locale("pt", "BR"))
        view.findViewById<TextView>(R.id.tvResCustoIngredientes).text = "Custo Total Ingredientes: ${nf.format(result.totalIngredientsCost)}"
        view.findViewById<TextView>(R.id.tvResMaoDeObra).text = "Mão de Obra: ${nf.format(result.laborCost)}"
        view.findViewById<TextView>(R.id.tvResCustoProducao).text = "Custo Produção: ${nf.format(result.totalProductionCost)}"
        view.findViewById<TextView>(R.id.tvResPrecoUnidade).text = "Preço por Unidade: ${nf.format(result.unitCost)}"
        view.findViewById<TextView>(R.id.tvResPrecoVenda).text = nf.format(result.suggestedPrice)

        updateChart(view, result.totalIngredientsCost, result.laborCost, result.fixedCosts)
    }

    private fun updateChart(view: View, ingredientCost: Double, laborCost: Double, fixedCosts: Double) {
        val pieChart = view.findViewById<PieChart>(R.id.pieChartSales) ?: return
        
        val entries = ArrayList<PieEntry>()
        if (ingredientCost > 0) entries.add(PieEntry(ingredientCost.toFloat(), "Ingredientes"))
        if (laborCost > 0) entries.add(PieEntry(laborCost.toFloat(), "Mão de Obra"))
        if (fixedCosts > 0) entries.add(PieEntry(fixedCosts.toFloat(), "Custos Fixos"))
        
        if (entries.isEmpty()) {
            pieChart.clear()
            return
        }

        val dataSet = PieDataSet(entries, "")
        dataSet.colors = listOf(
            resources.getColor(R.color.primary, null),
            resources.getColor(R.color.cor_secundaria, null),
            resources.getColor(R.color.accent, null)
        )
        dataSet.valueTextSize = 12f
        dataSet.valueTextColor = resources.getColor(R.color.white, null)
        
        val data = PieData(dataSet)
        pieChart.data = data
        pieChart.description.isEnabled = false
        pieChart.centerText = "Distribuição de Custos"
        pieChart.setHoleColor(android.R.color.transparent)
        pieChart.animateY(800)
        pieChart.invalidate()
    }

    private fun setupSaveButton(view: View) {
        view.findViewById<Button>(R.id.btnSaveRecipe).setOnClickListener {
            val name = view.findViewById<EditText>(R.id.etRecipeName).text.toString()
            val category = view.findViewById<Spinner>(R.id.spinnerCategory).selectedItem.toString()
            
            val recipe = Recipe(
                name = name,
                category = category,
                ingredients = currentIngredients.toList(),
                hoursWorked = view.findViewById<EditText>(R.id.etHoursWorked).text.toString().toDoubleOrNull() ?: 0.0,
                hourValue = view.findViewById<EditText>(R.id.etHourValue).text.toString().toDoubleOrNull() ?: 0.0,
                yield = view.findViewById<EditText>(R.id.etYield).text.toString().toIntOrNull() ?: 0,
                profitMargin = view.findViewById<EditText>(R.id.etProfitMargin).text.toString().toDoubleOrNull() ?: 0.0
            )
            viewModel.saveRecipe(recipe)
        }
    }
}
