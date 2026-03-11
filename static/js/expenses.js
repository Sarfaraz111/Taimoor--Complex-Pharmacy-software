
// Expense Management JavaScript

let currentPage = 1;

document.addEventListener('DOMContentLoaded', function () {
    loadExpenses();
    loadCategories();

    // Set default date to today in local timezone
    const today = new Date();
    // Format as YYYY-MM-DDThh:mm in local timezone
    const localDate = new Date(today.getTime() - (today.getTimezoneOffset() * 60000)).toISOString().slice(0, 16);
    document.getElementById('expense-date').value = localDate;
});

function loadExpenses(page = 1) {
    const category = document.getElementById('filter-category').value;
    const dateFrom = document.getElementById('filter-date-from').value;
    const dateTo = document.getElementById('filter-date-to').value;


    let url = `/expenses/api/expenses?page=${page}`;
    if (category) url += `&category=${encodeURIComponent(category)}`;
    if (dateFrom) url += `&date_from=${dateFrom}T00:00:00`;
    if (dateTo) url += `&date_to=${dateTo}T23:59:59`;

    // Show loading state
    const tbody = document.getElementById('expenses-tbody');
    tbody.innerHTML = '<tr><td colspan="6" class="text-center"><i class="fas fa-spinner fa-spin"></i> Loading expenses...</td></tr>';

    fetch(url)
        .then(response => {
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            return response.text().then(text => {
                try {
                    return JSON.parse(text);
                } catch (e) {
                    console.error('Response text:', text);
                    throw new Error('Invalid JSON response from server');
                }
            });
        })
        .then(data => {
            if (data.error) {
                showAlert('Error loading expenses: ' + data.error, 'danger');
                tbody.innerHTML = '<tr><td colspan="6" class="text-center text-danger">Error loading expenses</td></tr>';
                return;
            }

            displayExpenses(data.expenses);
            displayPagination(data.current_page, data.pages);
            currentPage = data.current_page;
            loadExpenseStats(); // Refresh stats
        })
        .catch(error => {
            console.error('Error:', error);
            showAlert('Error loading expenses: ' + error.message, 'danger');
            tbody.innerHTML = '<tr><td colspan="6" class="text-center text-danger">Failed to load expenses</td></tr>';
        });
}

function loadExpenseStats() {
    fetch('/expenses/api/stats')
        .then(response => response.json())
        .then(data => {
            if (data.error) {
                console.error('Error loading stats:', data.error);
                return;
            }
            document.getElementById('stats-today').textContent = formatCurrency(data.today);
            document.getElementById('stats-week').textContent = formatCurrency(data.week);
            document.getElementById('stats-month').textContent = formatCurrency(data.month);

            if (data.top_categories && data.top_categories.length > 0) {
                const top = data.top_categories[0];
                document.getElementById('stats-top-category').textContent = `${top.name} (${formatCurrency(top.total)})`;
            } else {
                document.getElementById('stats-top-category').textContent = '-';
            }
        })
        .catch(error => console.error('Error fetching stats:', error));
}

function displayExpenses(expenses) {
    const tbody = document.getElementById('expenses-tbody');
    tbody.innerHTML = '';

    if (!expenses || expenses.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted">No expenses found</td></tr>';
        return;
    }

    expenses.forEach(expense => {
        const row = document.createElement('tr');
        const expenseDate = new Date(expense.expense_date);
        const localExpenseDate = new Date(expenseDate.getTime() - (expenseDate.getTimezoneOffset() * 60000));
        row.innerHTML = `
            <td>${localExpenseDate.toLocaleString()}</td>
            <td><span class="badge bg-secondary">${expense.category}</span></td>
            <td>${expense.description}</td>
            <td><strong class="text-danger">${formatCurrency(expense.amount)}</strong></td>
            <td>
                ${expense.user}
            </td>
            <td>
                <div class="btn-group btn-group-sm" role="group">
                    <button type="button" class="btn btn-outline-info" onclick="viewExpense(${expense.id})" title="View">
                        <i class="fas fa-eye"></i>
                    </button>
                    <button type="button" class="btn btn-outline-warning" onclick="editExpense(${expense.id})" title="Edit">
                        <i class="fas fa-edit"></i>
                    </button>
                    <button type="button" class="btn btn-outline-danger" onclick="deleteExpense(${expense.id})" title="Delete">
                        <i class="fas fa-trash"></i>
                    </button>
                </div>
            </td>
        `;
        tbody.appendChild(row);
    });
}

