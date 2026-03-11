from flask import Blueprint, render_template, request, jsonify, flash, redirect, url_for, session
from models import Product, Category, StockMovement, Batch, GenericName
from extensions import db
from datetime import datetime, timezone, timedelta

inventory_bp = Blueprint('inventory', __name__)

# Helper function to get FIFO cost price
def get_fifo_cost_price(product_id, quantity_needed):
    """Calculates the cost price of a product using the FIFO method."""
    product = Product.query.get(product_id)
    if not product or quantity_needed <= 0:
        return product.cost_price if product else 0.0

    # Get stock movements for this product, ordered by date
    stock_movements = StockMovement.query.filter_by(
        product_id=product_id,
        movement_type='purchase'  # Only consider purchase movements
    ).order_by(StockMovement.created_at).all()

    current_quantity = 0
    total_cost = 0.0
    quantity_accounted_for = 0

    for movement in stock_movements:
        if quantity_accounted_for >= quantity_needed:
            break
            
        # Calculate how much we can take from this movement
        take_qty = min(movement.quantity, quantity_needed - quantity_accounted_for)
        
        # Add to our running totals
        current_quantity += take_qty
        total_cost += take_qty * movement.unit_price  # Assuming unit_price is the cost price
        
        # If we've reached the needed quantity, we're done
        if quantity_accounted_for + take_qty >= quantity_needed:
            break
    
        quantity_accounted_for += take_qty
    
    # If we didn't find enough stock, use the product's current cost price for the remainder
    if quantity_accounted_for < quantity_needed and product:
        total_cost += (quantity_needed - quantity_accounted_for) * product.cost_price
    
    # Calculate the average cost per unit
    if quantity_needed > 0:
        return total_cost / quantity_needed
    return product.cost_price if product else 0.0

@inventory_bp.route('/')
def index():
    if 'user_id' not in session:
        return redirect(url_for('auth.login'))

    products = Product.query.filter_by(is_active=True).all()
    categories = Category.query.all()
    return render_template('inventory.html', products=products, categories=categories)

@inventory_bp.route('/api/products')
def get_products():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    try:
        page = request.args.get('page', 1, type=int)
        per_page = 20
        search = request.args.get('search', '')
        category_id = request.args.get('category_id')
        stock_filter = request.args.get('stock_filter')

        query = Product.query.filter(Product.is_active == True)

        if search:
            query = query.filter(Product.name.ilike(f'%{search}%') | 
                               Product.sku.ilike(f'%{search}%'))

        if category_id:
            query = query.filter(Product.category_id == category_id)

        if stock_filter == 'low':
            query = query.filter(Product.stock_quantity <= Product.min_stock_level)
        elif stock_filter == 'out':
            query = query.filter(Product.stock_quantity <= 0)
        elif stock_filter == 'expired':
            # Find products with expired batches that have stock
            today = datetime.now(timezone.utc).date()
            expired_batches = db.session.query(Batch.product_id).filter(
                Batch.expiry_date < today,
                Batch.stock_quantity > 0
            ).subquery()
            query = query.filter(Product.id.in_(expired_batches))

        # Order by name by default
        query = query.order_by(Product.name)

        # Get paginated results
        pagination = query.paginate(page=page, per_page=per_page, error_out=False)
        products = pagination.items

        # Format the response
        results = []
        for product in products:
            # Use standard cost price for performance; FIFO is handled in analysis
            cost_price = product.cost_price
            profit_margin = ((product.selling_price - cost_price) / product.selling_price * 100) if product.selling_price > 0 else 0

            results.append({
                'id': product.id,
                'name': product.name,
                'sku': product.sku,
                'category': product.category.name if product.category else 'Uncategorized',
                'cost_price': float(product.cost_price),
                'selling_price': float(product.selling_price),
                'stock_quantity': product.stock_quantity,
                'min_stock_level': product.min_stock_level,
                'unit': product.unit,
                'low_stock': product.stock_quantity <= product.min_stock_level,
                'profit_margin': round(profit_margin, 2)
            })

        return jsonify({
            'products': results,
            'total': pagination.total,
            'pages': pagination.pages,
            'current_page': page
        })
    except Exception as e:
        print(f"Error in get_products: {str(e)}")
        return jsonify({'error': f'Database error: {str(e)}'}), 500

