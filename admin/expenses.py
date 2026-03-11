from flask import Blueprint, render_template, request, jsonify, flash, redirect, url_for, session
from models import Expense, ExpenseCategory, AccountTransaction
from extensions import db
from datetime import datetime, timezone, timedelta
from sqlalchemy import or_, and_, func, text

def create_default_expense_categories():
    """Create default expense categories if they don't exist"""
    default_categories = [
        'Office Supplies',
        'Utilities',
        'Rent',
        'Transportation',
        'Marketing',
        'Maintenance',
        'Salaries',
        'Insurance',
        'Taxes',
        'Other'
    ]
    
    for category_name in default_categories:
        existing = ExpenseCategory.query.filter_by(name=category_name).first()
        if not existing:
            category = ExpenseCategory(name=category_name, description=f'Default category: {category_name}')
            db.session.add(category)
    
    try:
        db.session.commit()
        print("Default expense categories created")
    except Exception as e:
        db.session.rollback()
        print(f"Error creating default expense categories: {e}")

expenses_bp = Blueprint('expenses', __name__)

@expenses_bp.route('/')
def index():
    if 'user_id' not in session:
        return redirect(url_for('auth.login'))
    
    # Get recent expenses
    expenses = Expense.query.order_by(Expense.expense_date.desc()).limit(50).all()
    return render_template('expenses.html', expenses=expenses)

@expenses_bp.route('/api/expenses')
def get_expenses():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    try:
        page = request.args.get('page', 1, type=int)
        per_page = 20
        category = request.args.get('category', '')
        date_from = request.args.get('date_from', '')
        date_to = request.args.get('date_to', '')
        
        is_recurring = request.args.get('is_recurring')
        
        # Build query
        query = Expense.query
        
        # Apply filters
        if category:
            query = query.join(ExpenseCategory).filter(ExpenseCategory.name == category)
        
        if date_from:
            query = query.filter(Expense.expense_date >= datetime.fromisoformat(date_from.replace('T', ' ')))
        
        if date_to:
            query = query.filter(Expense.expense_date <= datetime.fromisoformat(date_to.replace('T', ' ')))
            
        if is_recurring is not None:
            is_recurring_bool = is_recurring.lower() == 'true'
            query = query.filter(Expense.is_recurring == is_recurring_bool)
        else:
            query = query.filter(Expense.is_recurring == False)
        
        # Order by date descending
        query = query.order_by(Expense.expense_date.desc())
        
        # Paginate
        pagination = query.paginate(page=page, per_page=per_page, error_out=False)
        
        expenses = []
        for expense in pagination.items:
            expenses.append({
                'id': expense.id,
                'expense_number': expense.expense_number,
                'category': expense.category.name if expense.category else 'Uncategorized',
                'description': expense.description,
                'amount': float(expense.amount),
                'expense_date': expense.expense_date.isoformat(),
                'user': expense.user.username if expense.user else 'Unknown',
                'payment_method': expense.payment_method,
                'reference_number': expense.reference_number or '',
                'is_recurring': expense.is_recurring,
                'recurrence_interval': expense.recurrence_interval,
                'next_due_date': expense.next_due_date.isoformat() if expense.next_due_date else None,
                'status': expense.status
            })
        
        return jsonify({
            'expenses': expenses,
            'current_page': page,
            'pages': pagination.pages,
            'total': pagination.total,
            'per_page': per_page
        })
        
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@expenses_bp.route('/new')
def new_expense():
    if 'user_id' not in session:
        return redirect(url_for('auth.login'))
    
    # Generate new expense number
    last_expense = Expense.query.order_by(Expense.id.desc()).first()
    if last_expense:
        last_number = int(last_expense.expense_number.replace('EXP', ''))
        expense_number = f'EXP{last_number + 1:06d}'
    else:
        expense_number = 'EXP000001'
    
    # Get expense categories
    categories = ExpenseCategory.query.filter_by(is_active=True).all()
    
    return render_template('expenses.html', expense_number=expense_number, new_expense=True, categories=categories)

