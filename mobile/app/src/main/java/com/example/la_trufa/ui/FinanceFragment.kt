package com.example.la_trufa.ui

import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import androidx.fragment.app.Fragment
import androidx.fragment.app.activityViewModels
import com.example.la_trufa.R
import com.example.la_trufa.data.LocalDataManager
import com.example.la_trufa.model.ExtraExpense
import java.text.NumberFormat
import java.util.Locale

class FinanceFragment : Fragment() {

    private val viewModel: MainViewModel by activityViewModels {
        ViewModelFactory(LocalDataManager(requireContext()))
    }

    override fun onCreateView(
        inflater: LayoutInflater, container: ViewGroup?,
        savedInstanceState: Bundle?
    ): View? {
        val view = inflater.inflate(R.layout.fragment_finance, container, false)

        observeData(view)
        setupAddExpense(view)

        return view
    }

    private fun observeData(view: View) {
        val nf = NumberFormat.getCurrencyInstance(Locale("pt", "BR"))
        
        viewModel.orders.observe(viewLifecycleOwner) { orders ->
            val totalSales = orders.sumOf { it.totalSale }
            val totalCosts = orders.sumOf { it.totalCost }
            
            view.findViewById<TextView>(R.id.tvFaturamento).text = nf.format(totalSales)
            updateProfit(view, totalSales, totalCosts)
        }

        viewModel.expenses.observe(viewLifecycleOwner) { expenses ->
            val totalExtraExpenses = expenses.sumOf { it.value }
            view.findViewById<TextView>(R.id.tvCustos).text = nf.format(totalExtraExpenses)
            
            // Re-calculate profit when expenses change
            val totalSales = viewModel.orders.value?.sumOf { it.totalSale } ?: 0.0
            val totalOrderCosts = viewModel.orders.value?.sumOf { it.totalCost } ?: 0.0
            updateProfit(view, totalSales, totalOrderCosts + totalExtraExpenses)
        }
    }

    private fun updateProfit(view: View, sales: Double, costs: Double) {
        val nf = NumberFormat.getCurrencyInstance(Locale("pt", "BR"))
        val profit = sales - costs
        val tvProfit = view.findViewById<TextView>(R.id.tvLucro)
        tvProfit.text = nf.format(profit)
        
        if (profit >= 0) {
            tvProfit.setTextColor(resources.getColor(R.color.profit, null))
        } else {
            tvProfit.setTextColor(resources.getColor(R.color.expense, null))
        }
    }

    private fun setupAddExpense(view: View) {
        val btnSave = view.findViewById<Button>(R.id.btnSalvarGasto)
        btnSave.setOnClickListener {
            val desc = view.findViewById<EditText>(R.id.etGastoDescricao).text.toString()
            val value = view.findViewById<EditText>(R.id.etGastoValor).text.toString().toDoubleOrNull() ?: 0.0
            
            if (desc.isNotEmpty() && value > 0) {
                val expense = ExtraExpense(
                    description = desc,
                    value = value,
                    date = java.time.LocalDate.now().toString()
                )
                viewModel.saveExpense(expense)
                
                // Clear inputs
                view.findViewById<EditText>(R.id.etGastoDescricao).text.clear()
                view.findViewById<EditText>(R.id.etGastoValor).text.clear()
            }
        }
    }
}
