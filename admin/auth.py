from flask import Blueprint, render_template, request, redirect, url_for, session, flash, jsonify
from models import User
from extensions import db
from werkzeug.security import check_password_hash

auth_bp = Blueprint('auth', __name__)

@auth_bp.route('/login', methods=['GET', 'POST'])
def login():
    if request.method == 'POST':
        username = request.form.get('username')
        password = request.form.get('password')
        
        if not username or not password:
            flash('Please enter both username and password', 'error')
            return render_template('login.html')
        
        user = User.query.filter_by(username=username).first()
        
        if user and user.check_password(password) and user.is_active:
            session['user_id'] = user.id
            session['username'] = user.username
            session['user_role'] = user.role
            flash(f'Welcome back, {user.username}!', 'success')
            return redirect(url_for('admin.dashboard'))
        else:
            flash('Invalid username or password', 'error')
    
    return render_template('login.html')

@auth_bp.route('/logout')
def logout():
    session.clear()
    flash('You have been logged out successfully', 'info')
    return redirect(url_for('auth.login'))

@auth_bp.route('/check-session')
def check_session():
    if 'user_id' in session:
        return jsonify({'authenticated': True, 'user': session['username']})
    return jsonify({'authenticated': False})

# Create default admin user if none exists
def create_default_admin():
    try:
        if not User.query.filter_by(role='admin').first():
            admin = User(
                username='admin',
                email='admin@ahadautoz.com',
                role='admin'
            )
            admin.set_password('admin123')
            db.session.add(admin)
            db.session.commit()
            print("Default admin user created: admin/admin123")
    except Exception as e:
        print(f"Could not create default admin user: {e}")
        db.session.rollback()
