from flask import Blueprint, render_template, request, redirect, url_for, session, flash, jsonify
from models import Supplier, Purchase
from extensions import db
from datetime import datetime, timezone
from decimal import Decimal

suppliers_bp = Blueprint('suppliers', __name__)

@suppliers_bp.route('/')
def index():
    if 'user_id' not in session:
        return redirect(url_for('auth.login'))
    
    suppliers = Supplier.query.all()
    return render_template('suppliers.html', suppliers=suppliers)

@suppliers_bp.route('/api/suppliers')
def get_suppliers():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    page = request.args.get('page', 1, type=int)
    per_page = 25
    search = request.args.get('search', '')
    
    query = Supplier.query
    
    if search:
        query = query.filter(Supplier.name.ilike(f'%{search}%'))
    
    suppliers = query.paginate(page=page, per_page=per_page, error_out=False)
    
    results = []
    for supplier in suppliers.items:
        results.append({
            'id': supplier.id,
            'name': supplier.name,
            'phone': supplier.phone,
            'email': supplier.email,
            'address': supplier.address,
            'balance': float(supplier.balance),
            'created_at': supplier.created_at.isoformat()
        })
    
    return jsonify({
        'suppliers': results,
        'total': suppliers.total,
        'pages': suppliers.pages,
        'current_page': page
    })

@suppliers_bp.route('/api/supplier/<int:supplier_id>')
def get_supplier(supplier_id):
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    supplier = Supplier.query.get_or_404(supplier_id)
    return jsonify({
        'id': supplier.id,
        'name': supplier.name,
        'phone': supplier.phone,
        'email': supplier.email,
        'address': supplier.address,
        'balance': float(supplier.balance),
        'created_at': supplier.created_at.isoformat()
    })

@suppliers_bp.route('/api/save-supplier', methods=['POST'])
def save_supplier():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    try:
        data = request.get_json()
        
        if data.get('id'):
            # Update existing supplier
            supplier = Supplier.query.get(data['id'])
            if not supplier:
                return jsonify({'error': 'Supplier not found'}), 404
        else:
            # Create new supplier
            supplier = Supplier()
            db.session.add(supplier)
        
        supplier.name = data['name']
        supplier.phone = data.get('phone', '')
        supplier.email = data.get('email', '')
        supplier.address = data.get('address', '')
        
        # Only admin can modify balance directly
        if session.get('user_role') == 'admin' and 'balance' in data:
            supplier.balance = data['balance']
        
        db.session.commit()
        
        return jsonify({
            'success': True,
            'supplier_id': supplier.id,
            'message': 'Supplier saved successfully'
        })
        
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

@suppliers_bp.route('/api/supplier-transactions/<int:supplier_id>')
def get_supplier_transactions(supplier_id):
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    purchases = Purchase.query.filter_by(supplier_id=supplier_id).order_by(
        Purchase.purchase_date.desc()
    ).limit(50).all()
    
    combined = []
    for purchase in purchases:
        combined.append({
            'type': 'purchase',
            'id': purchase.id,
            'invoice_number': purchase.invoice_number,
            'total_amount': float(purchase.total_amount),
            'paid_amount': float(purchase.paid_amount),
            'payment_status': purchase.payment_status,
            'date_obj': purchase.purchase_date,
            'purchase_date': purchase.purchase_date.isoformat(),
            'outstanding': float(purchase.total_amount - purchase.paid_amount)
        })

    # 2. Get Payments (Account Transactions)
    from models import AccountTransaction
    payments = AccountTransaction.query.filter_by(
        reference_type='supplier_payment',
        reference_id=supplier_id
    ).order_by(AccountTransaction.transaction_date.desc()).limit(50).all()

    for p in payments:
        combined.append({
            'type': 'payment',
            'id': p.id,
            'invoice_number': f'Payment {p.id}',
            'total_amount': float(p.amount),
            'paid_amount': float(p.amount),
            'payment_status': 'paid',
            'date_obj': p.transaction_date,
            'purchase_date': p.transaction_date.isoformat(),
            'outstanding': 0.0
        })

    # Sort by date desc
    combined.sort(key=lambda x: x['date_obj'], reverse=True)

    # Cleanup date_obj before sending
    final_results = []
    for item in combined[:50]:
        del item['date_obj']
        final_results.append(item)
    
    return jsonify(final_results)

@suppliers_bp.route('/api/payment', methods=['POST'])
def record_payment():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    try:
        data = request.get_json()
        supplier = Supplier.query.get_or_404(data['supplier_id'])
        
        payment_amount = Decimal(data['payment_amount'])
        
        # Update supplier balance
        supplier.balance -= payment_amount
        
        # If specific purchase mentioned, update that purchase
        if data.get('purchase_id'):
            purchase = Purchase.query.get(data['purchase_id'])
            if purchase and purchase.supplier_id == supplier.id:
                purchase.paid_amount += payment_amount
                if purchase.paid_amount >= purchase.total_amount:
                    purchase.payment_status = 'paid'
                elif purchase.paid_amount > 0:
                    purchase.payment_status = 'partial'
        
        # Create account transaction
        from models import AccountTransaction
        transaction = AccountTransaction(
            transaction_type='cash_out',
            amount=payment_amount,
            description=f"Supplier payment - {supplier.name}",
            reference_type='supplier_payment',
            reference_id=supplier.id,
            user_id=session['user_id']
        )
        db.session.add(transaction)
        
        db.session.commit()
        
        return jsonify({
            'success': True,
            'new_balance': float(supplier.balance),
            'message': 'Payment recorded successfully'
        })
        
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

@suppliers_bp.route('/api/due-suppliers')
def get_due_suppliers():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    suppliers = Supplier.query.filter(Supplier.balance > 0).order_by(
        Supplier.balance.desc()
    ).all()
    
    results = []
    for supplier in suppliers:
        results.append({
            'id': supplier.id,
            'name': supplier.name,
            'phone': supplier.phone,
            'balance': float(supplier.balance)
        })
    
    return jsonify(results)