@inventory_bp.route('/api/product/<int:product_id>')
def get_product(product_id):
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    product = Product.query.get_or_404(product_id)
    return jsonify({
        'id': product.id,
        'name': product.name,
        'sku': product.sku,
        'category_id': product.category_id,
        'cost_price': float(product.cost_price),
        'selling_price': float(product.selling_price),
        'stock_quantity': product.stock_quantity,
        'min_stock_level': product.min_stock_level,
        'unit': product.unit,
        'description': product.description,
        'is_active': product.is_active,
        # Pharmacy Fields
        'generic_name': product.generic_name,
        'manufacturer': product.manufacturer,
        'rack_location': product.rack_location,
        'packing_size': product.packing_size or 1,
        'allow_loose': product.allow_loose,
        'unit_config': product.unit_config
    })

@inventory_bp.route('/print')
def print_inventory():
    if 'user_id' not in session:
        return redirect(url_for('auth.login'))

    stock_filter = request.args.get('stock_filter')
    category_id = request.args.get('category_id')
    search = request.args.get('search', '')

    query = Product.query.filter(Product.is_active == True)

    if search:
        query = query.filter(Product.name.ilike(f'%{search}%') | 
                           Product.sku.ilike(f'%{search}%'))

    if category_id:
        query = query.filter(Product.category_id == category_id)

    if stock_filter == 'low':
        query = query.filter(Product.stock_quantity <= Product.min_stock_level)
    elif stock_filter == 'out':
        query = query.filter(Product.stock_quantity <= 0)
    elif stock_filter == 'expired':
        today = datetime.now(timezone.utc).date()
        expired_batches = db.session.query(Batch.product_id).filter(
            Batch.expiry_date < today,
            Batch.stock_quantity > 0
        ).subquery()
        query = query.filter(Product.id.in_(expired_batches))

    products = query.order_by(Product.name).all()
    
    # Calculate totals for summary (optional, but good for reports)
    total_stock_value = sum(p.stock_quantity * p.cost_price for p in products)

    return render_template('inventory_print.html', 
                          products=products, 
                          filter_type=stock_filter,
                          current_date=datetime.now().strftime('%d-%m-%Y'),
                          total_value=total_stock_value)

@inventory_bp.route('/api/save-product', methods=['POST'])
def save_product():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    try:
        data = request.get_json()

        if data.get('id'):
            # Update existing product
            product = Product.query.get(data['id'])
            if not product:
                return jsonify({'error': 'Product not found'}), 404
        else:
            # Create new product
            product = Product()
            db.session.add(product)

        product.name = data['name']
        product.sku = data['sku']
        product.category_id = data.get('category_id')
        product.cost_price = data['cost_price']
        product.selling_price = data['selling_price']
        product.min_stock_level = data['min_stock_level']
        product.unit = data['unit']
        product.description = data.get('description', '')
        product.is_active = data.get('is_active', True)
        
        # Pharmacy Fields
        product.generic_name = data.get('generic_name', '')
        product.manufacturer = data.get('manufacturer', '')
        product.rack_location = data.get('rack_location', '')
        product.packing_size = int(data.get('packing_size', 1))
        product.allow_loose = data.get('allow_loose', True) if isinstance(data.get('allow_loose'), bool) else (data.get('allow_loose') == 'true')
        product.unit_config = data.get('unit_config')


        # Only update stock if it's a new product or manual adjustment
        if not data.get('id'):
            product.stock_quantity = data.get('stock_quantity', 0)

        db.session.commit()

        return jsonify({
            'success': True,
            'product_id': product.id,
            'message': 'Product saved successfully'
        })

    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

@inventory_bp.route('/api/product/<int:product_id>', methods=['DELETE'])
def delete_product(product_id):
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    try:
        product = Product.query.get_or_404(product_id)
        
        # Instead of deleting, we'll mark as inactive
        product.is_active = False
        db.session.commit()

        return jsonify({'success': True, 'message': 'Product deactivated successfully'})

    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

@inventory_bp.route('/api/adjust-stock', methods=['POST'])
def adjust_stock():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    try:
        data = request.get_json()
        product = Product.query.get_or_404(data['product_id'])

        adjustment_quantity = data['adjustment_quantity']
        notes = data.get('notes', '')

        # Handle Batch Logic
        batch_number = data.get('batch_number')
        expiry_date = data.get('expiry_date') # Format: YYYY-MM-DD
        batch_id = None
        
        if batch_number:
            batch = Batch.query.filter_by(product_id=product.id, batch_number=batch_number).first()
            if not batch:
                batch = Batch(
                    product_id=product.id, 
                    batch_number=batch_number,
                    expiry_date=datetime.strptime(expiry_date, '%Y-%m-%d') if expiry_date else None
                )
                db.session.add(batch)
                db.session.flush()
            
            batch.stock_quantity =  float(batch.stock_quantity) + adjustment_quantity
            batch_id = batch.id

        # Update product stock
        product.stock_quantity += adjustment_quantity

        # Create stock movement record
        stock_movement = StockMovement(
            product_id=product.id,
            movement_type='adjustment',
            quantity=abs(adjustment_quantity),
            batch_id=batch_id,
            reference_type='adjustment',
            notes=notes + (f" (Batch: {batch_number})" if batch_number else ""),
            user_id=session['user_id']
        )
        db.session.add(stock_movement)

        db.session.commit()

        return jsonify({
            'success': True,
            'new_stock': product.stock_quantity,
            'message': 'Stock adjusted successfully'
        })

    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

