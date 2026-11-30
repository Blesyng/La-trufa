package com.example.la_trufa.adapter

import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView
import com.example.la_trufa.R
import com.example.la_trufa.model.Order
import java.text.NumberFormat
import java.util.Locale

class OrderAdapter(
    private var orders: List<Order>,
    private val onWhatsAppClick: (Order) -> Unit,
    private val onEditClick: (Order) -> Unit,
    private val onItemClick: (Order) -> Unit,
    private val onStatusClick: (Order) -> Unit
) : RecyclerView.Adapter<OrderAdapter.OrderViewHolder>() {

    class OrderViewHolder(view: View) : RecyclerView.ViewHolder(view) {
        val root: View = view
        val tvClient: TextView = view.findViewById(R.id.tvOrderClient)
        val tvStatus: TextView = view.findViewById(R.id.tvOrderStatus)
        val tvDate: TextView = view.findViewById(R.id.tvOrderDate)
        val tvTotal: TextView = view.findViewById(R.id.tvOrderTotal)
        val btnWhatsApp: Button = view.findViewById(R.id.btnOrderWhatsApp)
        val btnEdit: Button = view.findViewById(R.id.btnOrderEdit)
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): OrderViewHolder {
        val view = LayoutInflater.from(parent.context)
            .inflate(R.layout.item_order, parent, false)
        return OrderViewHolder(view)
    }

    override fun onBindViewHolder(holder: OrderViewHolder, position: Int) {
        val order = orders[position]
        val brLocale = Locale("pt", "BR")
        val nf = NumberFormat.getCurrencyInstance(brLocale)

        holder.tvClient.text = order.clientName
        holder.tvStatus.text = order.status
        holder.tvDate.text = "Entrega: ${order.deliveryDate}"
        holder.tvTotal.text = nf.format(order.totalSale)

        // Basic status coloring logic
        when (order.status) {
            "Pago" -> {
                holder.tvStatus.setBackgroundColor(0xFFE8F5E9.toInt())
                holder.tvStatus.setTextColor(0xFF2E7D32.toInt())
            }
            "Entregue" -> {
                holder.tvStatus.setBackgroundColor(0xFFE3F2FD.toInt())
                holder.tvStatus.setTextColor(0xFF1565C0.toInt())
            }
            else -> {
                holder.tvStatus.setBackgroundColor(0xFFFFF3E0.toInt())
                holder.tvStatus.setTextColor(0xFFEF6C00.toInt())
            }
        }

        holder.tvStatus.setOnClickListener { onStatusClick(order) }
        holder.btnWhatsApp.setOnClickListener { onWhatsAppClick(order) }
        holder.btnEdit.setOnClickListener { onEditClick(order) }
        holder.root.setOnClickListener { onItemClick(order) }
    }

    override fun getItemCount() = orders.size

    fun updateData(newOrders: List<Order>) {
        orders = newOrders
        notifyDataSetChanged()
    }
}
