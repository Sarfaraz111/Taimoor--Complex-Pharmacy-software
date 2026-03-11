from flask import Blueprint, render_template, request, jsonify, flash, redirect, url_for, session
from models import Sale, SaleItem, Product, Customer, StockMovement, AccountTransaction, Batch
from extensions import db
from datetime import datetime, timezone
from sqlalchemy import or_
import decimal

sales_bp = Blueprint('sales', __name__)

@sales_bp.route('/')
def index():
    if 'user_id' not in session:
        return redirect(url_for('auth.login'))

    # Get recent sales
    sales = Sale.query.order_by(Sale.sale_date.desc()).limit(50).all()
    return render_template('sales.html', sales=sales)

@sales_bp.route('/new')
def new_sale():
    if 'user_id' not in session:
        return redirect(url_for('auth.login'))

    # Support editing/returns: optional return_id to prefill
    return_id = request.args.get('return_id', type=int)
    return_data = None
    
    if return_id:
        # Use original invoice number when editing
        src = Sale.query.get(return_id)
        invoice_number = src.invoice_number if src else 'INV000001'
    else:
        # Generate new invoice number only for new sales
        last_sale = Sale.query.order_by(Sale.id.desc()).first()
        if last_sale:
            last_number = int(last_sale.invoice_number.replace('INV', ''))
            invoice_number = f'INV{last_number + 1:06d}'
        else:
            invoice_number = 'INV000001'
    
    if return_id:
        src = Sale.query.get(return_id)
        if src:
            items = []
            for it in src.sale_items:
                items.append({
                    'product_id': it.product_id,
                    'product_name': it.product.name if it.product else '',
                    'quantity': it.quantity,
                    'unit_price': float(it.unit_price),
                    'discount_percent': float(it.discount_percent or 0),
                    'discount_amount': float(it.discount_amount or 0),
                    'total_price': float(it.total_price),
                    'unit_type': it.unit_type, # Add unit type
                    # Add full product details for selectProduct to work
                    'product_details': {
                        'id': it.product.id,
                        'name': it.product.name,
                        'sku': it.product.sku,
                        'price': float(it.product.selling_price or 0),
                        'stock': float(it.product.stock_quantity or 0),
                        'unit': it.product.unit,
                        'packing_size': it.product.packing_size or 1,
                        'allow_loose': it.product.allow_loose,
                        'unit_config': it.product.unit_config or (it.product.category.unit_config if it.product.category else None)
                    } if it.product else None
                })
            return_data = {
                'id': src.id,
                'invoice_number': src.invoice_number,
                'customer_id': src.customer_id,
                'customer_name': src.customer.name if src.customer else '',
                'total_amount': float(src.total_amount or 0),
                'paid_amount': float(src.paid_amount or 0),
                'notes': src.notes or '',
                'items': items
            }

    return render_template('sales.html', invoice_number=invoice_number, new_sale=True, return_data=return_data)

# Helper Functions for Stock Management
def deduct_stock_fifo(product_id, quantity, specific_batch_id=None):
    """
    Deducts stock from batches using FIFO logic.
    Returns a list of (batch_id, deducted_qty) tuples.
    """
    deductions = []
    remaining = float(quantity)
    
    # 1. Deduct from specific batch if requested
    if specific_batch_id:
        batch = Batch.query.get(specific_batch_id)
        if batch and batch.stock_quantity > 0:
            available = float(batch.stock_quantity)
            take = min(remaining, available)
            batch.stock_quantity = decimal.Decimal(str(available - take))
            remaining -= take
            deductions.append((batch.id, take))
    
    # 2. FIFO Fallback for remaining amount
    if remaining > 0:
        batches = Batch.query.filter(
            Batch.product_id == product_id,
            Batch.stock_quantity > 0,
            Batch.id != (specific_batch_id if specific_batch_id else -1)
        ).order_by(Batch.expiry_date.is_(None), Batch.expiry_date.asc(), Batch.created_at.asc()).all()
        
        for batch in batches:
            if remaining <= 0: break
            
            available = float(batch.stock_quantity)
            take = min(remaining, available)
            
            batch.stock_quantity = decimal.Decimal(str(available - take))
            remaining -= take
            deductions.append((batch.id, take))
            
    return deductions, remaining

