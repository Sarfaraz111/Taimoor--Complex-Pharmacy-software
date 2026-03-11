// AHAD AUTOZ POS System - Main JavaScript

// Global variables
let currentUser = null;
let sidebarCollapsed = false;

// Initialize application
document.addEventListener('DOMContentLoaded', function () {
    initializeApp();
    setupEventListeners();
    setupKeyboardShortcuts();
    checkUserSession();

    // Safety timeout for loading overlay - ensure it clears after max 5 seconds
    setTimeout(hideLoading, 5000);
});

// Listener for Electron global shortcuts
if (window.electronAPI) {
    window.electronAPI.onShortcut((shortcut) => {
        console.log('Shortcut received from Electron:', shortcut);
        const btn = document.querySelector(`[data-shortcut="${shortcut}"]`);
        if (btn) btn.click();
    });
}


// Initialize application
function initializeApp() {
    // Setup sidebar toggle
    const sidebarToggle = document.getElementById('sidebar-toggle');
    if (sidebarToggle) {
        sidebarToggle.addEventListener('click', toggleSidebar);
    }

    // Initialize tooltips
    const tooltipTriggerList = [].slice.call(document.querySelectorAll('[data-bs-toggle="tooltip"]'));
    tooltipTriggerList.map(function (tooltipTriggerEl) {
        return new bootstrap.Tooltip(tooltipTriggerEl);
    });

    // Set active menu item
    setActiveMenuItem();

    // Auto-hide alerts after 5 seconds
    setTimeout(function () {
        const alerts = document.querySelectorAll('.alert');
        alerts.forEach(function (alert) {
            const bsAlert = new bootstrap.Alert(alert);
            bsAlert.close();
        });
    }, 5000);
}

// Setup event listeners
function setupEventListeners() {
    // Global click handler for dynamic content
    document.addEventListener('click', function (e) {
        // Close dropdowns when clicking outside
        if (!e.target.closest('.dropdown')) {
            const openDropdowns = document.querySelectorAll('.dropdown-menu.show');
            openDropdowns.forEach(function (dropdown) {
                dropdown.classList.remove('show');
            });
        }

        // Close suggestion dropdowns when clicking outside
        if (!e.target.closest('.suggestions-dropdown') && !e.target.closest('input')) {
            const suggestions = document.querySelectorAll('.suggestions-dropdown');
            suggestions.forEach(function (dropdown) {
                dropdown.style.display = 'none';
            });
        }
    });

    // Handle form submissions with loading states
    document.addEventListener('submit', function (e) {
        const form = e.target;
        if (form.tagName === 'FORM') {
            const submitBtn = form.querySelector('button[type="submit"]');
            if (submitBtn) {
                submitBtn.disabled = true;
                submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Processing...';

                // Re-enable after 5 seconds as fallback
                setTimeout(function () {
                    submitBtn.disabled = false;
                    submitBtn.innerHTML = submitBtn.getAttribute('data-original-text') || 'Submit';
                }, 5000);
            }
        }
    });
}

