package com.example.la_trufa.ui

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.EditText
import android.widget.Spinner
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import androidx.fragment.app.Fragment
import androidx.fragment.app.activityViewModels
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.example.la_trufa.R
import com.example.la_trufa.adapter.OrderAdapter
import com.example.la_trufa.data.LocalDataManager
import com.example.la_trufa.model.Order
import com.example.la_trufa.model.OrderItem
import com.google.android.material.floatingactionbutton.FloatingActionButton
import java.net.URLEncoder
import java.util.Locale

class OrdersFragment : Fragment() {

    private val viewModel: MainViewModel by activityViewModels {
        ViewModelFactory(LocalDataManager(requireContext()))
    }

    private lateinit var orderAdapter: OrderAdapter

    override fun onCreateView(
        inflater: LayoutInflater, container: ViewGroup?,
        savedInstanceState: Bundle?
    ): View? {
        val view = inflater.inflate(R.layout.fragment_orders, container, false)

        setupRecyclerView(view)
        observeOrders()
        setupAddButton(view)

        return view
    }

    private fun setupAddButton(view: View) {
        view.findViewById<FloatingActionButton>(R.id.fabAddOrder).setOnClickListener {
            showAddOrderDialog()
        }
    }

    private fun showAddOrderDialog() {
        val dialogView = LayoutInflater.from(requireContext()).inflate(R.layout.dialog_add_order, null)
        val spinner = dialogView.findViewById<Spinner>(R.id.spinnerOrderRecipe)
        
        // Load recipes names for the spinner
        val recipes = viewModel.recipes.value?.keys?.toList() ?: emptyList()
        val adapter = ArrayAdapter(requireContext(), android.R.layout.simple_spinner_item, recipes)
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item)
        spinner.adapter = adapter

        AlertDialog.Builder(requireContext())
            .setTitle("Nova Encomenda")
            .setView(dialogView)
            .setPositiveButton("Salvar") { _, _ ->
                val client = dialogView.findViewById<EditText>(R.id.etOrderClientName).text.toString()
                val date = dialogView.findViewById<EditText>(R.id.etOrderDeliveryDate).text.toString()
                val type = dialogView.findViewById<EditText>(R.id.etOrderItemType).text.toString()
                val qty = dialogView.findViewById<EditText>(R.id.etOrderQuantity).text.toString().toIntOrNull() ?: 1
                val price = dialogView.findViewById<EditText>(R.id.etOrderUnitPrice).text.toString().toDoubleOrNull() ?: 0.0
                val recipeName = spinner.selectedItem?.toString() ?: ""

                if (client.isNotEmpty()) {
                    val order = Order(
                        clientName = client,
                        deliveryDate = date,
                        items = listOf(OrderItem(recipeName = recipeName, itemType = type, quantity = qty, unitPrice = price, unitCost = 0.0, subtotalSale = qty * price, subtotalCost = 0.0)),
                        totalSale = qty * price,
                        totalCost = 0.0
                    )
                    viewModel.saveOrder(order)
                }
            }
            .setNegativeButton("Cancelar", null)
            .show()
    }

    private fun showOrderDetails(order: Order) {
        val dialogView = LayoutInflater.from(requireContext()).inflate(R.layout.dialog_order_details, null)
        
        dialogView.findViewById<TextView>(R.id.tvDetailClientName).text = order.clientName
        dialogView.findViewById<TextView>(R.id.tvDetailDate).text = "Entrega: ${order.deliveryDate}"
        
        val container = dialogView.findViewById<LinearLayout>(R.id.llOrderItemsContainer)
        order.items.forEach { item ->
            val itemView = TextView(requireContext())
            val typeText = if (item.itemType.isNotEmpty()) " (${item.itemType})" else ""
            itemView.text = "${item.quantity}x ${item.recipeName}$typeText - R$ ${String.format("%.2f", item.unitPrice)}"
            itemView.textSize = 16f
            itemView.setPadding(0, 8, 0, 8)
            container.addView(itemView)
        }

        dialogView.findViewById<TextView>(R.id.tvDetailTotal).text = "Total: R$ ${String.format("%.2f", order.totalSale)}"

        AlertDialog.Builder(requireContext())
            .setView(dialogView)
            .setPositiveButton("Fechar", null)
            .show()
    }

    private fun setupRecyclerView(view: View) {
        val rvOrders = view.findViewById<RecyclerView>(R.id.rvOrders)
        orderAdapter = OrderAdapter(
            emptyList(),
            onWhatsAppClick = { order -> shareOnWhatsApp(order) },
            onEditClick = { order -> /* Implement edit logic */ },
            onItemClick = { order -> showOrderDetails(order) },
            onStatusClick = { order -> showStatusDialog(order) }
        )
        rvOrders.adapter = orderAdapter
        rvOrders.layoutManager = LinearLayoutManager(context)
    }

    private fun showStatusDialog(order: Order) {
        val statuses = arrayOf("Pendente", "Pago", "Entregue")
        AlertDialog.Builder(requireContext())
            .setTitle("Alterar Status")
            .setItems(statuses) { _, which ->
                order.status = statuses[which]
                viewModel.saveOrder(order)
            }
            .show()
    }

    private fun observeOrders() {
        viewModel.orders.observe(viewLifecycleOwner) { orders ->
            orderAdapter.updateData(orders)
        }
    }

    private fun shareOnWhatsApp(order: Order) {
        val brLocale = Locale("pt", "BR")
        val nf = java.text.NumberFormat.getCurrencyInstance(brLocale)

        val message = StringBuilder()
        message.append("🛍️ *Resumo do Pedido - La-Trufa*\n")
        message.append("---------------------------------------\n")
        message.append("👤 *Cliente:* ${order.clientName}\n")
        message.append("📅 *Data de Entrega:* ${order.deliveryDate}\n\n")

        message.append("📦 *Itens do Pedido:*\n")
        order.items.forEach { item ->
            val typeText = if (item.itemType.isNotEmpty()) " (${item.itemType})" else ""
            message.append("• ${item.quantity}x ${item.recipeName}$typeText - ${nf.format(item.unitPrice)}\n")
        }

        message.append("---------------------------------------\n")
        message.append("💰 *Total: ${nf.format(order.totalSale)}*\n\n")

        message.append("⚠️ *Informações de Pagamento:*\n")
        message.append("Para confirmar o seu pedido, solicitamos o pagamento de *50% do valor* (${nf.format(order.totalSale / 2)}).\n")
        message.append("🔑 *Chave PIX:* 61982743806\n\n")

        message.append("Agradecemos a preferência! 💖")

        try {
            val intent = Intent(Intent.ACTION_VIEW)
            val url = "https://api.whatsapp.com/send?text=" + URLEncoder.encode(message.toString(), "UTF-8")
            intent.data = Uri.parse(url)
            startActivity(intent)
        } catch (e: Exception) {
            android.widget.Toast.makeText(requireContext(), "WhatsApp não instalado", android.widget.Toast.LENGTH_SHORT).show()
        }
    }
}