def restore_stock_fifo(product_id, quantity, batch_id=None):
    """
    Restores stock to batches. 
    If batch_id provided, adds to that batch.
    Otherwise, adds to the batch with latest expiry (LIFO-ish) to ensure stock freshness logic holds,
    or simply the latest created batch.
    """
    qty = decimal.Decimal(str(quantity))
    restored = False
    
    if batch_id:
        batch = Batch.query.get(batch_id)
        if batch:
            batch.stock_quantity += qty
            restored = True
            return batch.id
            
    if not restored:
        # Fallback: Add to the batch with furthest expiry date (or latest created)
        batch = Batch.query.filter_by(product_id=product_id)\
            .order_by(Batch.expiry_date.is_(None), Batch.expiry_date.desc(), Batch.created_at.desc())\
            .first()
        
        if batch:
            batch.stock_quantity += qty
            return batch.id
            
    return None

@sales_bp.route('/api/search-products')
def search_products():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    query = request.args.get('q', '')
    if len(query) < 2:
        return jsonify([])

    products = Product.query.filter(
        or_(
            Product.name.ilike(f'%{query}%'),
            Product.sku.ilike(f'%{query}%'),
            Product.generic_name.ilike(f'%{query}%'),
            Product.manufacturer.ilike(f'%{query}%')
        ),
        Product.is_active == True
    ).limit(10).all()

    results = []
    try:
        for product in products:
            results.append({
                'id': product.id,
                'name': product.name,
                'sku': product.sku,
                'price': float(product.selling_price or 0),
                'stock': float(product.stock_quantity or 0),  # Convert to float for numeric type
                'unit': product.unit,
                'packing_size': product.packing_size or 1,
                'allow_loose': product.allow_loose,
                'generic_name': product.generic_name,
                'manufacturer': product.manufacturer,
                'rack_location': product.rack_location,
                'unit': product.unit,
                'unit_config': product.unit_config or (product.category.unit_config if product.category else None),
                'packing_size': product.packing_size or 1,
                'allow_loose': product.allow_loose
            })
            
            # Add Batches
            batches = Batch.query.filter(
                Batch.product_id == product.id,
                Batch.stock_quantity > 0
            ).order_by(Batch.expiry_date.asc()).all()
            
            batch_list = []
            for b in batches:
                batch_list.append({
                    'id': b.id,
                    'batch_number': b.batch_number,
                    'expiry': b.expiry_date.strftime('%Y-%m-%d') if b.expiry_date else 'N/A',
                    'stock': float(b.stock_quantity or 0)
                })
            results[-1]['batches'] = batch_list

        return jsonify(results)
    except Exception as e:
        print(f"Error in search_products: {str(e)}")
        return jsonify({'error': str(e)}), 500

@sales_bp.route('/api/search-customers')
def search_customers():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    query = request.args.get('q', '')
    if len(query) < 2:
        return jsonify([])

    customers = Customer.query.filter(
        or_(
            Customer.name.ilike(f'%{query}%'),
            Customer.phone.ilike(f'%{query}%')
        )
    ).limit(10).all()

    results = []
    for customer in customers:
        results.append({
            'id': customer.id,
            'name': customer.name,
            'phone': customer.phone,
            'balance': float(customer.balance)
        })

    return jsonify(results)