// Setup keyboard shortcuts
function setupKeyboardShortcuts() {
    document.addEventListener('keydown', function (e) {
        // Prevent default browser shortcuts that might interfere
        if (e.ctrlKey || e.metaKey) {
            switch (e.key) {
                case 's':
                    e.preventDefault();
                    // Trigger save action if available
                    const saveBtn = document.querySelector('[data-shortcut="Ctrl+S"]');
                    if (saveBtn) saveBtn.click();
                    break;

                case 'n':
                    e.preventDefault();
                    // Trigger new action if available
                    const newBtn = document.querySelector('[data-shortcut="Ctrl+N"]');
                    if (newBtn) newBtn.click();
                    break;

                case 'p':
                    e.preventDefault();
                    // Trigger print action if available
                    const printBtn = document.querySelector('[data-shortcut="Ctrl+P"]');
                    if (printBtn) printBtn.click();
                    break;

                case 'f':
                    e.preventDefault();
                    // Focus on search field if available
                    const searchField = document.querySelector('input[type="search"], input[placeholder*="search"], input[placeholder*="Search"]');
                    if (searchField) searchField.focus();
                    break;
            }
        }

        // Escape key shortcuts
        if (e.key === 'Escape') {
            // Close modals
            const openModals = document.querySelectorAll('.modal.show');
            openModals.forEach(function (modal) {
                bootstrap.Modal.getInstance(modal).hide();
            });

            // Close dropdowns
            const openDropdowns = document.querySelectorAll('.dropdown-menu.show');
            openDropdowns.forEach(function (dropdown) {
                dropdown.classList.remove('show');
            });
        }

        // F-key shortcuts
        switch (e.key) {
            case 'F1':
                e.preventDefault();
                // Show help or go to dashboard
                window.location.href = '/';
                break;

            case 'F2':
                e.preventDefault();
                // Go to sales
                window.location.href = '/sales/new';
                break;

            case 'F3':
                e.preventDefault();
                // Go to purchases
                window.location.href = '/purchases/new';
                break;

            case 'F4':
                e.preventDefault();
                // Go to inventory
                window.location.href = '/inventory/';
                break;
        }
    });
}

// Sidebar functions
function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    const mainContent = document.getElementById('main-content');

    if (sidebar && mainContent) {
        sidebarCollapsed = !sidebarCollapsed;

        if (sidebarCollapsed) {
            sidebar.classList.add('collapsed');
            mainContent.classList.add('expanded');
        } else {
            sidebar.classList.remove('collapsed');
            mainContent.classList.remove('expanded');
        }

        // Save state to localStorage
        localStorage.setItem('sidebarCollapsed', sidebarCollapsed);
    }
}

// Set active menu item based on current URL
function setActiveMenuItem() {
    const currentPath = window.location.pathname;
    const menuItems = document.querySelectorAll('.menu-item');

    menuItems.forEach(function (item) {
        item.classList.remove('active');

        const href = item.getAttribute('href');
        if (href && (currentPath === href || (href !== '/' && currentPath.startsWith(href)))) {
            item.classList.add('active');
        }
    });
}

// Toast notification system
function showToast(message, type = 'info', duration = 5000) {
    const toastContainer = document.getElementById('toast-container');
    if (!toastContainer) return;

    const toastId = 'toast-' + Date.now();
    const iconClass = getToastIcon(type);

    const toastHTML = `
        <div class="toast ${type}" role="alert" id="${toastId}" data-bs-autohide="true" data-bs-delay="${duration}">
            <div class="toast-header">
                <i class="${iconClass} me-2"></i>
                <strong class="me-auto">${getToastTitle(type)}</strong>
                <button type="button" class="btn-close" data-bs-dismiss="toast"></button>
            </div>
            <div class="toast-body">
                ${message}
            </div>
        </div>
    `;

    toastContainer.insertAdjacentHTML('beforeend', toastHTML);

    const toastElement = document.getElementById(toastId);
    const toast = new bootstrap.Toast(toastElement);
    toast.show();

    // Remove toast element after it's hidden
    toastElement.addEventListener('hidden.bs.toast', function () {
        toastElement.remove();
    });
}

function getToastIcon(type) {
    const icons = {
        'success': 'fas fa-check-circle text-success',
        'error': 'fas fa-exclamation-circle text-danger',
        'warning': 'fas fa-exclamation-triangle text-warning',
        'info': 'fas fa-info-circle text-info'
    };
    return icons[type] || icons['info'];
}

function getToastTitle(type) {
    const titles = {
        'success': 'Success',
        'error': 'Error',
        'warning': 'Warning',
        'info': 'Information'
    };
    return titles[type] || titles['info'];
}

// Loading overlay functions
function showLoading() {
    const overlay = document.getElementById('loading-overlay');
    if (overlay) {
        overlay.classList.add('show');
        // Auto-hide after 10 seconds as absolute safety measure
        setTimeout(hideLoading, 10000);
    }
}