function displayPagination(currentPage, totalPages) {
    const pagination = document.getElementById('pagination');
    pagination.innerHTML = '';

    if (totalPages <= 1) return;

    // Previous button
    const prevLi = document.createElement('li');
    prevLi.className = `page-item ${currentPage === 1 ? 'disabled' : ''}`;
    prevLi.innerHTML = `<a class="page-link" href="#" onclick="loadExpenses(${currentPage - 1})">Previous</a>`;
    pagination.appendChild(prevLi);

    // Page numbers
    const startPage = Math.max(1, currentPage - 2);
    const endPage = Math.min(totalPages, currentPage + 2);

    if (startPage > 1) {
        const firstLi = document.createElement('li');
        firstLi.className = 'page-item';
        firstLi.innerHTML = `<a class="page-link" href="#" onclick="loadExpenses(1)">1</a>`;
        pagination.appendChild(firstLi);

        if (startPage > 2) {
            const ellipsisLi = document.createElement('li');
            ellipsisLi.className = 'page-item disabled';
            ellipsisLi.innerHTML = `<span class="page-link">...</span>`;
            pagination.appendChild(ellipsisLi);
        }
    }

    for (let i = startPage; i <= endPage; i++) {
        const li = document.createElement('li');
        li.className = `page-item ${i === currentPage ? 'active' : ''}`;
        li.innerHTML = `<a class="page-link" href="#" onclick="loadExpenses(${i})">${i}</a>`;
        pagination.appendChild(li);
    }

    if (endPage < totalPages) {
        if (endPage < totalPages - 1) {
            const ellipsisLi = document.createElement('li');
            ellipsisLi.className = 'page-item disabled';
            ellipsisLi.innerHTML = `<span class="page-link">...</span>`;
            pagination.appendChild(ellipsisLi);
        }

        const lastLi = document.createElement('li');
        lastLi.className = 'page-item';
        lastLi.innerHTML = `<a class="page-link" href="#" onclick="loadExpenses(${totalPages})">${totalPages}</a>`;
        pagination.appendChild(lastLi);
    }

    // Next button
    const nextLi = document.createElement('li');
    nextLi.className = `page-item ${currentPage === totalPages ? 'disabled' : ''}`;
    nextLi.innerHTML = `<a class="page-link" href="#" onclick="loadExpenses(${currentPage + 1})">Next</a>`;
    pagination.appendChild(nextLi);
}

function loadCategories() {
    fetch('/expenses/api/categories')
        .then(response => {
            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }
            return response.text().then(text => {
                try {
                    return JSON.parse(text);
                } catch (e) {
                    console.error('Categories response text:', text);
                    throw new Error('Invalid JSON response for categories');
                }
            });
        })
        .then(categories => {
            const select = document.getElementById('filter-category');
            const datalist = document.getElementById('category-list');

            // Clear existing options except "All Categories"
            select.innerHTML = '<option value="">All Categories</option>';
            datalist.innerHTML = '';

            categories.forEach(category => {
                // Add to filter dropdown
                const option = document.createElement('option');
                option.value = category.name;
                option.textContent = category.name;
                select.appendChild(option);

                // Add to datalist for form
                const datalistOption = document.createElement('option');
                datalistOption.value = category.name;
                datalist.appendChild(datalistOption);
            });
        })
        .catch(error => {
            console.error('Error loading categories:', error);
            showAlert('Error loading categories: ' + error.message, 'warning');
        });
}

function applyFilters() {
    loadExpenses(1);
}

function saveExpense() {
    const expenseId = document.getElementById('expenseId').value;
    const category = document.getElementById('category').value.trim();
    const description = document.getElementById('description').value.trim();
    const amount = parseFloat(document.getElementById('amount').value);
    // Get the datetime-local input value and convert to ISO string in local timezone
    const expenseDateInput = document.getElementById('expense-date').value;
    const expenseDate = new Date(expenseDateInput);
    // Convert to ISO string in local timezone
    const localExpenseDate = new Date(expenseDate.getTime() - (expenseDate.getTimezoneOffset() * 60000)).toISOString();
    const notes = document.getElementById('notes').value.trim();



    if (!category || !description || isNaN(amount) || !expenseDate) {
        showAlert('Please fill in all required fields.', 'warning');
        return;
    }

    const data = {
        id: expenseId || null,
        category: category,
        description: description,
        amount: amount,
        expense_date: localExpenseDate,
        notes: notes,
        notes: notes,
        is_recurring: false
    };

    fetch('/expenses/api/save', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(data)
    })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                showAlert(data.message, 'success');
                const modal = bootstrap.Modal.getInstance(document.getElementById('expenseModal'));
                modal.hide();
                loadExpenses(currentPage);
            } else {
                showAlert(data.error || 'Failed to save expense.', 'error');
            }
        })
        .catch(error => {
            console.error('Error saving expense:', error);
            showAlert('An error occurred while saving the expense.', 'error');
        });
}