@expenses_bp.route('/api/save', methods=['POST'])
def save_expense():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    try:
        data = request.get_json()
        expense_id = data.get('id')

        # Find or create category
        category_name = data.get('category', 'Other')
        category = ExpenseCategory.query.filter_by(name=category_name).first()
        if not category:
            category = ExpenseCategory(name=category_name, description=f'Auto-created category: {category_name}')
            db.session.add(category)
            db.session.flush()

        if expense_id:
            # Update existing expense
            expense = Expense.query.get_or_404(expense_id)
            
            # Find and update the associated account transaction
            transaction = AccountTransaction.query.filter_by(reference_type='expense', reference_id=expense.id).first()
            if transaction:
                transaction.amount = data['amount']
                transaction.description = f"Expense (updated) - {data['description']} - {expense.expense_number}"
                transaction.transaction_date = datetime.fromisoformat(data['expense_date'].replace('T', ' '))
            
            # Update expense fields
            expense.category_id = category.id
            expense.amount = data['amount']
            expense.description = data['description']
            expense.expense_date = datetime.fromisoformat(data['expense_date'].replace('T', ' '))
            expense.notes = data.get('notes', '')
            
            # Recurring fields
            expense.is_recurring = data.get('is_recurring', False)
            if expense.is_recurring:
                expense.recurrence_interval = data.get('recurrence_interval')
                if data.get('next_due_date'):
                    expense.next_due_date = datetime.fromisoformat(data['next_due_date'].replace('T', ' '))
                expense.status = data.get('status', 'paid')
            else:
                expense.recurrence_interval = None
                expense.next_due_date = None
                expense.status = 'paid'
            
            message = 'Expense updated successfully'

        else:
            # Create new expense
            last_expense = Expense.query.order_by(Expense.id.desc()).first()
            if last_expense and last_expense.expense_number.startswith('EXP'):
                last_number = int(last_expense.expense_number.replace('EXP', ''))
                expense_number = f'EXP{last_number + 1:06d}'
            else:
                expense_number = 'EXP000001'

            expense = Expense(
                expense_number=expense_number,
                category_id=category.id,
                amount=data['amount'],
                description=data['description'],
                expense_date=datetime.fromisoformat(data['expense_date'].replace('T', ' ')),
                notes=data.get('notes', ''),
                user_id=session['user_id'],
                is_recurring=data.get('is_recurring', False)
            )
            
            if expense.is_recurring:
                expense.recurrence_interval = data.get('recurrence_interval')
                if data.get('next_due_date'):
                    expense.next_due_date = datetime.fromisoformat(data['next_due_date'].replace('T', ' '))
                expense.status = data.get('status', 'paid')
            
            db.session.add(expense)
            db.session.flush()  # Get the expense ID
            
            transaction = AccountTransaction(
                transaction_type='cash_out',
                amount=data['amount'],
                description=f"Expense - {data['description']} - {expense.expense_number}",
                reference_type='expense',
                reference_id=expense.id,
                user_id=session['user_id']
            )
            db.session.add(transaction)
            message = 'Expense saved successfully'

        db.session.commit()
        
        return jsonify({
            'success': True, 
            'expense_id': expense.id,
            'expense_number': expense.expense_number,
            'message': message
        })
        
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

@expenses_bp.route('/api/delete/<int:expense_id>', methods=['DELETE'])
def delete_expense(expense_id):
    if 'user_id' not in session or session.get('user_role') != 'admin':
        return jsonify({'error': 'Unauthorized'}), 401

    try:
        expense = Expense.query.get_or_404(expense_id)
        
        # Find and delete the associated account transaction
        AccountTransaction.query.filter_by(reference_type='expense', reference_id=expense.id).delete()
        
        db.session.delete(expense)
        db.session.commit()
        
        return jsonify({'success': True, 'message': 'Expense deleted successfully'})
        
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500

@expenses_bp.route('/api/get-expense/<int:expense_id>')
def get_expense(expense_id):
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    expense = Expense.query.get_or_404(expense_id)
    
    return jsonify({
        'id': expense.id,
        'expense_number': expense.expense_number,
        'category_id': expense.category_id,
        'category_name': expense.category.name,
        'amount': float(expense.amount),
        'description': expense.description,
        'payment_method': expense.payment_method,
        'reference_number': expense.reference_number or '',
        'expense_date': expense.expense_date.isoformat(),
        'notes': expense.notes or '',
        'is_recurring': expense.is_recurring,
        'recurrence_interval': expense.recurrence_interval,
        'next_due_date': expense.next_due_date.isoformat() if expense.next_due_date else None,
        'status': expense.status
    })

