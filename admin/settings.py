import os
import subprocess
from flask import Blueprint, render_template, request, jsonify, flash, redirect, url_for, session, current_app, send_from_directory
from models import BusinessSettings
from extensions import db
from datetime import datetime
import shutil
import glob

def get_mysql_cmd(cmd_name):
    if shutil.which(cmd_name):
        return cmd_name
    common_paths = [
        r'C:\xampp\mysql\bin',
        r'D:\xampp\mysql\bin',
        r'E:\xampp\mysql\bin',
        r'C:\wamp64\bin\mysql\*\bin',
        r'C:\Program Files\MySQL\MySQL Server *\bin',
        r'C:\Program Files\MariaDB *\bin'
    ]
    for path_pattern in common_paths:
        for path in glob.glob(path_pattern):
            full_path = os.path.join(path, f"{cmd_name}.exe")
            if os.path.exists(full_path):
                return f'"{full_path}"'
    return cmd_name

settings_bp = Blueprint('settings', __name__)

@settings_bp.route('/')
def index():
    if 'user_id' not in session:
        return redirect(url_for('auth.login'))
    
    settings = BusinessSettings.query.first()
    if not settings:
        # Create default settings
        settings = BusinessSettings()
        db.session.add(settings)
        db.session.commit()
    
    return render_template('settings.html', settings=settings)

@settings_bp.route('/api/settings')
def get_settings():
    if 'user_id' not in session:
        return jsonify({'error': 'Unauthorized'}), 401
    
    settings = BusinessSettings.query.first()
    if not settings:
        # Create default settings
        settings = BusinessSettings()
        db.session.add(settings)
        db.session.commit()
    
    return jsonify({
        'business_name': settings.business_name,
        'address': settings.address or '',
        'phone': settings.phone or '',
        'email': settings.email or '',
        'tax_rate': float(settings.tax_rate),
        'currency': settings.currency,
        'invoice_prefix': settings.invoice_prefix,
        'purchase_prefix': settings.purchase_prefix,
        'receipt_footer': settings.receipt_footer
    })

@settings_bp.route('/api/save-settings', methods=['POST'])
def save_settings():
    if 'user_id' not in session or session.get('user_role') != 'admin':
        return jsonify({'error': 'Unauthorized'}), 401
    
    try:
        data = request.get_json()
        
        settings = BusinessSettings.query.first()
        if not settings:
            settings = BusinessSettings()
            db.session.add(settings)
        
        settings.address = data.get('address', '')
        settings.phone = data.get('phone', '')
        settings.email = data.get('email', '')
        settings.tax_rate = data['tax_rate']
        settings.currency = data['currency']
        settings.invoice_prefix = data['invoice_prefix']
        settings.purchase_prefix = data['purchase_prefix']
        
        db.session.commit()
        
        return jsonify({
            'success': True,
            'message': 'Settings saved successfully'
        })
        
    except Exception as e:
        db.session.rollback()
        return jsonify({'error': str(e)}), 400

