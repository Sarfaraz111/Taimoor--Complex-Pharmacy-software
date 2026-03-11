from flask import Blueprint, render_template, request, jsonify, flash, redirect, url_for, session
from models import AccountTransaction, Customer, Supplier, Sale, Purchase
from extensions import db
from datetime import datetime, timezone, timedelta
from sqlalchemy import func, and_

accounts_bp = Blueprint('accounts', __name__)

@accounts_bp.route('/')
def index():
    if 'user_id' not in session:
        return redirect(url_for('auth.login'))
    
    return render_template('accounts.html')

@accounts_bp.route('/api/daybook')
def get_daybook():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    date_str = request.args.get('date', datetime.now(timezone.utc).strftime('%Y-%m-%d'))
    try:
        selected_date = datetime.strptime(date_str, '%Y-%m-%d').date()
    except:
        selected_date = datetime.now(timezone.utc).date()
    
    # Get all transactions for the selected date
    transactions = AccountTransaction.query.filter(
        func.date(AccountTransaction.transaction_date) == selected_date
    ).order_by(AccountTransaction.transaction_date.desc()).all()
    
    # Calculate totals
    cash_in_total = sum(t.amount for t in transactions if t.transaction_type == 'cash_in')
    cash_out_total = sum(t.amount for t in transactions if t.transaction_type == 'cash_out')
    
    # Get sales and purchases for the day
    daily_sales = db.session.query(func.sum(Sale.total_amount)).filter(
        func.date(Sale.sale_date) == selected_date
    ).scalar() or 0
    
    daily_purchases = db.session.query(func.sum(Purchase.total_amount)).filter(
        func.date(Purchase.purchase_date) == selected_date
    ).scalar() or 0
    
    results = []
    for transaction in transactions:
        results.append({
            'id': transaction.id,
            'transaction_type': transaction.transaction_type,
            'amount': float(transaction.amount),
            'description': transaction.description,
            'reference_type': transaction.reference_type,
            'reference_id': transaction.reference_id,
            'transaction_date': transaction.transaction_date.isoformat(),
            'user': transaction.user.username
        })
    
    return jsonify({
        'transactions': results,
        'cash_in_total': float(cash_in_total),
        'cash_out_total': float(cash_out_total),
        'net_cash_flow': float(cash_in_total - cash_out_total),
        'daily_sales': float(daily_sales),
        'daily_purchases': float(daily_purchases),
        'net_profit': float(daily_sales - daily_purchases)
    })

@accounts_bp.route('/api/cash-transaction', methods=['POST'])
def add_cash_transaction():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    try:
        data = request.get_json()
        
        transaction = AccountTransaction(
            transaction_type=data['transaction_type'],  # cash_in or cash_out
            amount=data['amount'],
            description=data['description'],
            reference_type='manual',
            user_id=session['user_id']
        )
        
        db.session.add(transaction)
        db.session.commit()
        
        return jsonify({
            'success': True,
            'transaction_id': transaction.id,
            'message': 'Transaction recorded successfully'
        })
        
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

@accounts_bp.route('/api/cash-summary')
def get_cash_summary():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    # Get date range
    start_date_str = request.args.get('start_date')
    end_date_str = request.args.get('end_date')
    
    if not start_date_str or not end_date_str:
        # Default to last 30 days
        end_date = datetime.now(timezone.utc).date()
        start_date = end_date - timedelta(days=29)
    else:
        start_date = datetime.strptime(start_date_str, '%Y-%m-%d').date()
        end_date = datetime.strptime(end_date_str, '%Y-%m-%d').date()
    
    # Get cash in/out summary
    cash_in = db.session.query(func.sum(AccountTransaction.amount)).filter(
        and_(
            AccountTransaction.transaction_type == 'cash_in',
            func.date(AccountTransaction.transaction_date) >= start_date,
            func.date(AccountTransaction.transaction_date) <= end_date
        )
    ).scalar() or 0
    
    cash_out = db.session.query(func.sum(AccountTransaction.amount)).filter(
        and_(
            AccountTransaction.transaction_type == 'cash_out',
            func.date(AccountTransaction.transaction_date) >= start_date,
            func.date(AccountTransaction.transaction_date) <= end_date
        )
    ).scalar() or 0
    
    # Get sales and purchases summary
    total_sales = db.session.query(func.sum(Sale.total_amount)).filter(
        and_(
            func.date(Sale.sale_date) >= start_date,
            func.date(Sale.sale_date) <= end_date
        )
    ).scalar() or 0
    
    total_purchases = db.session.query(func.sum(Purchase.total_amount)).filter(
        and_(
            func.date(Purchase.purchase_date) >= start_date,
            func.date(Purchase.purchase_date) <= end_date
        )
    ).scalar() or 0
    
    return jsonify({
        'cash_in': float(cash_in),
        'cash_out': float(cash_out),
        'net_cash_flow': float(cash_in - cash_out),
        'total_sales': float(total_sales),
        'total_purchases': float(total_purchases),
        'gross_profit': float(total_sales - total_purchases),
        'start_date': start_date.isoformat(),
        'end_date': end_date.isoformat()
    })

@accounts_bp.route('/api/monthly-summary')
def get_monthly_summary():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    # Get last 12 months data
    end_date = datetime.now(timezone.utc).date()
    
    monthly_data = []
    for i in range(12):
        # Calculate month start and end
        if i == 0:
            month_end = end_date
            month_start = month_end.replace(day=1)
        else:
            month_end = (end_date.replace(day=1) - timedelta(days=1))
            end_date = month_end
            month_start = month_end.replace(day=1)
        
        # Get monthly totals
        monthly_sales = db.session.query(func.sum(Sale.total_amount)).filter(
            and_(
                func.date(Sale.sale_date) >= month_start,
                func.date(Sale.sale_date) <= month_end
            )
        ).scalar() or 0
        
        monthly_purchases = db.session.query(func.sum(Purchase.total_amount)).filter(
            and_(
                func.date(Purchase.purchase_date) >= month_start,
                func.date(Purchase.purchase_date) <= month_end
            )
        ).scalar() or 0
        
        monthly_data.append({
            'month': month_start.strftime('%Y-%m'),
            'month_name': month_start.strftime('%B %Y'),
            'sales': float(monthly_sales),
            'purchases': float(monthly_purchases),
            'profit': float(monthly_sales - monthly_purchases)
        })
    
    return jsonify(list(reversed(monthly_data)))