@sales_bp.route('/api/save', methods=['POST'])
def save_sale():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    try:
        data = request.get_json()

        # Check return flag
        is_return = data.get('is_return', False)
        sale_id = data.get('sale_id')
        
        if sale_id:
            # Update existing sale
            sale = Sale.query.get_or_404(sale_id)
            sale.customer_id = data.get('customer_id')
            sale.subtotal = data['subtotal']
            sale.discount_amount = data['discount_amount']
            sale.tax_amount = data['tax_amount']
            sale.total_amount = data['total_amount']
            sale.paid_amount = data['paid_amount']
            sale.payment_status = 'paid' if abs(float(data['paid_amount'])) >= abs(float(data['total_amount'])) else 'partial'
            sale.notes = data.get('notes', '')
            # If converting to return, we might need to handle logic differently, but for now assume new sales mainly.
            
            # Delete existing items (Re-stocking logic for updates is complex, assuming simplistic overwrite for now)
            SaleItem.query.filter_by(sale_id=sale.id).delete()
        else:
            # Create new sale record
            sale = Sale(
                invoice_number=data['invoice_number'],
                customer_id=data.get('customer_id'),
                user_id=session['user_id'],
                subtotal=data['subtotal'],
                discount_amount=data['discount_amount'],
                tax_amount=data['tax_amount'],
                total_amount=data['total_amount'],
                paid_amount=data['paid_amount'],
                payment_status='paid' if abs(float(data['paid_amount'])) >= abs(float(data['total_amount'])) else 'partial',
                notes=data.get('notes', '')
            )
            db.session.add(sale)
            db.session.flush()  # Get the sale ID

        # Create sale items and update stock
        for item in data['items']:
            # Calculate discount amount if not provided
            discount_percent = float(item.get('discount_percent', 0))
            discount_amount = float(item.get('discount_amount', 0))
            
            # If only percentage is provided, calculate the amount
            if discount_percent > 0 and discount_amount == 0:
                discount_amount = (float(item['unit_price']) * float(item['quantity'])) * (discount_percent / 100)
            
            unit_type = item.get('unit_type', 'pack')
            
            sale_item = SaleItem(
                sale_id=sale.id,
                product_id=item['product_id'],
                quantity=item['quantity'],
                unit_type=unit_type,
                unit_price=item['unit_price'],
                discount_percent=discount_percent,
                discount_amount=discount_amount,
                net_amount=item['total_price'],
                total_price=item['total_price'],
                batch_id=item.get('batch_id') # Save the selected batch
            )
            db.session.add(sale_item)

            # Calculate quantity to adjust
            product = Product.query.get(item['product_id'])
            adjust_quantity = float(item['quantity'])
            
            # Determine Factor
            if product.unit_config and unit_type in product.unit_config:
                 factor = float(product.unit_config[unit_type])
                 if factor > 0:
                     adjust_quantity = adjust_quantity / factor
            elif unit_type == 'loose' and product.packing_size > 1:
                adjust_quantity = adjust_quantity / product.packing_size

            # Stock Logic (Sale vs Return)
            if is_return:
                 # RETURN: Increase Stock
                 movement_type = 'in'
                 movement_notes = f"Sale Return - Invoice: {sale.invoice_number}"
                 
                 # Update Product Stock
                 product.stock_quantity = decimal.Decimal(str(float(product.stock_quantity) + adjust_quantity))
                 
                 # Restore to batch
                 batch_id = item.get('batch_id')
                 restored_batch_id = restore_stock_fifo(product.id, adjust_quantity, batch_id)
                 
                 # Record Movement
                 stock_movement = StockMovement(
                    product_id=item['product_id'],
                    movement_type=movement_type,
                    quantity=adjust_quantity,
                    batch_id=restored_batch_id,
                    reference_type='sale_return',
                    reference_id=sale.id,
                    user_id=session['user_id'],
                    notes=movement_notes
                 )
                 db.session.add(stock_movement)

            else:
                # SALE: Decrease Stock (FIFO Logic)
                deductions, remaining = deduct_stock_fifo(product.id, adjust_quantity, item.get('batch_id'))

                for batch_id, qty in deductions:
                     stock_movement = StockMovement(
                        product_id=item['product_id'],
                        movement_type='out',
                        quantity=qty,
                        batch_id=batch_id,
                        reference_type='sale',
                        reference_id=sale.id,
                        user_id=session['user_id'],
                        notes=f"Sale - Invoice: {sale.invoice_number} ({unit_type})"
                    )
                     db.session.add(stock_movement)
                
                # If remaining deduction needed (no batches found), just record open deduction
                if remaining > 0:
                     stock_movement = StockMovement(
                        product_id=item['product_id'],
                        movement_type='out',
                        quantity=remaining,
                        reference_type='sale',
                        reference_id=sale.id,
                        user_id=session['user_id'],
                        notes=f"Sale - Invoice: {sale.invoice_number} ({unit_type})"
                    )
                     db.session.add(stock_movement)
                
                product.stock_quantity = decimal.Decimal(str(float(product.stock_quantity) - adjust_quantity))

        # Transaction Logic
        if abs(float(data['paid_amount'])) > 0:
            if is_return:
                 transaction = AccountTransaction(
                    transaction_type='cash_out', # Refund
                    amount=abs(float(data['paid_amount'])),
                    description=f"Sale Refund - Invoice: {sale.invoice_number}",
                    reference_type='sale_return',
                    reference_id=sale.id,
                    user_id=session['user_id']
                )
            else:
                transaction = AccountTransaction(
                    transaction_type='cash_in',
                    amount=data['paid_amount'],
                    description=f"Sale payment - Invoice: {sale.invoice_number}",
                    reference_type='sale',
                    reference_id=sale.id,
                    user_id=session['user_id']
                )
            db.session.add(transaction)

        # Update customer balance if not fully paid
        if data.get('customer_id') and data['paid_amount'] < data['total_amount']:
            customer = Customer.query.get(data['customer_id'])
            if customer:
                customer.balance += (data['total_amount'] - data['paid_amount'])

        db.session.commit()

        return jsonify({
            'success': True, 
            'sale_id': sale.id,
            'invoice_number': sale.invoice_number,
            'message': 'Sale saved successfully'
        })

    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