function hideLoading() {
    const overlay = document.getElementById('loading-overlay');
    if (overlay) {
        overlay.classList.remove('show');
    }
}

// Utility functions
function formatCurrency(amount, currency = 'PKR') {
    return `${currency} ${parseFloat(amount).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    })}`;
}

function formatNumber(number, decimals = 0) {
    return parseFloat(number).toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    });
}

function formatDate(dateString) {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-GB');
}

function formatDateTime(dateString) {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-GB') + ' ' + date.toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit'
    });
}

// Form validation helpers
function validateRequired(fields) {
    let isValid = true;
    const errors = [];

    fields.forEach(function (field) {
        const element = typeof field === 'string' ? document.getElementById(field) : field;
        const fieldName = element.getAttribute('data-name') || element.name || element.id;

        if (!element.value.trim()) {
            isValid = false;
            errors.push(`${fieldName} is required`);
            element.classList.add('is-invalid');
        } else {
            element.classList.remove('is-invalid');
        }
    });

    if (!isValid) {
        showToast(errors.join('<br>'), 'error');
    }

    return isValid;
}

function validateEmail(email) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
}

function validatePhone(phone) {
    const phoneRegex = /^[\d\s\-\+\(\)]+$/;
    return phoneRegex.test(phone) && phone.replace(/\D/g, '').length >= 10;
}

// AJAX helper functions
function makeRequest(url, options = {}) {
    const defaultOptions = {
        method: 'GET',
        headers: {
            'Content-Type': 'application/json',
        }
    };

    const finalOptions = { ...defaultOptions, ...options };

    return fetch(url, finalOptions)
        .then(response => {
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            return response.json();
        })
        .catch(error => {
            console.error('Request failed:', error);
            showToast('Request failed: ' + error.message, 'error');
            throw error;
        });
}

// Pagination helper
function updatePagination(currentPage, totalPages, loadFunction) {
    const pagination = document.getElementById('pagination');
    if (!pagination) return;

    pagination.innerHTML = '';

    if (totalPages <= 1) return;

    // Previous button
    const prevClass = currentPage === 1 ? 'disabled' : '';
    pagination.innerHTML += `
        <li class="page-item ${prevClass}">
            <a class="page-link" href="#" onclick="if(${currentPage > 1}) ${loadFunction.name}(${currentPage - 1})">Previous</a>
        </li>
    `;

    // Page numbers
    const startPage = Math.max(1, currentPage - 2);
    const endPage = Math.min(totalPages, currentPage + 2);

    if (startPage > 1) {
        pagination.innerHTML += `
            <li class="page-item">
                <a class="page-link" href="#" onclick="${loadFunction.name}(1)">1</a>
            </li>
        `;
        if (startPage > 2) {
            pagination.innerHTML += `<li class="page-item disabled"><span class="page-link">...</span></li>`;
        }
    }

    for (let i = startPage; i <= endPage; i++) {
        const activeClass = i === currentPage ? 'active' : '';
        pagination.innerHTML += `
            <li class="page-item ${activeClass}">
                <a class="page-link" href="#" onclick="${loadFunction.name}(${i})">${i}</a>
            </li>
        `;
    }

    if (endPage < totalPages) {
        if (endPage < totalPages - 1) {
            pagination.innerHTML += `<li class="page-item disabled"><span class="page-link">...</span></li>`;
        }
        pagination.innerHTML += `
            <li class="page-item">
                <a class="page-link" href="#" onclick="${loadFunction.name}(${totalPages})">${totalPages}</a>
            </li>
        `;
    }

    // Next button
    const nextClass = currentPage === totalPages ? 'disabled' : '';
    pagination.innerHTML += `
        <li class="page-item ${nextClass}">
            <a class="page-link" href="#" onclick="if(${currentPage < totalPages}) ${loadFunction.name}(${currentPage + 1})">Next</a>
        </li>
    `;
}