@expenses_bp.route('/api/stats')
def get_expense_stats():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
        
    try:
        now = datetime.now()
        today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        
        # Calculate start of week (Monday)
        week_start = now - timedelta(days=now.weekday())
        week_start = week_start.replace(hour=0, minute=0, second=0, microsecond=0)
        
        # Today's Total
        today_total = db.session.query(func.sum(Expense.amount)).filter(
            Expense.expense_date >= today_start,
            Expense.is_recurring == False
        ).scalar() or 0
        
        # Weekly Total
        week_total = db.session.query(func.sum(Expense.amount)).filter(
            Expense.expense_date >= week_start,
            Expense.is_recurring == False
        ).scalar() or 0
        
        # Monthly Total
        month_total = db.session.query(func.sum(Expense.amount)).filter(
            Expense.expense_date >= month_start,
            Expense.is_recurring == False
        ).scalar() or 0
        
        # Top Categories (This Month)
        top_categories = db.session.query(
            ExpenseCategory.name, 
            func.sum(Expense.amount).label('total')
        ).join(Expense).filter(
            Expense.expense_date >= month_start,
            Expense.is_recurring == False
        ).group_by(ExpenseCategory.name).order_by(text('total DESC')).limit(5).all()
        
        return jsonify({
            'today': float(today_total),
            'week': float(week_total),
            'month': float(month_total),
            'top_categories': [{'name': c[0], 'total': float(c[1])} for c in top_categories]
        })
        
    except Exception as e:
        print(f"Error getting stats: {e}")
        return jsonify({'error': str(e)}), 500

@expenses_bp.route('/api/categories')
def get_categories():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    categories = ExpenseCategory.query.filter_by(is_active=True).all()
    results = []
    
    for category in categories:
        results.append({
            'id': category.id,
            'name': category.name,
            'description': category.description or ''
        })
    
    return jsonify(results)

@expenses_bp.route('/api/save-category', methods=['POST'])
def save_category():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    try:
        data = request.get_json()
        
        category = ExpenseCategory(
            name=data['name'],
            description=data.get('description', '')
        )
        
        db.session.add(category)
        db.session.commit()
        
        return jsonify({
            'success': True,
            'category_id': category.id,
            'message': 'Category saved successfully'
        })
        
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

@expenses_bp.route('/receipt/<int:expense_id>')
def expense_receipt(expense_id):
    if 'user_id' not in session:
        return redirect(url_for('auth.login'))
    
    expense = Expense.query.get_or_404(expense_id)
    format_type = request.args.get('format', 'thermal')  # default to thermal

    return render_template('expense_receipt.html', expense=expense)

@expenses_bp.route('/monthly')
def monthly_expenses():
    if 'user_id' not in session:
        return redirect(url_for('auth.login'))
    return render_template('monthly_expenses.html')