@sales_bp.route('/receipt/<int:sale_id>')
def print_receipt(sale_id):
    if 'user_id' not in session:
        return redirect(url_for('auth.login'))

    sale = Sale.query.get_or_404(sale_id)
    format_type = request.args.get('format', 'thermal')  # default to thermal

    if format_type == 'a4':
        return render_template('receipt_a4.html', sale=sale)
    else:
        return render_template('receipt.html', sale=sale)

@sales_bp.route('/api/get-sale/<int:sale_id>')
def get_sale(sale_id):
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    sale = Sale.query.get_or_404(sale_id)

    items = []
    for item in sale.sale_items:
        items.append({
            'product_id': item.product_id,
            'product_name': item.product.name if item.product else 'Unknown Product',
            'quantity': item.quantity,
            'unit_price': float(item.unit_price),
            'discount_percent': float(item.discount_percent or 0),
            'discount_amount': float(item.discount_amount or 0),
            'total_price': float(item.total_price),
            'unit_type': item.unit_type
        })

    return jsonify({
        'id': sale.id,
        'invoice_number': sale.invoice_number,
        'customer_id': sale.customer_id,
        'customer_name': sale.customer.name if sale.customer else '',
        'subtotal': float(sale.subtotal),
        'discount_amount': float(sale.discount_amount),
        'tax_amount': float(sale.tax_amount),
        'total_amount': float(sale.total_amount),
        'paid_amount': float(sale.paid_amount),
        'payment_status': sale.payment_status,
        'sale_date': sale.sale_date.isoformat(),
        'notes': sale.notes or '',
        'items': items
    })

@sales_bp.route('/api/return-product', methods=['POST'])
def return_product():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    try:
        data = request.get_json()
        sale = Sale.query.get_or_404(data['sale_id'])

        # Find the sale item
        sale_item = None
        for item in sale.sale_items:
            if item.product_id == data['product_id']:
                sale_item = item
                break

        if not sale_item:
            return jsonify({'error': 'Product not found in this sale'}), 404

        return_quantity = data['return_quantity']

        if return_quantity > sale_item.quantity:
            return jsonify({'error': 'Cannot return more than sold quantity'}), 400

        # Update product stock (return to inventory)
        product = Product.query.get(data['product_id'])
        product.stock_quantity += return_quantity

        # Create stock movement record
        stock_movement = StockMovement(
            product_id=product.id,
            movement_type='in',
            quantity=return_quantity,
            reference_type='return',
            reference_id=sale.id,
            user_id=session['user_id'],
            notes=f"Product return - Invoice: {sale.invoice_number}"
        )
        db.session.add(stock_movement)

        # Update sale item quantity
        if return_quantity == sale_item.quantity:
            # Remove the item completely
            db.session.delete(sale_item)
        else:
            # Reduce quantity
            sale_item.quantity -= return_quantity
            sale_item.total_price = sale_item.quantity * sale_item.unit_price

        # Recalculate sale totals
        sale.subtotal = sum(item.total_price for item in sale.sale_items)
        sale.total_amount = sale.subtotal - sale.discount_amount + sale.tax_amount

        # Update payment status if necessary
        if sale.paid_amount >= sale.total_amount:
            sale.payment_status = 'paid'
        elif sale.paid_amount > 0:
            sale.payment_status = 'partial'
        else:
            sale.payment_status = 'pending'

        # Create negative account transaction for cash out
        transaction = AccountTransaction(
            transaction_type='cash_out',
            amount=return_quantity * sale_item.unit_price,
            description=f"Product return - Invoice: {sale.invoice_number}",
            reference_type='return',
            reference_id=sale.id,
            user_id=session['user_id']
        )
        db.session.add(transaction)

        # Update customer balance if applicable
        if sale.customer:
            sale.customer.balance -= (return_quantity * sale_item.unit_price)

        db.session.commit()

        return jsonify({
            'success': True,
            'message': 'Product returned successfully'
        })

    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