// Search and suggestions helper
function setupSearchSuggestions(inputId, suggestionsId, searchFunction, selectFunction) {
    const input = document.getElementById(inputId);
    const suggestions = document.getElementById(suggestionsId);

    if (!input || !suggestions) return;

    let searchTimeout;
    let selectedIndex = -1;

    input.addEventListener('input', function () {
        clearTimeout(searchTimeout);
        const query = this.value.trim();

        if (query.length < 2) {
            suggestions.style.display = 'none';
            return;
        }

        searchTimeout = setTimeout(function () {
            searchFunction(query).then(function (results) {
                displaySuggestions(results, suggestions, selectFunction);
            });
        }, 300);
    });

    input.addEventListener('keydown', function (e) {
        const items = suggestions.querySelectorAll('.suggestion-item');

        switch (e.key) {
            case 'ArrowDown':
                e.preventDefault();
                selectedIndex = Math.min(selectedIndex + 1, items.length - 1);
                updateSelection(items, selectedIndex);
                break;

            case 'ArrowUp':
                e.preventDefault();
                selectedIndex = Math.max(selectedIndex - 1, -1);
                updateSelection(items, selectedIndex);
                break;

            case 'Enter':
                e.preventDefault();
                if (selectedIndex >= 0 && items[selectedIndex]) {
                    items[selectedIndex].click();
                }
                break;

            case 'Escape':
                suggestions.style.display = 'none';
                selectedIndex = -1;
                break;
        }
    });
}

function displaySuggestions(results, container, selectFunction) {
    container.innerHTML = '';

    if (results.length === 0) {
        container.innerHTML = '<div class="suggestion-item">No results found</div>';
        container.style.display = 'block';
        return;
    }

    results.forEach(function (item, index) {
        const div = document.createElement('div');
        div.className = 'suggestion-item';
        div.innerHTML = formatSuggestionItem(item);
        div.addEventListener('click', function () {
            selectFunction(item);
            container.style.display = 'none';
        });
        container.appendChild(div);
    });

    container.style.display = 'block';
}

function updateSelection(items, selectedIndex) {
    items.forEach(function (item, index) {
        if (index === selectedIndex) {
            item.classList.add('active');
        } else {
            item.classList.remove('active');
        }
    });
}

function formatSuggestionItem(item) {
    // This will be overridden by specific modules
    return item.name || item.toString();
}

// User session management
function checkUserSession() {
    fetch('/auth/check-session')
        .then(response => response.json())
        .then(data => {
            if (!data.authenticated && window.location.pathname !== '/auth/login') {
                window.location.href = '/auth/login';
            } else {
                currentUser = data.user;
            }
        })
        .catch(error => {
            console.error('Session check failed:', error);
        });
}

// Change password functionality
function changePassword() {
    const modal = new bootstrap.Modal(document.getElementById('changePasswordModal') || createChangePasswordModal());
    modal.show();
}

function createChangePasswordModal() {
    const modalHTML = `
        <div class="modal fade" id="changePasswordModal" tabindex="-1">
            <div class="modal-dialog">
                <div class="modal-content">
                    <div class="modal-header">
                        <h5 class="modal-title">Change Password</h5>
                        <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                    </div>
                    <div class="modal-body">
                        <form id="change-password-form">
                            <div class="mb-3">
                                <label class="form-label">Current Password</label>
                                <input type="password" class="form-control" id="current-password" required>
                            </div>
                            <div class="mb-3">
                                <label class="form-label">New Password</label>
                                <input type="password" class="form-control" id="new-password" required>
                            </div>
                            <div class="mb-3">
                                <label class="form-label">Confirm New Password</label>
                                <input type="password" class="form-control" id="confirm-password" required>
                            </div>
                        </form>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancel</button>
                        <button type="button" class="btn btn-primary" onclick="submitPasswordChange()">Change Password</button>
                    </div>
                </div>
            </div>
        </div>
    `;

    document.body.insertAdjacentHTML('beforeend', modalHTML);
    return document.getElementById('changePasswordModal');
}