@inventory_bp.route('/api/stock-movements/<int:product_id>')
def get_stock_movements(product_id):
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    try:
        movements = StockMovement.query.filter_by(product_id=product_id).order_by(
            StockMovement.created_at.desc()
        ).limit(50).all()

        results = []
        for movement in movements:
            results.append({
                'id': movement.id,
                'movement_type': movement.movement_type,
                'quantity': movement.quantity,
                'reference_type': movement.reference_type or '-',
                'reference_id': movement.reference_id,
                'notes': movement.notes,
                'created_at': movement.created_at.isoformat() if movement.created_at else None,
                'user': movement.user.username if movement.user else 'System'
            })

        return jsonify(results)
    except Exception as e:
        print(f"ERROR in get_stock_movements for product {product_id}: {str(e)}")
        return jsonify({'error': 'Failed to load stock movements.'}), 500

@inventory_bp.route('/api/low-stock-alerts')
def low_stock_alerts():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    products = Product.query.filter(
        Product.stock_quantity <= Product.min_stock_level,
        Product.is_active == True
    ).all()

    alerts = []
    for product in products:
        alerts.append({
            'id': product.id,
            'name': product.name,
            'sku': product.sku,
            'current_stock': product.stock_quantity,
            'min_stock_level': product.min_stock_level,
            'unit': product.unit
        })

    return jsonify(alerts)

@inventory_bp.route('/api/categories')
def get_categories():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    try:
        categories = Category.query.all()
        results = []
        for category in categories:
            results.append({
                'id': category.id,
                'name': category.name,
                'description': category.description,
                'unit_config': category.unit_config  # Added unit_config
            })

        return jsonify(results)
    except Exception as e:
        print(f"Error in get_categories: {str(e)}")
        return jsonify({'error': f'Database error: {str(e)}'}), 500

@inventory_bp.route('/api/save-category', methods=['POST'])
def save_category():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    try:
        data = request.get_json()

        if data.get('id'):
            category = Category.query.get(data['id'])
            if not category:
                return jsonify({'error': 'Category not found'}), 404
        else:
            category = Category()
            db.session.add(category)

        category.name = data['name']
        category.description = data.get('description', '')
        category.unit_config = data.get('unit_config') # Added unit_config

        db.session.commit()

        return jsonify({
            'success': True,
            'category_id': category.id,
            'message': 'Category saved successfully'
        })

    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

# New routes for FIFO and profit calculations
@inventory_bp.route('/api/product/<int:product_id>/batches')
def get_product_batches(product_id):
    if 'user_id' not in session:
        return jsonify({'error': 'Not authorized'}), 401
        
    try:
        product = Product.query.get_or_404(product_id)
        
        # Get all purchase movements for this product with remaining quantity
        movements = StockMovement.query.filter_by(
            product_id=product_id,
            reference_type='purchase'  # Use reference_type to correctly identify all purchase batches
        ).order_by(StockMovement.created_at.desc()).all()

        # Format the response
        movements_data = []
        today = datetime.now(timezone.utc).date()

        for movement in movements:
            # Basic check for remaining quantity could be complex, so we simplify here
            # A full implementation would track sales against batches
            if movement.created_at:
                days_old = (today - movement.created_at.date()).days
                purchase_date = movement.created_at.strftime('%Y-%m-%d')
            else:
                days_old = -1
                purchase_date = 'N/A'

            unit_price = movement.unit_price or 0
            profit_per_unit = product.selling_price - unit_price

            movements_data.append({
                'id': movement.id,
                'purchase_date': purchase_date,
                'days_old': days_old,
                'cost_price': float(movement.unit_price or 0),
                'quantity_purchased': float(movement.quantity),
                'quantity_remaining': float(movement.quantity),  # Simplified: assumes full batch is remaining
                'total_value': float(movement.quantity * (movement.unit_price or 0)),
                'profit_per_unit': float(profit_per_unit)
            })

        return jsonify({
            'product': {
                'id': product.id,
                'name': product.name,
                'sku': product.sku,
                'selling_price': float(product.selling_price)
            },
            'batches': movements_data
        })
        
    except Exception as e:
        print(f"ERROR in get_product_batches for product {product_id}: {str(e)}")
        return jsonify({'error': 'Failed to load batch data.'}), 500