@expenses_bp.route('/api/monthly-summary')
def get_monthly_summary():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    try:
        month = request.args.get('month', type=int)
        year = request.args.get('year', type=int)
        
        if not month or not year:
            today = datetime.now()
            month = today.month
            year = today.year
            
        # Get start and end date of the month
        import calendar
        num_days = calendar.monthrange(year, month)[1]
        start_date = datetime(year, month, 1)
        end_date = datetime(year, month, num_days, 23, 59, 59)
        
        # Query expenses for the month
        expenses = Expense.query.filter(
            and_(
                Expense.expense_date >= start_date,
                Expense.expense_date <= end_date
            )
        ).all()
        
        total_amount = sum(e.amount for e in expenses)
        daily_average = total_amount / num_days if num_days > 0 else 0
        
        # Category breakdown
        category_totals = {}
        for e in expenses:
            cat_name = e.category.name if e.category else 'Uncategorized'
            category_totals[cat_name] = category_totals.get(cat_name, 0) + float(e.amount)
            
        # Sort categories by amount
        sorted_categories = sorted(category_totals.items(), key=lambda x: x[1], reverse=True)
        
        # Daily trend
        daily_totals = {}
        for day in range(1, num_days + 1):
            daily_totals[day] = 0
            
        for e in expenses:
            day = e.expense_date.day
            daily_totals[day] += float(e.amount)
            
        # Top Expense
        top_expense = None
        if expenses:
            top_exp_obj = max(expenses, key=lambda x: x.amount)
            top_expense = {
                'description': top_exp_obj.description,
                'amount': float(top_exp_obj.amount),
                'date': top_exp_obj.expense_date.strftime('%Y-%m-%d')
            }

        return jsonify({
            'period': f"{calendar.month_name[month]} {year}",
            'total_amount': float(total_amount),
            'daily_average': float(daily_average),
            'category_breakdown': [{'name': k, 'amount': v} for k, v in sorted_categories],
            'daily_trend': [{'day': k, 'amount': v} for k, v in daily_totals.items()],
            'top_expense': top_expense,
            'expense_count': len(expenses)
        })
        
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@expenses_bp.route('/api/monthly-expenses', methods=['GET'])
def list_monthly_expenses():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    try:
        month = request.args.get('month', type=int)
        year = request.args.get('year', type=int)
        status = request.args.get('status', 'all')
        
        if not month or not year:
            return jsonify({'error': 'Month and Year are required'}), 400
            
        import calendar
        num_days = calendar.monthrange(year, month)[1]
        start_date = datetime(year, month, 1)
        end_date = datetime(year, month, num_days, 23, 59, 59)
        
        query = Expense.query.filter(
            and_(
                Expense.expense_date >= start_date,
                Expense.expense_date <= end_date,
                Expense.expense_type == 'monthly'  # Only monthly planner expenses
            )
        )
        
        if status != 'all':
            query = query.filter(Expense.status == status)
            
        expenses = query.order_by(Expense.expense_date).all()
        
        results = []
        for exp in expenses:
            results.append({
                'id': exp.id,
                'description': exp.description,
                'category': exp.category.name if exp.category else 'Uncategorized',
                'amount': float(exp.amount),
                'paid_amount': float(exp.paid_amount or 0),
                'due_date': exp.expense_date.day, # Just the day part for display
                'full_date': exp.expense_date.strftime('%Y-%m-%d'),
                'type': 'Recursive' if exp.is_recurring else 'One-Time',
                'is_recurring': exp.is_recurring,
                'recurrence_months': exp.recurrence_months,
                'status': exp.status
            })
            
        return jsonify(results)
        
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@expenses_bp.route('/api/monthly-expenses', methods=['POST'])
def add_monthly_expense():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
        
    try:
        data = request.get_json()
        category_name = data.get('category_name')
        description = data.get('description')
        amount = float(data.get('amount'))
        due_day = int(data.get('due_day')) # Day of month (1-31)
        start_month = int(data.get('start_month'))
        start_year = int(data.get('start_year'))
        is_recursive = data.get('is_recursive', False)
        recurrence_months = int(data.get('recurrence_months', 1)) if is_recursive else 1
        
        # Get/Create Category
        category = ExpenseCategory.query.filter_by(name=category_name).first()
        if not category:
            category = ExpenseCategory(name=category_name)
            db.session.add(category)
            db.session.flush()
            
        expenses_created = 0
        current_month = start_month
        current_year = start_year
        
        import calendar
        
        for i in range(recurrence_months):
            # Calculate date
            # Handle month overflow
            while current_month > 12:
                current_month -= 12
                current_year += 1
                
            # Handle valid days (e.g., Feb 30 -> Feb 28)
            max_days = calendar.monthrange(current_year, current_month)[1]
            day = min(due_day, max_days)
            expense_date = datetime(current_year, current_month, day)
            
            # Generate Expense Number
            last_expense = Expense.query.order_by(Expense.id.desc()).first()
            if last_expense and last_expense.expense_number.startswith('EXP'):
                last_number = int(last_expense.expense_number.replace('EXP', ''))
                expense_number = f'EXP{last_number + 1:06d}'
            else:
                expense_number = f'EXP{int(datetime.now().timestamp())}' # Fallback
            
            expense = Expense(
                expense_number=expense_number,
                category_id=category.id,
                amount=amount,
                description=description,
                expense_date=expense_date,
                notes=f"Monthly Expense - {expense_date.strftime('%B %Y')}",
                user_id=session['user_id'],
                is_recurring=is_recursive,
                status='pending',
                expense_type='monthly',
                recurrence_months=recurrence_months,
                paid_amount=0
            )
            
            db.session.add(expense)
            expenses_created += 1
            
            current_month += 1
            
        db.session.commit()
        return jsonify({'success': True, 'message': f'{expenses_created} expense records created'})
        
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500

@expenses_bp.route('/api/pay-expense', methods=['POST'])
def pay_expense():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
        
    try:
        data = request.get_json()
        expense_id = data.get('expense_id')
        amount_paid = float(data.get('amount'))
        payment_date_str = data.get('date')
        
        expense = Expense.query.get_or_404(expense_id)
        
        # Update Expense
        expense.paid_amount = (expense.paid_amount or 0) + amount_paid
        
        if expense.paid_amount >= expense.amount:
            expense.status = 'paid'
        else:
            expense.status = 'partial'
            
        # Record Transaction
        transaction = AccountTransaction(
            transaction_type='cash_out',
            amount=amount_paid,
            description=f"Payment for Expense: {expense.description}",
            reference_type='expense_payment',
            reference_id=expense.id,
            transaction_date=datetime.strptime(payment_date_str, '%Y-%m-%d'),
            user_id=session['user_id']
        )
        db.session.add(transaction)
        
        db.session.commit()
        return jsonify({'success': True, 'message': 'Payment recorded'})
        
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 500
