from flask import Blueprint, render_template, request, jsonify, flash, redirect, url_for, session
from models import Customer, Sale, AccountTransaction
from extensions import db
from datetime import datetime, timezone
from decimal import Decimal

customers_bp = Blueprint('customers', __name__)

@customers_bp.route('/')
def index():
    if 'user_id' not in session:
        return redirect(url_for('auth.login'))
    
    customers = Customer.query.all()
    return render_template('customers.html', customers=customers)

@customers_bp.route('/api/customers')
def get_customers():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    page = request.args.get('page', 1, type=int)
    per_page = 25
    search = request.args.get('search', '')
    
    query = Customer.query
    
    if search:
        query = query.filter(Customer.name.ilike(f'%{search}%'))
    
    customers = query.paginate(page=page, per_page=per_page, error_out=False)
    
    results = []
    for customer in customers.items:
        results.append({
            'id': customer.id,
            'name': customer.name,
            'phone': customer.phone,
            'email': customer.email,
            'address': customer.address,
            'balance': float(customer.balance),
            'created_at': customer.created_at.isoformat()
        })
    
    return jsonify({
        'customers': results,
        'total': customers.total,
        'pages': customers.pages,
        'current_page': page
    })

@customers_bp.route('/api/customer/<int:customer_id>')
def get_customer(customer_id):
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    customer = Customer.query.get_or_404(customer_id)
    return jsonify({
        'id': customer.id,
        'name': customer.name,
        'phone': customer.phone,
        'email': customer.email,
        'address': customer.address,
        'balance': float(customer.balance),
        'created_at': customer.created_at.isoformat()
    })

@customers_bp.route('/api/save-customer', methods=['POST'])
def save_customer():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    try:
        data = request.get_json()
        
        if data.get('id'):
            # Update existing customer
            customer = Customer.query.get(data['id'])
            if not customer:
                return jsonify({'error': 'Customer not found'}), 404
        else:
            # Create new customer
            customer = Customer()
            db.session.add(customer)
        
        customer.name = data['name']
        customer.phone = data.get('phone', '')
        customer.email = data.get('email', '')
        customer.address = data.get('address', '')
        
        # Only admin can modify balance directly
        if session.get('user_role') == 'admin' and 'balance' in data:
            customer.balance = data['balance']
        
        db.session.commit()
        
        return jsonify({
            'success': True,
            'customer_id': customer.id,
            'message': 'Customer saved successfully'
        })
        
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

@customers_bp.route('/api/customer-transactions/<int:customer_id>')
def get_customer_transactions(customer_id):
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    # 1. Get Sales
    sales = Sale.query.filter_by(customer_id=customer_id).order_by(
        Sale.sale_date.desc()
    ).limit(50).all()
    
    combined = []
    for sale in sales:
        combined.append({
            'type': 'sale',
            'id': sale.id,
            'invoice_number': sale.invoice_number,
            'total_amount': float(sale.total_amount),
            'paid_amount': float(sale.paid_amount),
            'payment_status': sale.payment_status,
            'date_obj': sale.sale_date,
            'sale_date': sale.sale_date.isoformat(),
            'outstanding': float(sale.total_amount - sale.paid_amount)
        })

    # 2. Get Payments (Account Transactions)
    from models import AccountTransaction
    payments = AccountTransaction.query.filter_by(
        reference_type='customer_payment',
        reference_id=customer_id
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
            'sale_date': p.transaction_date.isoformat(),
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

@customers_bp.route('/api/payment', methods=['POST'])
def record_payment():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    try:
        data = request.get_json()
        customer = Customer.query.get_or_404(data['customer_id'])
        
        payment_amount = Decimal(data['payment_amount'])
        
        # Update customer balance
        customer.balance -= payment_amount
        
        # If specific sale mentioned, update that sale
        if data.get('sale_id'):
            sale = Sale.query.get(data['sale_id'])
            if sale and sale.customer_id == customer.id:
                sale.paid_amount += payment_amount
                if sale.paid_amount >= sale.total_amount:
                    sale.payment_status = 'paid'
                elif sale.paid_amount > 0:
                    sale.payment_status = 'partial'
        
        # Create account transaction
        from models import AccountTransaction
        transaction = AccountTransaction(
            transaction_type='cash_in',
            amount=payment_amount,
            description=f"Customer payment - {customer.name}",
            reference_type='customer_payment',
            reference_id=customer.id,
            user_id=session['user_id']
        )
        db.session.add(transaction)
        
        db.session.commit()
        
        return jsonify({
            'success': True,
            'new_balance': float(customer.balance),
            'message': 'Payment recorded successfully'
        })
        
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

@customers_bp.route('/api/due-customers')
def get_due_customers():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    customers = Customer.query.filter(Customer.balance > 0).order_by(
        Customer.balance.desc()
    ).all()
    
    results = []
    for customer in customers:
        results.append({
            'id': customer.id,
            'name': customer.name,
            'phone': customer.phone,
            'balance': float(customer.balance)
        })
    
    return jsonify(results)
