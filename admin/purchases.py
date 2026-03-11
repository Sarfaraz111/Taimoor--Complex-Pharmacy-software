from flask import Blueprint, render_template, request, jsonify, flash, redirect, url_for, session
from functools import wraps
from models import Purchase, PurchaseItem, Product, Supplier, StockMovement, AccountTransaction, Batch
from extensions import db
from datetime import datetime, timezone
from sqlalchemy import or_
from decimal import Decimal

purchases_bp = Blueprint('purchases', __name__)

def login_required(f):
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if 'user_id' not in session:
            if request.headers.get('X-Requested-With') == 'XMLHttpRequest':
                return jsonify({'error': 'Unauthorized'}), 401
            return redirect(url_for('auth.login'))
        return f(*args, **kwargs)
    return decorated_function

@purchases_bp.route('/')
@login_required
def index():
    
    # Get recent purchases
    purchases = Purchase.query.order_by(Purchase.purchase_date.desc()).limit(50).all()
    return render_template('purchases.html', purchases=purchases)

@purchases_bp.route('/new')
@login_required
def new_purchase():
    # Support editing/returns: optional return_id to prefill
    return_id = request.args.get('return_id', type=int)
    return_data = None
    
    if return_id:
        # Use original invoice number when editing
        src = Purchase.query.get(return_id)
        invoice_number = src.invoice_number if src else 'PUR000001'
    else:
        # Generate new purchase number only for new purchases
        last_purchase = Purchase.query.order_by(Purchase.id.desc()).first()
        if last_purchase:
            last_number = int(last_purchase.invoice_number.replace('PUR', ''))
            invoice_number = f'PUR{last_number + 1:06d}'
        else:
            invoice_number = 'PUR000001'
    
    if return_id:
        src = Purchase.query.get(return_id)
        if src:
            items = []
            for it in src.purchase_items:
                items.append({
                    'product_id': it.product_id,
                    'product_name': it.product.name if it.product else '',
                    'quantity': float(it.quantity or 0),
                    'unit_cost': float(it.unit_cost or 0),
                    'discount_percent': float(it.discount_percent or 0),
                    'discount_amount': float(it.discount_amount or 0),
                    'total_cost': float(it.total_cost or 0),
                    'unit_type': getattr(it, 'unit_type', None) or (it.product.unit if it.product else 'pcs'),
                    'product_details': {
                        'id': it.product.id,
                        'name': it.product.name,
                        'sku': it.product.sku,
                        'cost_price': float(it.product.cost_price or 0),
                        'selling_price': float(it.product.selling_price or 0),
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
                'supplier_id': src.supplier_id,
                'supplier_name': src.supplier.name if src.supplier else '',
                'total_amount': float(src.total_amount or 0),
                'paid_amount': float(src.paid_amount or 0),
                'notes': src.notes or '',
                'items': items
            }

    return render_template('purchases.html', invoice_number=invoice_number, new_purchase=True, return_data=return_data)

@purchases_bp.route('/api/search-suppliers')
@login_required
def search_suppliers():
    
    query = request.args.get('q', '')
    if len(query) < 2:
        return jsonify([])
    
    suppliers = Supplier.query.filter(
        or_(
            Supplier.name.ilike(f'%{query}%'),
            Supplier.phone.ilike(f'%{query}%')
        )
    ).limit(10).all()
    
    results = []
    for supplier in suppliers:
        results.append({
            'id': supplier.id,
            'name': supplier.name,
            'phone': supplier.phone,
            'balance': float(supplier.balance)
        })
    
    return jsonify(results)

@purchases_bp.route('/api/search-products-for-purchase')
@login_required
def search_products_for_purchase():
    
    query = request.args.get('q', '')
    if len(query) < 2:
        return jsonify([])
    
    products = Product.query.filter(
        or_(
            Product.name.ilike(f'%{query}%'),
            Product.sku.ilike(f'%{query}%')
        ),
        Product.is_active == True
    ).limit(10).all()
    
    results = []
    for product in products:
        results.append({
            'id': product.id,
            'name': product.name,
            'sku': product.sku,
            'cost_price': float(product.cost_price or 0),
            'selling_price': float(product.selling_price or 0),
            'current_stock': float(product.stock_quantity or 0),
            'unit': product.unit,
            'unit_config': product.unit_config,
            'packing_size': product.packing_size or 1,
            'allow_loose': product.allow_loose
        })
    
    return jsonify(results)

@purchases_bp.route('/api/save', methods=['POST'])
@login_required
def save_purchase():
    
    try:
        data = request.get_json()
        
        # Check if this is an update (purchase_id provided)
        purchase_id = data.get('purchase_id')
        
        if purchase_id:
            # Update existing purchase
            purchase = Purchase.query.get_or_404(purchase_id)
            purchase.supplier_id = data.get('supplier_id')
            purchase.subtotal = data['subtotal']
            purchase.discount_amount = data['discount_amount']
            purchase.tax_amount = data['tax_amount']
            purchase.total_amount = data['total_amount']
            purchase.paid_amount = data['paid_amount']
            purchase.payment_status = 'paid' if data['paid_amount'] >= data['total_amount'] else 'partial' if data['paid_amount'] > 0 else 'pending'
            purchase.notes = data.get('notes', '')
            
            # Delete existing items
            PurchaseItem.query.filter_by(purchase_id=purchase.id).delete()
        else:
            # Create new purchase record
            purchase = Purchase(
                invoice_number=data['invoice_number'],
                supplier_id=data.get('supplier_id'),
                user_id=session['user_id'],
                subtotal=data['subtotal'],
                discount_amount=data['discount_amount'],
                tax_amount=data['tax_amount'],
                total_amount=data['total_amount'],
                paid_amount=data['paid_amount'],
                payment_status='paid' if data['paid_amount'] >= data['total_amount'] else 'partial' if data['paid_amount'] > 0 else 'pending',
                notes=data.get('notes', '')
        )
            db.session.add(purchase)
            db.session.flush()  # Get the purchase ID
        
        # Create purchase items and update stock
        for item in data['items']:
            # Calculate discount amount if not provided
            discount_percent = float(item.get('discount_percent', 0))
            discount_amount = float(item.get('discount_amount', 0))
            
            # If only percentage is provided, calculate the amount
            if discount_percent > 0 and discount_amount == 0:
                discount_amount = (float(item['unit_cost']) * float(item['quantity'])) * (discount_percent / 100)
            
            # Handle Batch Logic
            batch_number = item.get('batch_number')
            expiry_date_str = item.get('expiry_date')
            batch_id = None
            expiry_date = None
            
            if batch_number:
                if expiry_date_str:
                    expiry_date = datetime.strptime(expiry_date_str, '%Y-%m-%d')
                
                # Check for existing batch
                batch = Batch.query.filter_by(product_id=item['product_id'], batch_number=batch_number).first()
                if not batch:
                    batch = Batch(
                        product_id=item['product_id'],
                        batch_number=batch_number,
                        expiry_date=expiry_date
                    )
                    db.session.add(batch)
                    db.session.flush()
                else:
                    # Update expiry if provided (and newer?) - let's just overwrite for now or keep existing
                    if expiry_date:
                        batch.expiry_date = expiry_date
                
                # Increase batch stock
                batch.stock_quantity = batch.stock_quantity + Decimal(str(item['quantity']))
                batch_id = batch.id

            purchase_item = PurchaseItem(
                purchase_id=purchase.id,
                product_id=item['product_id'],
                quantity=item['quantity'],
                unit_type=item.get('unit', 'pack'),
                unit_cost=item['unit_cost'],
                discount_percent=discount_percent,
                discount_amount=discount_amount,
                total_cost=item['total_cost'],
                batch_id=batch_id,
                expiry_date=expiry_date
            )
            db.session.add(purchase_item)
            
            # Update product cost price to the latest purchase price
            product = Product.query.get(item['product_id'])
            if product:
                product.cost_price = item['unit_cost']
                product.stock_quantity += Decimal(str(item['quantity'])) # Update stock quantity here

            # Create stock movement record for batch tracking
            stock_movement = StockMovement(
                product_id=item['product_id'],
                movement_type='purchase',
                quantity=item['quantity'],
                unit_price=item['unit_cost'],  # Ensure unit_cost is passed to unit_price
                reference_type='purchase',
                reference_id=purchase.id,
                user_id=session['user_id'],
                notes=f"Purchase - Invoice: {purchase.invoice_number}"
            )
            db.session.add(stock_movement)
        
        # Create account transaction for cash out
        if data['paid_amount'] > 0:
            transaction = AccountTransaction(
                transaction_type='cash_out',
                amount=data['paid_amount'],
                description=f"Purchase payment - Invoice: {purchase.invoice_number}",
                reference_type='purchase',
                reference_id=purchase.id,
                user_id=session['user_id']
            )
            db.session.add(transaction)
        
        # Update supplier balance if not fully paid
        if data.get('supplier_id') and data['paid_amount'] < data['total_amount']:
            supplier = Supplier.query.get(data['supplier_id'])
            if supplier:
                supplier.balance += Decimal(str(data['total_amount'] - data['paid_amount']))
        
        db.session.commit()
        
        return jsonify({
            'success': True, 
            'purchase_id': purchase.id,
            'invoice_number': purchase.invoice_number,
            'message': 'Purchase saved successfully'
        })
        
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

@purchases_bp.route('/api/get-purchase/<int:purchase_id>')
@login_required
def get_purchase(purchase_id):
    
    purchase = Purchase.query.get_or_404(purchase_id)
    
    items = []
    for item in purchase.purchase_items:
        # Fetch batch info if available
        batch_number = ''
        if item.batch_id:
            batch = Batch.query.get(item.batch_id)
            if batch:
                batch_number = batch.batch_number

        items.append({
            'product_id': item.product_id,
            'product_name': item.product.name if item.product else 'Unknown Product',
            'quantity': float(item.quantity or 0),
            'unit_cost': float(item.unit_cost or 0),
            'discount_percent': float(item.discount_percent or 0),
            'discount_amount': float(item.discount_amount or 0),
            'total_cost': float(item.total_cost or 0),
            'batch_number': batch_number,
            'expiry_date': item.expiry_date.strftime('%Y-%m-%d') if hasattr(item.expiry_date, 'strftime') else str(item.expiry_date or ''),
            'unit_type': getattr(item, 'unit_type', None) or (item.product.unit if item.product else 'pcs')
        })
    
    return jsonify({
        'id': purchase.id,
        'invoice_number': purchase.invoice_number,
        'supplier_id': purchase.supplier_id,
        'supplier_name': purchase.supplier.name if purchase.supplier else '',
        'subtotal': float(purchase.subtotal or 0),
        'discount_amount': float(purchase.discount_amount or 0),
        'tax_amount': float(purchase.tax_amount or 0),
        'total_amount': float(purchase.total_amount or 0),
        'paid_amount': float(purchase.paid_amount or 0),
        'payment_status': purchase.payment_status,
        'purchase_date': purchase.purchase_date.isoformat() if hasattr(purchase.purchase_date, 'isoformat') else str(purchase.purchase_date or ''),
        'notes': purchase.notes or '',
        'items': items
    })

@purchases_bp.route('/receipt/<int:purchase_id>')
@login_required
def purchase_receipt(purchase_id):
    
    purchase = Purchase.query.get_or_404(purchase_id)
    format_type = request.args.get('format', 'thermal')  # default to thermal

    if format_type == 'a4':
        return render_template('purchase_receipt_a4.html', purchase=purchase)
    else:
        # Provide a server-side formatted timestamp to avoid using moment() in Jinja
        generated_at = datetime.now().strftime('%d/%m/%Y %H:%M')
        return render_template('purchase_receipt.html', purchase=purchase, generated_at=generated_at)
