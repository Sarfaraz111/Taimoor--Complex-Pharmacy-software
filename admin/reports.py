from flask import Blueprint, render_template, request, jsonify, flash, redirect, url_for, session
from models import Sale, Purchase, Product, Customer, Supplier, SaleItem, PurchaseItem, AccountTransaction, Expense
from extensions import db
from datetime import datetime, timezone, timedelta
from sqlalchemy import func, and_, or_

reports_bp = Blueprint('reports', __name__)

@reports_bp.route('/')
def index():
    if 'user_id' not in session:
        return redirect(url_for('auth.login'))
    
    return render_template('reports.html')

@reports_bp.route('/api/sales-report')
def sales_report():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    # Get filter parameters
    start_date_str = request.args.get('start_date')
    end_date_str = request.args.get('end_date')
    customer_id = request.args.get('customer_id', type=int)
    product_id = request.args.get('product_id', type=int)
    
    # Default to last 30 days if no dates provided
    if not start_date_str or not end_date_str:
        end_date = datetime.now(timezone.utc).date()
        start_date = end_date - timedelta(days=29)
    else:
        start_date = datetime.strptime(start_date_str, '%Y-%m-%d').date()
        end_date = datetime.strptime(end_date_str, '%Y-%m-%d').date()
    
    # Build query
    query = Sale.query.filter(
        and_(
            func.date(Sale.sale_date) >= start_date,
            func.date(Sale.sale_date) <= end_date
        )
    )
    
    if customer_id:
        query = query.filter_by(customer_id=customer_id)
    
    sales = query.order_by(Sale.sale_date.desc()).all()
    
    # If product filter is applied, filter by sale items
    if product_id:
        sales = [sale for sale in sales if any(item.product_id == product_id for item in sale.sale_items)]
    
    # Calculate totals
    total_amount = sum(sale.total_amount for sale in sales)
    total_paid = sum(sale.paid_amount for sale in sales)
    total_outstanding = total_amount - total_paid
    
    # Prepare data
    results = []
    for sale in sales:
        results.append({
            'id': sale.id,
            'invoice_number': sale.invoice_number,
            'customer_name': sale.customer.name if sale.customer else 'Walk-in',
            'total_amount': float(sale.total_amount),
            'paid_amount': float(sale.paid_amount),
            'outstanding': float(sale.total_amount - sale.paid_amount),
            'payment_status': sale.payment_status,
            'sale_date': sale.sale_date.isoformat(),
            'user': sale.user.username
        })
    
    return jsonify({
        'sales': results,
        'summary': {
            'total_sales': len(sales),
            'total_amount': float(total_amount),
            'total_paid': float(total_paid),
            'total_outstanding': float(total_outstanding)
        }
    })

@reports_bp.route('/api/purchase-report')
def purchase_report():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    # Get filter parameters
    start_date_str = request.args.get('start_date')
    end_date_str = request.args.get('end_date')
    supplier_id = request.args.get('supplier_id', type=int)
    product_id = request.args.get('product_id', type=int)
    
    # Default to last 30 days if no dates provided
    if not start_date_str or not end_date_str:
        end_date = datetime.now(timezone.utc).date()
        start_date = end_date - timedelta(days=29)
    else:
        start_date = datetime.strptime(start_date_str, '%Y-%m-%d').date()
        end_date = datetime.strptime(end_date_str, '%Y-%m-%d').date()
    
    # Build query
    query = Purchase.query.filter(
        and_(
            func.date(Purchase.purchase_date) >= start_date,
            func.date(Purchase.purchase_date) <= end_date
        )
    )
    
    if supplier_id:
        query = query.filter_by(supplier_id=supplier_id)
    
    purchases = query.order_by(Purchase.purchase_date.desc()).all()
    
    # If product filter is applied, filter by purchase items
    if product_id:
        purchases = [purchase for purchase in purchases if any(item.product_id == product_id for item in purchase.purchase_items)]
    
    # Calculate totals
    total_amount = sum(purchase.total_amount for purchase in purchases)
    total_paid = sum(purchase.paid_amount for purchase in purchases)
    total_outstanding = total_amount - total_paid
    
    # Prepare data
    results = []
    for purchase in purchases:
        results.append({
            'id': purchase.id,
            'invoice_number': purchase.invoice_number,
            'supplier_name': purchase.supplier.name if purchase.supplier else 'Unknown',
            'total_amount': float(purchase.total_amount),
            'paid_amount': float(purchase.paid_amount),
            'outstanding': float(purchase.total_amount - purchase.paid_amount),
            'payment_status': purchase.payment_status,
            'purchase_date': purchase.purchase_date.isoformat(),
            'user': purchase.user.username
        })
    
    return jsonify({
        'purchases': results,
        'summary': {
            'total_purchases': len(purchases),
            'total_amount': float(total_amount),
            'total_paid': float(total_paid),
            'total_outstanding': float(total_outstanding)
        }
    })



@reports_bp.route('/api/inventory-report')
def inventory_report():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    # Get all active products with their current stock
    products = Product.query.filter_by(is_active=True).all()
    
    inventory_data = []
    total_stock_value = 0
    low_stock_count = 0
    
    for product in products:
        stock_quantity = product.stock_quantity or 0
        cost_price = float(product.cost_price or 0)
        stock_value = cost_price * float(stock_quantity)
        is_low_stock = product.stock_quantity <= product.min_stock_level
        
        if is_low_stock:
            low_stock_count += 1
        
        inventory_data.append({
            'id': product.id,
            'name': product.name,
            'sku': product.sku,
            'category': product.category.name if product.category else '',
            'current_stock': product.stock_quantity,
            'min_stock_level': product.min_stock_level,
            'cost_price': float(product.cost_price),
            'selling_price': float(product.selling_price),
            'stock_value': stock_value,
            'is_low_stock': is_low_stock,
            'unit': product.unit
        })
        
        total_stock_value += stock_value
    
    return jsonify({
        'inventory': inventory_data,
        'summary': {
            'total_products': len(products),
            'total_stock_value': total_stock_value,
            'low_stock_items': low_stock_count
        }
    })