@inventory_bp.route('/api/batch/<int:movement_id>', methods=['DELETE'])
def delete_stock_batch(movement_id):
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    try:
        movement = StockMovement.query.get_or_404(movement_id)
        
        # If it's a purchase, adjust the product's stock quantity
        if movement.movement_type == 'purchase':
            product = Product.query.get(movement.product_id)
            if product:
                product.stock_quantity -= movement.quantity
        
        db.session.delete(movement)
        db.session.commit()

        return jsonify({'success': True, 'message': 'Stock batch deleted successfully'})

    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

@inventory_bp.route('/api/inventory-summary')
def inventory_summary():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    # Get all products with stock
    products = Product.query.filter(Product.is_active == True).all()

    inventory_data = []
    total_investment = 0
    total_potential_profit = 0

    for product in products:
        if product.stock_quantity > 0:
            # Calculate value based on actual remaining batches (FIFO/FEFO)
            batches = Batch.query.filter(
                Batch.product_id == product.id,
                Batch.stock_quantity > 0
            ).all()
            
            total_quantity = sum(b.stock_quantity for b in batches)
            # If batch total differs significantly from product stock, it might be due to loose sales or data mismatch.
            # Use batch data for value calculation as it has specific costs.
            
            total_cost_value = sum(b.stock_quantity * b.cost_price for b in batches)
            
            # Fallback if no batches found but stock exists (legacy data)
            if not batches and product.stock_quantity > 0:
                 total_cost_value = product.stock_quantity * product.cost_price

            avg_cost = total_cost_value / product.stock_quantity if product.stock_quantity > 0 else product.cost_price

            # Calculate potential profit
            potential_profit = (product.selling_price * product.stock_quantity) - total_cost_value

            inventory_data.append({
                'id': product.id,
                'name': product.name,
                'sku': product.sku,
                'stock_quantity': float(product.stock_quantity),
                'selling_price': float(product.selling_price),
                'avg_cost_price': float(avg_cost),
                'total_cost_value': float(total_cost_value),
                'potential_revenue': float(product.selling_price * product.stock_quantity),
                'potential_profit': float(potential_profit),
                'profit_margin': float((potential_profit / (product.selling_price * product.stock_quantity)) * 100) if product.selling_price > 0 else 0,
                'batch_count': len(movements),
                'low_stock': product.stock_quantity <= product.min_stock_level
            })

            total_investment += total_cost_value
            total_potential_profit += potential_profit

    return jsonify({
        'inventory': inventory_data,
        'summary': {
            'total_products': len(inventory_data),
            'total_investment': float(total_investment),
            'potential_revenue': float(total_investment + total_potential_profit),
            'potential_profit': float(total_potential_profit),
            'profit_margin': float((total_potential_profit / (total_investment + total_potential_profit)) * 100) if total_investment > 0 else 0
        }
    })

@inventory_bp.route('/api/expiry-alerts')
def get_expiry_alerts():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401

    try:
        days = request.args.get('days', 30, type=int)
        
        # Current date
        today = datetime.now()
        target_date = today + datetime.timedelta(days=days)
        
        # Explicit join to ensure we have product details
        expiring_batches = db.session.query(Batch).join(Product).filter(
            Batch.expiry_date <= target_date,
            Batch.expiry_date >= today,
            Batch.stock_quantity > 0
        ).all()
        
        results = []
        for batch in expiring_batches:
            # Handle date/datetime difference consistency
            expiry_date = batch.expiry_date.date() if isinstance(batch.expiry_date, datetime) else batch.expiry_date
            days_until = (expiry_date - today.date() if isinstance(today, datetime) else today).days

            results.append({
                'product_name': batch.product.name,
                'batch_number': batch.batch_number,
                'expiry_date': batch.expiry_date.strftime('%Y-%m-%d'),
                'stock': float(batch.stock_quantity),
                'days_left': days_until
            })
            
        return jsonify(results)
        
    except Exception as e:
        print(f"Expiry Alert Error: {str(e)}")
        return jsonify({'error': str(e)}), 200 # Return 200 so frontend fetch doesn't throw immediate error and we can handle it in displayExpiryAlerts logic



@inventory_bp.route('/api/generics')
def get_generics():
    generics = GenericName.query.order_by(GenericName.name.asc()).all()
    return jsonify([{'id': g.id, 'name': g.name} for g in generics])

@inventory_bp.route('/api/save-generic', methods=['POST'])
def save_generic():
    data = request.get_json()
    try:
        gen = GenericName(name=data['name'])
        db.session.add(gen)
        db.session.commit()
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'error': str(e)}), 400