@sales_bp.route('/api/customers')
def get_customers():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    query = request.args.get('q', '')
    customers = Customer.query.filter(
        Customer.name.ilike(f'%{query}%')
    ).limit(10).all()

    results = [{
        'id': customer.id,
        'text': customer.name,
        'phone': customer.phone,
        'balance': float(customer.balance)
    } for customer in customers]

    return jsonify(results)

@sales_bp.route('/view/<int:sale_id>')
def view_sale(sale_id):
    if 'user_id' not in session:
        return redirect(url_for('auth.login'))

    sale = Sale.query.get_or_404(sale_id)
    today = datetime.now(timezone.utc).date()
    sale_date = sale.sale_date.date()
    is_today = sale_date == today

    processed_items = []
    for item in sale.sale_items:
        unit_price = item.unit_price or 0
        total_price = item.total_price or 0
        cost_price = (item.product.cost_price or 0) if item.product else 0
        profit = unit_price - cost_price

        processed_items.append({
            'id': item.id,
            'product_name': item.product.name if item.product else 'Product not found',
            'product_sku': item.product.sku if item.product else 'N/A',
            'quantity': item.quantity,
            'unit_price_formatted': f"PKR {unit_price:,.2f}",
            'total_price_formatted': f"PKR {total_price:,.2f}",
            'profit_formatted': f"PKR {profit:,.2f}"
        })

    return render_template('sale_details.html', sale=sale, items=processed_items, is_today=is_today)

@sales_bp.route('/api/sale/<int:sale_id>/items')
def get_sale_items(sale_id):
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    sale = Sale.query.get_or_404(sale_id)
    items = []

    for item in sale.sale_items:
        items.append({
            'id': item.id,
            'product_name': item.product.name,
            'product_sku': item.product.sku,
            'quantity': item.quantity,
            'unit_price': float(item.unit_price),
            'total_price': float(item.total_price),
            'cost_price': float(item.cost_price),
            'profit': float(item.profit_amount)
        })

    return jsonify({
        'sale': {
            'id': sale.id,
            'invoice_number': sale.invoice_number,
            'customer_name': sale.customer.name if sale.customer else 'Walk-in Customer',
            'subtotal': float(sale.subtotal),
            'discount_amount': float(sale.discount_amount),
            'total_amount': float(sale.total_amount),
            'paid_amount': float(sale.paid_amount),
            'remaining_due': float(sale.remaining_due),
            'payment_status': sale.payment_status,
            'sale_date': sale.sale_date.isoformat()
        },
        'items': items
    })

@sales_bp.route('/api/sale-item/<int:item_id>/edit', methods=['POST'])
def edit_sale_item(item_id):
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    item = SaleItem.query.get_or_404(item_id)
    sale = item.sale

    # Check if sale is from today
    today = datetime.now(timezone.utc).date()
    # Handle both date and datetime
    sale_date = sale.sale_date.date() if isinstance(sale.sale_date, datetime) else sale.sale_date
    if sale_date != today:
        return jsonify({'error': 'Can only edit items from today\'s sales'}), 403

    try:
        new_quantity = float(request.json.get('quantity'))
        new_unit_price = float(request.json.get('unit_price'))

        if new_quantity <= 0:
            return jsonify({'error': 'Quantity must be greater than 0'}), 400

        # Check stock availability for increase
        quantity_diff = new_quantity - float(item.quantity)
        
        # Calculate adjust_quantity in base units (if loose)
        adjust_quantity = quantity_diff
        if item.unit_type == 'loose' and item.product.packing_size > 1:
            adjust_quantity = quantity_diff / float(item.product.packing_size)
            
        if adjust_quantity > 0:
            if float(item.product.stock_quantity) < adjust_quantity:
                return jsonify({'error': 'Insufficient stock'}), 400

        # Update Stock using Helpers
        if adjust_quantity > 0:
            # Deduction (More Sales)
            deductions, remaining = deduct_stock_fifo(item.product_id, adjust_quantity, item.batch_id)
            
            for batch_id, qty in deductions:
                 movement = StockMovement(
                    product_id=item.product_id,
                    movement_type='out',
                    quantity=qty,
                    batch_id=batch_id,
                    reference_type='sale_edit',
                    reference_id=sale.id,
                    user_id=session['user_id'],
                    notes=f'Sale item edit (increase) - {sale.invoice_number}'
                )
                 db.session.add(movement)
            
            if remaining > 0:
                 movement = StockMovement(
                    product_id=item.product_id,
                    movement_type='out',
                    quantity=remaining,
                    reference_type='sale_edit',
                    reference_id=sale.id,
                    user_id=session['user_id'],
                    notes=f'Sale item edit (increase) - {sale.invoice_number}'
                )
                 db.session.add(movement)
                 
            item.product.stock_quantity = decimal.Decimal(str(float(item.product.stock_quantity) - adjust_quantity))

        elif adjust_quantity < 0:
            # Return (Less Sales)
            restore_qty = abs(adjust_quantity)
            restored_batch_id = restore_stock_fifo(item.product_id, restore_qty, item.batch_id)
            
            movement = StockMovement(
                product_id=item.product_id,
                movement_type='in',
                quantity=restore_qty,
                batch_id=restored_batch_id,
                reference_type='sale_edit',
                reference_id=sale.id,
                user_id=session['user_id'],
                notes=f'Sale item edit (decrease) - {sale.invoice_number}'
            )
            db.session.add(movement)
            
            item.product.stock_quantity = decimal.Decimal(str(float(item.product.stock_quantity) + restore_qty))


        # Update item
        item.quantity = decimal.Decimal(str(new_quantity))
        item.unit_price = decimal.Decimal(str(new_unit_price))
        item.total_price = decimal.Decimal(str(new_quantity * new_unit_price))

        # Recalculate sale totals
        sale.subtotal = sum(si.total_price for si in sale.sale_items)
        sale.total_amount = sale.subtotal - sale.discount_amount
        sale.remaining_due = sale.total_amount - sale.paid_amount

        db.session.commit()
        return jsonify({'message': 'Item updated successfully'})

    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500

