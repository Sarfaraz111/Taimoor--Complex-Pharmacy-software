document.addEventListener('DOMContentLoaded', () => {
    initFilters();
    loadExpenses();

    // Set default payment date
    document.getElementById('pay-date').value = new Date().toISOString().split('T')[0];
});

function initFilters() {
    const monthSelect = document.getElementById('filter-month');
    const yearSelect = document.getElementById('filter-year');

    const months = [
        'January', 'February', 'March', 'April', 'May', 'June',
        'July', 'August', 'September', 'October', 'November', 'December'
    ];

    const currentDate = new Date();
    const currentMonth = currentDate.getMonth() + 1;
    const currentYear = currentDate.getFullYear();

    // Populate Months
    months.forEach((m, idx) => {
        const option = document.createElement('option');
        option.value = idx + 1;
        option.textContent = m;
        if (idx + 1 === currentMonth) option.selected = true;
        monthSelect.appendChild(option);
    });

    // Populate Years (Current - 2 to Current + 2)
    for (let i = currentYear - 2; i <= currentYear + 2; i++) {
        const option = document.createElement('option');
        option.value = i;
        option.textContent = i;
        if (i === currentYear) option.selected = true;
        yearSelect.appendChild(option);
    }
}

function toggleRecurrenceFields() {
    const isRecursive = document.getElementById('type-recursive').checked;
    document.getElementById('recurrence-options').style.display = isRecursive ? 'block' : 'none';
}

async function loadExpenses() {
    const month = document.getElementById('filter-month').value;
    const year = document.getElementById('filter-year').value;
    const status = document.getElementById('filter-status').value;

    try {
        const response = await fetch(`/expenses/api/monthly-expenses?month=${month}&year=${year}&status=${status}`);
        const expenses = await response.json();

        if (expenses.error) throw new Error(expenses.error);

        const tbody = document.getElementById('expenses-tbody');
        tbody.innerHTML = '';

        let totalPaid = 0;
        let totalPending = 0;

        if (expenses.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" class="text-center text-muted">No expenses found for this month</td></tr>';
        }

        expenses.forEach(exp => {
            const row = document.createElement('tr');
            const remaining = exp.amount - exp.paid_amount;

            // Calculate stats
            totalPaid += exp.paid_amount;
            totalPending += remaining;

            const badgeClass = exp.status === 'paid' ? 'status-paid' : 'status-pending';
            const statusLabel = exp.status === 'paid' ? 'DONE' : 'PENDING';

            // Action Button Logic
            let actionBtn = '';
            if (exp.status !== 'paid') {
                actionBtn = `<button class="btn btn-warning btn-sm" onclick="openPayModal(${exp.id}, ${remaining})" title="Pay Now">
                                <i class="fas fa-hand-holding-usd"></i> Pay Now
                             </button>`;
            } else {
                actionBtn = `<span class="badge bg-success"><i class="fas fa-check"></i> Done</span>`;
            }

            row.innerHTML = `
                <td><strong>${exp.due_date}${getOrdinal(exp.due_date)}</strong></td>
                <td>${exp.description}</td>
                <td><span class="badge bg-light text-dark border">${exp.category}</span></td>
                <td>PKR ${exp.amount.toLocaleString()}</td>
                <td class="text-success">PKR ${exp.paid_amount.toLocaleString()}</td>
                <td class="text-danger fw-bold">PKR ${remaining.toLocaleString()}</td>
                <td><span class="status-badge ${badgeClass}">${statusLabel}</span></td>
                <td>
                    <div class="d-flex align-items-center gap-2">
                        ${actionBtn}
                        <button class="btn btn-outline-danger btn-sm" onclick="deleteExpense(${exp.id})" title="Delete"><i class="fas fa-trash"></i></button>
                    </div>
                </td>
            `;
            tbody.appendChild(row);
        });

        document.getElementById('total-paid').textContent = `PKR ${totalPaid.toLocaleString()}`;
        document.getElementById('total-pending').textContent = `PKR ${totalPending.toLocaleString()}`;

    } catch (error) {
        console.error('Error loading expenses:', error);
        alert('Failed to load expenses');
    }
}

function getOrdinal(n) {
    const s = ["th", "st", "nd", "rd"];
    const v = n % 100;
    return s[(v - 20) % 10] || s[v] || s[0];
}

async function saveMonthlyExpense() {
    const form = document.getElementById('add-expense-form');
    if (!form.reportValidity()) return;

    const isRecursive = document.getElementById('type-recursive').checked;

    // Get start month/year from filter to avoid confusion, or assume current?
    // User wants to generate from specific start point. 
    // Let's assume start from the selected filter month/year
    const startMonth = document.getElementById('filter-month').value;
    const startYear = document.getElementById('filter-year').value;

    const data = {
        category_name: document.getElementById('category').value,
        description: document.getElementById('description').value,
        amount: parseFloat(document.getElementById('amount').value),
        due_day: document.getElementById('due-day').value,
        start_month: startMonth,
        start_year: startYear,
        is_recursive: isRecursive,
        recurrence_months: isRecursive ? document.getElementById('recurrence-months').value : 1
    };

    try {
        const response = await fetch('/expenses/api/monthly-expenses', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });

        const result = await response.json();
        if (result.error) throw new Error(result.error);

        // Close modal and reload
        const modal = bootstrap.Modal.getInstance(document.getElementById('addMonthlyExpenseModal'));
        modal.hide();
        form.reset();

        loadExpenses();
        alert(result.message);

    } catch (error) {
        console.error('Error saving expense:', error);
        alert('Failed to save expense: ' + error.message);
    }
}

function openPayModal(id, remaining) {
    document.getElementById('pay-expense-id').value = id;
    document.getElementById('pay-total-due').value = remaining.toFixed(2);
    document.getElementById('pay-amount').value = remaining.toFixed(2); // Default to full
    document.getElementById('pay-date').value = new Date().toISOString().split('T')[0];

    const modal = new bootstrap.Modal(document.getElementById('payExpenseModal'));
    modal.show();
}

async function submitPayment() {
    const id = document.getElementById('pay-expense-id').value;
    const amount = parseFloat(document.getElementById('pay-amount').value);
    const date = document.getElementById('pay-date').value;

    if (!amount || amount <= 0) {
        alert('Please enter a valid amount');
        return;
    }

    try {
        const response = await fetch('/expenses/api/pay-expense', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ expense_id: id, amount: amount, date: date })
        });

        const result = await response.json();
        if (result.error) throw new Error(result.error);

        const modal = bootstrap.Modal.getInstance(document.getElementById('payExpenseModal'));
        modal.hide();

        loadExpenses();
        // alert('Payment recorded successfully');

    } catch (error) {
        console.error('Payment error:', error);
        alert('Failed to record payment');
    }
}

async function deleteExpense(id) {
    if (!confirm('Are you sure you want to delete this record?')) return;

    try {
        const response = await fetch(`/expenses/api/delete/${id}`, {
            method: 'DELETE'
        });

        const result = await response.json();
        if (result.error) throw new Error(result.error);

        loadExpenses();
    } catch (error) {
        console.error('Error deleting expense:', error);
        alert('Failed to delete expense');
    }
}