function resetExpenseForm() {
    document.getElementById('expense-form').reset();
    document.getElementById('expenseId').value = '';
    document.getElementById('expenseModalTitle').textContent = 'Add Expense';
    document.getElementById('expenseModalTitle').textContent = 'Add Expense';
    const today = new Date();
    document.getElementById('expense-date').value = today.toISOString().slice(0, 16);
}

// Reset form when modal is closed
document.getElementById('expenseModal').addEventListener('hidden.bs.modal', function () {
    resetExpenseForm();
});

function viewExpense(expenseId) {
    fetch(`/expenses/api/get-expense/${expenseId}`)
        .then(response => response.json())
        .then(data => {
            if (data.error) {
                showAlert(data.error, 'error');
                return;
            }
            let details = `
                <p><strong>Expense #:</strong> ${data.expense_number}</p>
                <p><strong>Category:</strong> ${data.category_name}</p>
                <p><strong>Amount:</strong> ${formatCurrency(data.amount)}</p>
                <p><strong>Date:</strong> ${new Date(data.expense_date).toLocaleString()}</p>
                <p><strong>Description:</strong> ${data.description}</p>

                <p><strong>Notes:</strong> ${data.notes || 'N/A'}</p>
            `;
            document.getElementById('expenseDetailsContent').innerHTML = details;
            const expenseModal = new bootstrap.Modal(document.getElementById('expenseDetailsModal'));
            expenseModal.show();
        })
        .catch(error => {
            console.error('Error fetching expense details:', error);
            showAlert('Failed to fetch expense details.', 'error');
        });
}

function editExpense(expenseId) {
    fetch(`/expenses/api/get-expense/${expenseId}`)
        .then(response => response.json())
        .then(data => {
            if (data.error) {
                showAlert(data.error, 'error');
                return;
            }
            document.getElementById('expenseId').value = data.id;
            document.getElementById('expenseModalTitle').textContent = 'Edit Expense';
            document.getElementById('category').value = data.category_name;
            document.getElementById('description').value = data.description;
            document.getElementById('amount').value = data.amount;
            document.getElementById('expense-date').value = data.expense_date.slice(0, 16);
            document.getElementById('notes').value = data.notes || '';

            document.getElementById('notes').value = data.notes || '';

            const expenseModal = new bootstrap.Modal(document.getElementById('expenseModal'));
            expenseModal.show();
        })
        .catch(error => {
            console.error('Error fetching expense for editing:', error);
            showAlert('Failed to fetch expense for editing.', 'error');
        });
}



function deleteExpense(expenseId) {
    if (!confirm('Are you sure you want to delete this expense? This action cannot be undone.')) {
        return;
    }

    fetch(`/expenses/api/delete/${expenseId}`, {
        method: 'DELETE',
    })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                showAlert(data.message, 'success');
                loadExpenses(currentPage);
            } else {
                showAlert(data.error || 'Failed to delete expense.', 'error');
            }
        })
        .catch(error => {
            console.error('Error deleting expense:', error);
            showAlert('An error occurred while deleting the expense.', 'error');
        });
}

function formatCurrency(amount) {
    return `PKR ${parseFloat(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function showAlert(message, type) {
    const alertDiv = document.createElement('div');
    alertDiv.className = `alert alert-${type} alert-dismissible fade show position-fixed`;
    alertDiv.style.cssText = 'top: 20px; right: 20px; z-index: 9999; min-width: 300px;';
    alertDiv.innerHTML = `
        ${message}
        <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
    `;

    document.body.appendChild(alertDiv);

    setTimeout(() => {
        if (alertDiv.parentNode) {
            alertDiv.remove();
        }
    }, 5000);
}
