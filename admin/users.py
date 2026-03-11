from flask import Blueprint, render_template, request, redirect, url_for, session, flash, jsonify
from models import User
from extensions import db
from datetime import datetime, timezone

users_bp = Blueprint('users', __name__)

@users_bp.route('/')
def index():
    if 'user_id' not in session or session.get('user_role') != 'admin':
        return redirect(url_for('admin.dashboard'))
    
    users = User.query.all()
    return render_template('users.html', users=users)

@users_bp.route('/api/users')
def get_users():
    if 'user_id' not in session or session.get('user_role') != 'admin':
        return jsonify({'error': 'Unauthorized'}), 401
    
    users = User.query.all()
    results = []
    for user in users:
        results.append({
            'id': user.id,
            'username': user.username,
            'email': user.email,
            'role': user.role,
            'is_active': user.is_active,
            'created_at': user.created_at.isoformat()
        })
    
    return jsonify(results)

@users_bp.route('/api/user/<int:user_id>')
def get_user(user_id):
    if 'user_id' not in session or session.get('user_role') != 'admin':
        return jsonify({'error': 'Unauthorized'}), 401
    
    user = User.query.get_or_404(user_id)
    return jsonify({
        'id': user.id,
        'username': user.username,
        'email': user.email,
        'role': user.role,
        'is_active': user.is_active,
        'created_at': user.created_at.isoformat()
    })

@users_bp.route('/api/save-user', methods=['POST'])
def save_user():
    if 'user_id' not in session or session.get('user_role') != 'admin':
        return jsonify({'error': 'Unauthorized'}), 401
    
    try:
        data = request.get_json()
        
        if data.get('id'):
            # Update existing user
            user = User.query.get(data['id'])
            if not user:
                return jsonify({'error': 'User not found'}), 404
        else:
            # Create new user
            user = User()
            db.session.add(user)
        
        user.username = data['username']
        user.email = data['email']
        user.role = data['role']
        user.is_active = data.get('is_active', True)
        
        # Set password if provided
        if data.get('password'):
            user.set_password(data['password'])
        
        db.session.commit()
        
        return jsonify({
            'success': True,
            'user_id': user.id,
            'message': 'User saved successfully'
        })
        
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

@users_bp.route('/api/change-password', methods=['POST'])
def change_password():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    try:
        data = request.get_json()
        user_id = data.get('user_id', session['user_id'])
        
        # Only admin can change other users' passwords
        if user_id != session['user_id'] and session.get('user_role') != 'admin':
            return jsonify({'error': 'Unauthorized'}), 401
        
        user = User.query.get_or_404(user_id)
        
        # Verify current password if changing own password
        if user_id == session['user_id']:
            if not user.check_password(data['current_password']):
                return jsonify({'error': 'Current password is incorrect'}), 400
        
        user.set_password(data['new_password'])
        db.session.commit()
        
        return jsonify({
            'success': True,
            'message': 'Password changed successfully'
        })
        
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

@users_bp.route('/api/toggle-user-status', methods=['POST'])
def toggle_user_status():
    if 'user_id' not in session or session.get('user_role') != 'admin':
        return jsonify({'error': 'Unauthorized'}), 401
    
    try:
        data = request.get_json()
        user = User.query.get_or_404(data['user_id'])
        
        # Prevent admin from disabling themselves
        if user.id == session['user_id']:
            return jsonify({'error': 'Cannot disable your own account'}), 400
        
        user.is_active = not user.is_active
        db.session.commit()
        
        return jsonify({
            'success': True,
            'is_active': user.is_active,
            'message': f"User {'activated' if user.is_active else 'deactivated'} successfully"
        })
        
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400