function submitPasswordChange() {
    const currentPassword = document.getElementById('current-password').value;
    const newPassword = document.getElementById('new-password').value;
    const confirmPassword = document.getElementById('confirm-password').value;

    if (!currentPassword || !newPassword || !confirmPassword) {
        showToast('Please fill in all fields', 'error');
        return;
    }

    if (newPassword !== confirmPassword) {
        showToast('New passwords do not match', 'error');
        return;
    }

    if (newPassword.length < 6) {
        showToast('Password must be at least 6 characters long', 'error');
        return;
    }

    showLoading();

    fetch('/users/api/change-password', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            current_password: currentPassword,
            new_password: newPassword
        })
    })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                showToast(data.message, 'success');
                bootstrap.Modal.getInstance(document.getElementById('changePasswordModal')).hide();
                document.getElementById('change-password-form').reset();
            } else {
                showToast(data.error || 'Error changing password', 'error');
            }
            hideLoading();
        })
        .catch(error => {
            console.error('Error changing password:', error);
            showToast('Error changing password', 'error');
            hideLoading();
        });
}

// Auto-save functionality for forms
function setupAutoSave(formId, saveFunction, interval = 30000) {
    const form = document.getElementById(formId);
    if (!form) return;

    let autoSaveInterval;
    let hasChanges = false;

    // Track changes
    form.addEventListener('input', function () {
        hasChanges = true;

        if (!autoSaveInterval) {
            autoSaveInterval = setInterval(function () {
                if (hasChanges) {
                    saveFunction(true); // true indicates auto-save
                    hasChanges = false;
                }
            }, interval);
        }
    });

    // Clear interval when form is submitted
    form.addEventListener('submit', function () {
        if (autoSaveInterval) {
            clearInterval(autoSaveInterval);
            autoSaveInterval = null;
        }
        hasChanges = false;
    });
}

// Print functionality
function printElement(elementId) {
    const element = document.getElementById(elementId);
    if (!element) return;

    const printWindow = window.open('', '_blank');
    printWindow.document.write(`
        <html>
            <head>
                <title>Print</title>
                <style>
                    body { font-family: Arial, sans-serif; margin: 20px; }
                    table { width: 100%; border-collapse: collapse; }
                    th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
                    th { background-color: #f2f2f2; }
                    @media print { body { margin: 0; } }
                </style>
            </head>
            <body>
                ${element.innerHTML}
            </body>
        </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
    printWindow.close();
}

// Export functionality
function exportToCSV(data, filename) {
    const csv = convertToCSV(data);
    downloadFile(csv, filename + '.csv', 'text/csv');
}

function convertToCSV(data) {
    if (!data || data.length === 0) return '';

    const headers = Object.keys(data[0]);
    const csvHeaders = headers.join(',');

    const csvRows = data.map(row => {
        return headers.map(header => {
            const value = row[header];
            return typeof value === 'string' ? `"${value.replace(/"/g, '""')}"` : value;
        }).join(',');
    });

    return [csvHeaders, ...csvRows].join('\n');
}

function downloadFile(content, filename, contentType) {
    const blob = new Blob([content], { type: contentType });
    const url = window.URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    window.URL.revokeObjectURL(url);
}

// Initialize sidebar state from localStorage
document.addEventListener('DOMContentLoaded', function () {
    const savedState = localStorage.getItem('sidebarCollapsed');
    if (savedState === 'true') {
        toggleSidebar();
    }
});

// Cleanup and error handling
window.addEventListener('error', function (e) {
    console.error('Global error:', e.error);
    hideLoading(); // Hide loading overlay on any error
});

window.addEventListener('unhandledrejection', function (e) {
    console.error('Unhandled promise rejection:', e.reason);
    hideLoading(); // Hide loading overlay on any error
});