@reports_bp.route('/api/top-selling-products')
def top_selling_products():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    # Get date range (default last 30 days)
    start_date_str = request.args.get('start_date')
    end_date_str = request.args.get('end_date')
    limit = request.args.get('limit', 10, type=int)
    
    if not start_date_str or not end_date_str:
        end_date = datetime.now(timezone.utc).date()
        start_date = end_date - timedelta(days=29)
    else:
        start_date = datetime.strptime(start_date_str, '%Y-%m-%d').date()
        end_date = datetime.strptime(end_date_str, '%Y-%m-%d').date()
    
    # Query top selling products
    top_products = db.session.query(
        Product.name,
        Product.sku,
        func.sum(SaleItem.quantity).label('total_sold'),
        func.sum(SaleItem.total_price).label('total_revenue')
    ).join(
        SaleItem, Product.id == SaleItem.product_id
    ).join(
        Sale, SaleItem.sale_id == Sale.id
    ).filter(
        and_(
            func.date(Sale.sale_date) >= start_date,
            func.date(Sale.sale_date) <= end_date
        )
    ).group_by(
        Product.id, Product.name, Product.sku
    ).order_by(
        func.sum(SaleItem.quantity).desc()
    ).limit(limit).all()
    
    results = []
    for product in top_products:
        results.append({
            'name': product.name,
            'sku': product.sku,
            'quantity_sold': product.total_sold,
            'revenue': float(product.total_revenue)
        })
    
    return jsonify(results)

@reports_bp.route('/api/expense-report')
def expense_report():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    # Get filter parameters
    start_date_str = request.args.get('start_date')
    end_date_str = request.args.get('end_date')
    
    if not start_date_str or not end_date_str:
        end_date = datetime.now(timezone.utc).date()
        start_date = end_date - timedelta(days=29)
    else:
        start_date = datetime.strptime(start_date_str, '%Y-%m-%d').date()
        end_date = datetime.strptime(end_date_str, '%Y-%m-%d').date()
    
    # Query expenses
    expenses = db.session.query(
        func.date(Expense.expense_date).label('date'),
        func.sum(Expense.amount).label('total_amount'),
        func.count(Expense.id).label('count')
    ).filter(
        and_(
            func.date(Expense.expense_date) >= start_date,
            func.date(Expense.expense_date) <= end_date
        )
    ).group_by(func.date(Expense.expense_date)).order_by(func.date(Expense.expense_date)).all()
    
    results = []
    for expense in expenses:
        results.append({
            'date': expense.date.isoformat() if expense.date else '',
            'amount': float(expense.total_amount),
            'count': expense.count
        })
        
    return jsonify(results)



@reports_bp.route('/api/financial-overview')
def financial_overview():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    # Get filter parameters
    start_date_str = request.args.get('start_date')
    end_date_str = request.args.get('end_date')
    
    if not start_date_str or not end_date_str:
        today = datetime.now(timezone.utc).date()
        start_date = today.replace(day=1)
        end_date = today
    else:
        start_date = datetime.strptime(start_date_str, '%Y-%m-%d').date()
        end_date = datetime.strptime(end_date_str, '%Y-%m-%d').date()
        
    # Calculate totals
    total_sales = db.session.query(func.coalesce(func.sum(Sale.total_amount), 0)).filter(
        and_(
            func.date(Sale.sale_date) >= start_date,
            func.date(Sale.sale_date) <= end_date
        )
    ).scalar()
    
    total_purchases = db.session.query(func.coalesce(func.sum(Purchase.total_amount), 0)).filter(
        and_(
            func.date(Purchase.purchase_date) >= start_date,
            func.date(Purchase.purchase_date) <= end_date
        )
    ).scalar()
    
    
    total_expenses = db.session.query(func.coalesce(func.sum(Expense.amount), 0)).filter(
        and_(
            func.date(Expense.expense_date) >= start_date,
            func.date(Expense.expense_date) <= end_date
        )
    ).scalar()
    
    
    # Calculate Gross Profit (Sales - Purchases) - Simplified
    # Better to use COGS but for now using Purchases as proxy or 0 if COGS not tracked perfectly
    # Re-using the logic from profit_loss_report to get true COGS
    
    # Get COGS
    cogs_query = db.session.query(
        func.sum(func.coalesce(Product.cost_price, 0) * SaleItem.quantity)
    ).join(
        Product, SaleItem.product_id == Product.id
    ).join(
        Sale, SaleItem.sale_id == Sale.id
    ).filter(
        and_(
            func.date(Sale.sale_date) >= start_date,
            func.date(Sale.sale_date) <= end_date
        )
    ).scalar() or 0.0
    
    gross_profit = float(total_sales) - float(cogs_query)
    # Net Profit = Gross Profit - Expenses (ignoring other income as per request)
    net_profit = gross_profit - float(total_expenses)
    
    return jsonify({
        'total_sales': float(total_sales),
        'total_purchases': float(total_purchases), # This is cash outflow for inventory
        'total_cogs': float(cogs_query), # This is cost of goods sold
        'total_expenses': float(total_expenses),
        'gross_profit': gross_profit,
        'net_profit': net_profit
    })