@sales_bp.route('/api/sale-item/<int:item_id>/return', methods=['POST'])
def return_sale_item(item_id):
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    item = SaleItem.query.get_or_404(item_id)
    sale = item.sale

    try:
        return_quantity = float(request.json.get('quantity'))
        reason = request.json.get('reason', '')

        if return_quantity <= 0 or return_quantity > float(item.quantity):
            return jsonify({'error': 'Invalid return quantity'}), 400

        # Calculate return amount
        return_amount = (float(item.unit_price) * return_quantity)
        
        # Calculate stock adjust quantity (loose vs pack)
        adjust_quantity = return_quantity
        if item.unit_type == 'loose' and item.product.packing_size > 1:
            adjust_quantity = return_quantity / float(item.product.packing_size)

        # Create customer return record
        customer_return = CustomerReturn(
            customer_id=sale.customer_id,
            sale_id=sale.id,
            product_id=item.product_id,
            quantity=return_quantity,
            unit_price=item.unit_price,
            total_amount=return_amount,
            reason=reason,
            user_id=session['user_id']
        )
        db.session.add(customer_return)
        db.session.flush() # Get ID

        # Update stock using helper
        restored_batch_id = restore_stock_fifo(item.product_id, adjust_quantity, item.batch_id)
        
        item.product.stock_quantity = decimal.Decimal(str(float(item.product.stock_quantity) + adjust_quantity))

        # Create stock movement
        movement = StockMovement(
            product_id=item.product_id,
            movement_type='in',
            quantity=adjust_quantity,
            batch_id=restored_batch_id,
            reference_type='return',
            reference_id=sale.id,
            user_id=session['user_id'],
            notes=f'Return from invoice {sale.invoice_number}: {reason}'
        )
        db.session.add(movement)

        # Update sale item
        if return_quantity == float(item.quantity):
            # Full return - remove item
            db.session.delete(item)
        else:
            # Partial return - update quantities
            item.quantity = decimal.Decimal(str(float(item.quantity) - return_quantity))
            item.total_price = item.quantity * item.unit_price

        # Recalculate sale totals
        sale.subtotal = sum(si.total_price for si in sale.sale_items)
        sale.total_amount = sale.subtotal - sale.discount_amount
        sale.remaining_due = sale.total_amount - sale.paid_amount

        # Update customer balance if applicable
        if sale.customer:
            sale.customer.balance += decimal.Decimal(str(return_amount))

        # Create account transaction
        transaction = AccountTransaction(
            transaction_type='cash_out',
            amount=return_amount,
            description=f'Product return - {item.product.name}',
            reference_type='return',
            reference_id=customer_return.id,
            user_id=session['user_id']
        )
        db.session.add(transaction)

        db.session.commit()
        return jsonify({'message': 'Item returned successfully'})

    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500