@settings_bp.route('/api/backup-database', methods=['POST'])
def backup_database():
    if 'user_id' not in session or session.get('user_role') != 'admin':
        return jsonify({'error': 'Unauthorized'}), 401

    try:
        # Get the database URI from the app config
        db_uri = current_app.config['SQLALCHEMY_DATABASE_URI']
        
        # Create backups directory if it doesn't exist
        backup_dir = os.path.abspath(os.path.join(current_app.root_path, '..', 'backups'))
        os.makedirs(backup_dir, exist_ok=True)
        
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")

        if db_uri.startswith('mysql'):
            # It's a MySQL database
            # Extract connection details
            # e.g., mysql+mysqlconnector://user:password@host/dbname
            import re
            match = re.search(r'mysql\+?[^:]*://([^:]+):([^@]+)@([^/]+)/(.*)', db_uri)
            if not match:
                raise Exception("Invalid MySQL URI format")
            
            user, password, host, dbname = match.groups()
            
            backup_filename = f"backup_{timestamp}.sql"
            backup_filepath = os.path.join(backup_dir, backup_filename)
            
            # Use mysqldump
            cmd_exec = get_mysql_cmd('mysqldump')
            mysqldump_cmd = f'{cmd_exec} -u{user} -p{password} -h{host} {dbname}'
            
            with open(backup_filepath, 'w') as f:
                process = subprocess.Popen(mysqldump_cmd, stdout=f, stderr=subprocess.PIPE, shell=True)
                _, stderr = process.communicate()
                
            if process.returncode != 0:
                raise Exception(f"mysqldump failed: {stderr.decode('utf-8')}")

        else:
            # Assume SQLite
            db_path = db_uri.replace('sqlite:///', '')
            db_path = os.path.abspath(db_path)
            
            backup_filename = f"backup_{timestamp}.db"
            backup_filepath = os.path.join(backup_dir, backup_filename)
            
            import shutil
            shutil.copy2(db_path, backup_filepath)
            
            if not os.path.exists(backup_filepath):
                raise Exception("Backup file was not created successfully")
        
        return send_from_directory(directory=backup_dir, path=backup_filename, as_attachment=True)

    except Exception as e:
        current_app.logger.error(f"Backup error: {e}")
        return jsonify({'error': str(e)}), 500

@settings_bp.route('/api/restore-database', methods=['POST'])
def restore_database():
    if 'user_id' not in session or session.get('user_role') != 'admin':
        return jsonify({'error': 'Unauthorized'}), 401

    try:
        if 'backup_file' not in request.files:
            return jsonify({'error': 'No file part'}), 400
            
        file = request.files['backup_file']
        if file.filename == '':
            return jsonify({'error': 'No selected file'}), 400
            
        if not (file.filename.endswith('.sql') or file.filename.endswith('.db')):
            return jsonify({'error': 'Invalid file format. Please upload a .sql or .db file.'}), 400

        # Save uploaded file temporarily
        temp_dir = os.path.abspath(os.path.join(current_app.root_path, '..', 'tmp'))
        os.makedirs(temp_dir, exist_ok=True)
        temp_path = os.path.join(temp_dir, file.filename)
        file.save(temp_path)

        db_uri = current_app.config['SQLALCHEMY_DATABASE_URI']
        
        if db_uri.startswith('mysql') and file.filename.endswith('.sql'):
            # Restore MySQL using mysql command line
            import re
            match = re.search(r'mysql\+?[^:]*://([^:]+):([^@]+)@([^/]+)/(.*)', db_uri)
            if not match:
                raise Exception("Invalid MySQL URI format")
            
            user, password, host, dbname = match.groups()
            
            cmd_exec = get_mysql_cmd('mysql')
            mysql_cmd = f'{cmd_exec} -u{user} -p{password} -h{host} {dbname}'
            
            with open(temp_path, 'r') as f:
                process = subprocess.Popen(mysql_cmd, stdin=f, stdout=subprocess.PIPE, stderr=subprocess.PIPE, shell=True)
                _, stderr = process.communicate()
                
            if process.returncode != 0:
                raise Exception(f"mysql restore failed: {stderr.decode('utf-8')}")

        elif db_uri.startswith('sqlite') and file.filename.endswith('.db'):
            # Restore SQLite by replacing the file
            db_path = db_uri.replace('sqlite:///', '')
            db_path = os.path.abspath(db_path)
            
            import shutil
            shutil.copy2(temp_path, db_path)
            
        else:
            raise Exception("Database type and backup file mismatch. Ensure you upload a .sql file for MySQL or a .db file for SQLite.")

        # Cleanup temp file
        if os.path.exists(temp_path):
            os.remove(temp_path)

        return jsonify({'success': True, 'message': 'Database restored successfully'})

    except Exception as e:
        current_app.logger.error(f"Restore error: {e}")
        return jsonify({'error': str(e)}), 500
