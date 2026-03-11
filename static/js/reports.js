// Reports Module JavaScript

// Initialize reports module
document.addEventListener('DOMContentLoaded', function () {
    if (window.location.pathname.includes('/reports')) {
        initializeReportsModule();
    }
});

function initializeReportsModule() {
    setupReportTabs();
    setupDateFilters();
    setupReportKeyboardShortcuts();

    // Load default report (overview)
    if (document.querySelector('#overview-tab')) {
        loadOverviewReport();
    } else {
        loadSalesReport();
    }
}

// Setup report tabs navigation
function setupReportTabs() {
    const tabLinks = document.querySelectorAll('#reportTabs .nav-link');

    tabLinks.forEach(link => {
        link.addEventListener('shown.bs.tab', function (e) {
            const targetTab = e.target.getAttribute('href').replace('#', '');

            // Load appropriate report based on active tab
            switch (targetTab) {
                case 'overview-report':
                    loadOverviewReport();
                    break;
                case 'sales-report':
                    setupSalesFilters();
                    break;
                case 'purchases-report':
                    setupPurchasesFilters();
                    break;
                case 'expenses-report':
                    setupExpensesFilters();
                    break;
                case 'expenses-report':
                    setupExpensesFilters();
                    break;
                case 'inventory-report':
                    loadInventoryReport();
                    break;
                case 'top-products-report':
                    setupTopProductsFilters();
                    break;
            }
        });
    });
}

// Setup default date filters (last 30 days)
function setupDateFilters() {
    const today = new Date();
    const thirtyDaysAgo = new Date(today.getTime() - (30 * 24 * 60 * 60 * 1000));

    // Set default dates for all date inputs
    const dateInputs = [
        'sales-start-date', 'sales-end-date',
        'purchases-start-date', 'purchases-end-date',
        'expenses-start-date', 'expenses-end-date',
        'income-start-date', 'income-end-date',
        'profit-start-date', 'profit-end-date',
        'top-products-start-date', 'top-products-end-date'
    ];

    dateInputs.forEach(inputId => {
        const input = document.getElementById(inputId);
        if (input) {
            if (inputId.includes('start')) {
                input.value = thirtyDaysAgo.toISOString().split('T')[0];
            } else {
                input.value = today.toISOString().split('T')[0];
            }
        }
    });
}

// Overview Report Functions
let salesExpensesChart = null;
let incomeBreakdownChart = null;

function loadOverviewReport() {
    const period = document.getElementById('overview-period').value;
    const { startDate, endDate } = getDateRangeFromPeriod(period);

    const url = `/reports/api/financial-overview?start_date=${startDate}&end_date=${endDate}`;

    showLoading();

    fetch(url)
        .then(response => response.json())
        .then(data => {
            if (data.error) throw new Error(data.error);
            displayOverviewReport(data);
            hideLoading();
        })
        .catch(error => {
            console.error('Error loading overview report:', error);
            showToast('Error loading overview report', 'error');
            hideLoading();
        });
}

function displayOverviewReport(data) {
    // Update summary cards
    document.getElementById('overview-total-sales').textContent = formatCurrency(data.total_sales);
    document.getElementById('overview-total-expenses').textContent = formatCurrency(data.total_expenses);
    document.getElementById('overview-net-income').textContent = formatCurrency(data.total_income);
    document.getElementById('overview-net-profit').textContent = formatCurrency(data.net_profit);

    // Update Charts
    updateOverviewCharts(data);
}

function updateOverviewCharts(data) {
    // Sales vs Expenses Chart
    const ctx1 = document.getElementById('salesExpensesChart').getContext('2d');

    if (salesExpensesChart) {
        salesExpensesChart.destroy();
    }

    salesExpensesChart = new Chart(ctx1, {
        type: 'bar',
        data: {
            labels: ['Total Sales', 'Total Expenses', 'Net Profit'],
            datasets: [{
                label: 'Amount (PKR)',
                data: [data.total_sales, data.total_expenses, data.net_profit],
                backgroundColor: [
                    'rgba(40, 167, 69, 0.7)',
                    'rgba(220, 53, 69, 0.7)',
                    'rgba(255, 193, 7, 0.7)'
                ],
                borderColor: [
                    'rgba(40, 167, 69, 1)',
                    'rgba(220, 53, 69, 1)',
                    'rgba(255, 193, 7, 1)'
                ],
                borderWidth: 1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                title: {
                    display: true,
                    text: 'Financial Summary'
                }
            },
            scales: {
                y: {
                    beginAtZero: true
                }
            }
        }
    });

    // Income Breakdown Chart (Pie)
    const ctx2 = document.getElementById('incomeBreakdownChart').getContext('2d');

    if (incomeBreakdownChart) {
        incomeBreakdownChart.destroy();
    }

    incomeBreakdownChart = new Chart(ctx2, {
        type: 'doughnut',
        data: {
            labels: ['Sales Revenue', 'Other Income'],
            datasets: [{
                data: [data.total_sales, data.total_income],
                backgroundColor: [
                    'rgba(54, 162, 235, 0.7)',
                    'rgba(153, 102, 255, 0.7)'
                ]
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                title: {
                    display: true,
                    text: 'Revenue Sources'
                }
            }
        }
    });
}

function getDateRangeFromPeriod(period) {
    const today = new Date();
    let startDate, endDate;

    switch (period) {
        case 'this_month':
            startDate = new Date(today.getFullYear(), today.getMonth(), 1);
            endDate = new Date(today.getFullYear(), today.getMonth() + 1, 0);
            break;
        case 'last_month':
            startDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
            endDate = new Date(today.getFullYear(), today.getMonth(), 0);
            break;
        case 'this_year':
            startDate = new Date(today.getFullYear(), 0, 1);
            endDate = new Date(today.getFullYear(), 11, 31);
            break;
        case 'last_30_days':
        default:
            endDate = today;
            startDate = new Date(today);
            startDate.setDate(today.getDate() - 30);
            break;
    }

    return {
        startDate: startDate.toISOString().split('T')[0],
        endDate: endDate.toISOString().split('T')[0]
    };
}

// Sales Report Functions
function setupSalesFilters() {
    // Load customers for filter dropdown
    fetch('/customers/api/customers?all=true')
        .then(response => response.json())
        .then(data => {
            const customerSelect = document.getElementById('sales-customer-filter');
            customerSelect.innerHTML = '<option value="">All Customers</option>';

            if (data.customers) {
                data.customers.forEach(customer => {
                    const option = new Option(customer.name, customer.id);
                    customerSelect.appendChild(option);
                });
            }
        })
        .catch(error => {
            console.error('Error loading customers:', error);
        });
}

function loadSalesReport() {
    const startDate = document.getElementById('sales-start-date').value;
    const endDate = document.getElementById('sales-end-date').value;
    const customerId = document.getElementById('sales-customer-filter')?.value || '';

    let url = `/reports/api/sales-report?start_date=${startDate}&end_date=${endDate}`;
    if (customerId) url += `&customer_id=${customerId}`;

    showLoading();

    fetch(url)
        .then(response => response.json())
        .then(data => {
            displaySalesReport(data.sales, data.summary);
            hideLoading();
        })
        .catch(error => {
            console.error('Error loading sales report:', error);
            showToast('Error loading sales report', 'error');
            hideLoading();
        });
}

function displaySalesReport(sales, summary) {
    // Update summary cards
    document.getElementById('total-sales-count').textContent = summary.total_sales;
    document.getElementById('total-sales-amount').textContent = `PKR ${summary.total_amount.toLocaleString()}`;
    document.getElementById('total-sales-paid').textContent = `PKR ${summary.total_paid.toLocaleString()}`;
    document.getElementById('total-sales-outstanding').textContent = `PKR ${summary.total_outstanding.toLocaleString()}`;

    // Show summary section
    document.getElementById('sales-summary').style.display = 'block';

    // Update table
    const tbody = document.getElementById('sales-report-tbody');
    tbody.innerHTML = '';

    if (sales.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="8" class="text-center text-muted">No sales found for the selected criteria</td>
            </tr>
        `;
        return;
    }

    sales.forEach(sale => {
        const row = `
            <tr>
                <td>${sale.invoice_number}</td>
                <td>${sale.customer_name}</td>
                <td>PKR ${sale.total_amount.toLocaleString()}</td>
                <td>PKR ${sale.paid_amount.toLocaleString()}</td>
                <td class="${sale.outstanding > 0 ? 'text-danger fw-bold' : ''}">
                    PKR ${sale.outstanding.toLocaleString()}
                </td>
                <td>
                    <span class="badge bg-${sale.payment_status === 'paid' ? 'success' : sale.payment_status === 'partial' ? 'warning' : 'danger'}">
                        ${sale.payment_status.charAt(0).toUpperCase() + sale.payment_status.slice(1)}
                    </span>
                </td>
                <td>${formatDateTime(sale.sale_date)}</td>
                <td>${sale.user}</td>
            </tr>
        `;
        tbody.innerHTML += row;
    });
}

// Purchase Report Functions
function setupPurchasesFilters() {
    // Load suppliers for filter dropdown
    fetch('/suppliers/api/suppliers?all=true')
        .then(response => response.json())
        .then(data => {
            const supplierSelect = document.getElementById('purchases-supplier-filter');
            supplierSelect.innerHTML = '<option value="">All Suppliers</option>';

            if (data.suppliers) {
                data.suppliers.forEach(supplier => {
                    const option = new Option(supplier.name, supplier.id);
                    supplierSelect.appendChild(option);
                });
            }
        })
        .catch(error => {
            console.error('Error loading suppliers:', error);
        });
}

function loadPurchasesReport() {
    const startDate = document.getElementById('purchases-start-date').value;
    const endDate = document.getElementById('purchases-end-date').value;
    const supplierId = document.getElementById('purchases-supplier-filter')?.value || '';

    let url = `/reports/api/purchase-report?start_date=${startDate}&end_date=${endDate}`;
    if (supplierId) url += `&supplier_id=${supplierId}`;

    showLoading();

    fetch(url)
        .then(response => response.json())
        .then(data => {
            displayPurchasesReport(data.purchases, data.summary);
            hideLoading();
        })
        .catch(error => {
            console.error('Error loading purchases report:', error);
            showToast('Error loading purchases report', 'error');
            hideLoading();
        });
}

function displayPurchasesReport(purchases, summary) {
    // Update summary cards
    document.getElementById('total-purchases-count').textContent = summary.total_purchases;
    document.getElementById('total-purchases-amount').textContent = `PKR ${summary.total_amount.toLocaleString()}`;
    document.getElementById('total-purchases-paid').textContent = `PKR ${summary.total_paid.toLocaleString()}`;
    document.getElementById('total-purchases-outstanding').textContent = `PKR ${summary.total_outstanding.toLocaleString()}`;

    // Show summary section
    document.getElementById('purchases-summary').style.display = 'block';

    // Update table
    const tbody = document.getElementById('purchases-report-tbody');
    tbody.innerHTML = '';

    if (purchases.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="8" class="text-center text-muted">No purchases found for the selected criteria</td>
            </tr>
        `;
        return;
    }

    purchases.forEach(purchase => {
        const row = `
            <tr>
                <td>${purchase.invoice_number}</td>
                <td>${purchase.supplier_name}</td>
                <td>PKR ${purchase.total_amount.toLocaleString()}</td>
                <td>PKR ${purchase.paid_amount.toLocaleString()}</td>
                <td class="${purchase.outstanding > 0 ? 'text-danger fw-bold' : ''}">
                    PKR ${purchase.outstanding.toLocaleString()}
                </td>
                <td>
                    <span class="badge bg-${purchase.payment_status === 'paid' ? 'success' : purchase.payment_status === 'partial' ? 'warning' : 'danger'}">
                        ${purchase.payment_status.charAt(0).toUpperCase() + purchase.payment_status.slice(1)}
                    </span>
                </td>
                <td>${formatDateTime(purchase.purchase_date)}</td>
                <td>${purchase.user}</td>
            </tr>
        `;
        tbody.innerHTML += row;
    });
}

// Expense Report Functions
let expensesTrendChart = null;

function setupExpensesFilters() {
    // Already handled by setupDateFilters
}

function loadExpensesReport() {
    const startDate = document.getElementById('expenses-start-date').value;
    const endDate = document.getElementById('expenses-end-date').value;

    const url = `/reports/api/expense-report?start_date=${startDate}&end_date=${endDate}`;

    showLoading();

    fetch(url)
        .then(response => response.json())
        .then(data => {
            displayExpensesReport(data);
            hideLoading();
        })
        .catch(error => {
            console.error('Error loading expenses report:', error);
            showToast('Error loading expenses report', 'error');
            hideLoading();
        });
}

function displayExpensesReport(data) {
    const tbody = document.getElementById('expenses-report-tbody');
    tbody.innerHTML = '';

    if (data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" class="text-center text-muted">No expenses found for this period</td></tr>';
        if (expensesTrendChart) expensesTrendChart.destroy();
        return;
    }

    const labels = [];
    const amounts = [];

    data.forEach(item => {
        const row = `
            <tr>
                <td>${item.date}</td>
                <td>PKR ${item.amount.toLocaleString()}</td>
                <td>${item.count}</td>
            </tr>
        `;
        tbody.innerHTML += row;

        labels.push(item.date);
        amounts.push(item.amount);
    });

    // Update Chart
    const ctx = document.getElementById('expensesTrendChart').getContext('2d');

    if (expensesTrendChart) {
        expensesTrendChart.destroy();
    }

    expensesTrendChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: 'Daily Expenses',
                data: amounts,
                borderColor: 'rgba(220, 53, 69, 1)',
                backgroundColor: 'rgba(220, 53, 69, 0.1)',
                fill: true,
                tension: 0.1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: {
                    beginAtZero: true
                }
            }
        }
    });
}

// Income Report Functions
let incomeTrendChart = null;

function setupIncomeFilters() {
    // Already handled by setupDateFilters
}

function loadIncomeReport() {
    const startDate = document.getElementById('income-start-date').value;
    const endDate = document.getElementById('income-end-date').value;

    const url = `/reports/api/income-report?start_date=${startDate}&end_date=${endDate}`;

    showLoading();

    fetch(url)
        .then(response => response.json())
        .then(data => {
            displayIncomeReport(data);
            hideLoading();
        })
        .catch(error => {
            console.error('Error loading income report:', error);
            showToast('Error loading income report', 'error');
            hideLoading();
        });
}

function displayIncomeReport(data) {
    const tbody = document.getElementById('income-report-tbody');
    tbody.innerHTML = '';

    if (data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="3" class="text-center text-muted">No income found for this period</td></tr>';
        if (incomeTrendChart) incomeTrendChart.destroy();
        return;
    }

    const labels = [];
    const amounts = [];

    data.forEach(item => {
        const row = `
            <tr>
                <td>${item.date}</td>
                <td>PKR ${item.amount.toLocaleString()}</td>
                <td>${item.count}</td>
            </tr>
        `;
        tbody.innerHTML += row;

        labels.push(item.date);
        amounts.push(item.amount);
    });

    // Update Chart
    const ctx = document.getElementById('incomeTrendChart').getContext('2d');

    if (incomeTrendChart) {
        incomeTrendChart.destroy();
    }

    incomeTrendChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: 'Daily Income',
                data: amounts,
                borderColor: 'rgba(40, 167, 69, 1)',
                backgroundColor: 'rgba(40, 167, 69, 0.1)',
                fill: true,
                tension: 0.1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: {
                    beginAtZero: true
                }
            }
        }
    });
}

// Profit/Loss Report Functions
function setupProfitFilters() {
    // Set default to current month
    const today = new Date();
    const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);

    document.getElementById('profit-start-date').value = firstDay.toISOString().split('T')[0];
    document.getElementById('profit-end-date').value = today.toISOString().split('T')[0];
}

function loadProfitReport() {
    const startDate = document.getElementById('profit-start-date').value;
    const endDate = document.getElementById('profit-end-date').value;

    if (!startDate || !endDate) {
        showToast('Please select both start and end dates', 'error');
        return;
    }

    const url = `/reports/api/profit-loss-report?start_date=${startDate}&end_date=${endDate}`;

    showLoading();

    fetch(url)
        .then(async response => {
            const data = await response.json().catch(() => ({}));

            if (!response.ok) {
                const errorMessage = data.error || 'Unknown error occurred';
                const errorDetails = data.details ? `: ${data.details}` : '';
                throw new Error(`${errorMessage}${errorDetails}`);
            }

            if (!data || !data.summary) {
                throw new Error('No data returned from server');
            }

            return data;
        })
        .then(data => {
            displayProfitReport(data.summary, data.product_wise_profit || []);
        })
        .catch(error => {
            console.error('Error loading profit report:', error);

            // Show detailed error in console
            if (error.response) {
                error.response.json().then(errData => {
                    console.error('Server error details:', errData);
                }).catch(console.error);
            }

            // Show user-friendly error message
            let errorMessage = 'Error loading profit report';
            if (error.message) {
                errorMessage += `: ${error.message}`;
            }
            showToast(errorMessage, 'error');

            // Clear the table and show empty state
            const tbody = document.getElementById('profit-report-tbody');
            if (tbody) {
                tbody.innerHTML = `
                    <tr>
                        <td colspan="6" class="text-center text-danger py-4">
                            <div>${errorMessage}</div>
                            <div class="small text-muted mt-1">Please try again or contact support if the issue persists</div>
                        </td>
                    </tr>`;
            }

            // Hide the summary section
            const summarySection = document.getElementById('profit-summary');
            if (summarySection) {
                summarySection.style.display = 'none';
            }
        })
        .finally(() => {
            hideLoading();
        });
}

function displayProfitReport(summary, productProfits) {
    // Show the summary section
    const summarySection = document.getElementById('profit-summary');
    if (summarySection) {
        summarySection.style.display = 'block';
    }

    // Safely update summary cards with null/undefined checks
    const safeNumber = (num) => num || 0;

    const totalRevenueEl = document.getElementById('total-revenue');
    if (totalRevenueEl) {
        totalRevenueEl.textContent = `PKR ${safeNumber(summary.total_revenue).toLocaleString()}`;
    }

    const totalCostEl = document.getElementById('total-cost');
    if (totalCostEl) {
        totalCostEl.textContent = `PKR ${safeNumber(summary.total_cost).toLocaleString()}`;
    }

    const grossProfitEl = document.getElementById('gross-profit');
    if (grossProfitEl) {
        grossProfitEl.textContent = `PKR ${safeNumber(summary.gross_profit).toLocaleString()}`;
        // Add color coding for profit/loss
        grossProfitEl.className = summary.gross_profit >= 0 ? 'text-success' : 'text-danger';
    }

    const profitMarginEl = document.getElementById('profit-margin');
    if (profitMarginEl) {
        const margin = safeNumber(summary.profit_margin);
        profitMarginEl.textContent = `${margin.toFixed(2)}%`;
        // Add color coding for positive/negative margin
        profitMarginEl.className = margin >= 0 ? 'text-success' : 'text-danger';
    }

    // Update table
    const tbody = document.getElementById('profit-report-tbody');
    if (!tbody) return;

    tbody.innerHTML = '';

    if (!productProfits || productProfits.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" class="text-center text-muted">No sales data found for the selected period</td>
            </tr>
        `;
        return;
    }

    productProfits.forEach(product => {
        const profitClass = product.profit >= 0 ? 'text-success' : 'text-danger';
        const marginClass = product.profit_margin >= 0 ? 'text-success' : 'text-danger';

        const row = `
            <tr>
                <td>${product.product_name}</td>
                <td>${product.quantity_sold}</td>
                <td>PKR ${product.revenue.toLocaleString()}</td>
                <td>PKR ${product.cost.toLocaleString()}</td>
                <td class="${profitClass} fw-bold">PKR ${product.profit.toLocaleString()}</td>
                <td class="${marginClass} fw-bold">${product.profit_margin.toFixed(2)}%</td>
            </tr>
        `;
        tbody.innerHTML += row;
    });
}

// Inventory Report Functions
function loadInventoryReport() {
    showLoading();

    fetch('/reports/api/inventory-report')
        .then(response => response.json())
        .then(data => {
            displayInventoryReport(data.inventory, data.summary);
            hideLoading();
        })
        .catch(error => {
            console.error('Error loading inventory report:', error);
            showToast('Error loading inventory report', 'error');
            hideLoading();
        });
}

function displayInventoryReport(inventory, summary) {
    // Update summary cards
    document.getElementById('total-products').textContent = summary.total_products;
    document.getElementById('total-stock-value').textContent = `PKR ${summary.total_stock_value.toLocaleString()}`;
    document.getElementById('low-stock-items').textContent = summary.low_stock_items;

    // Show summary section
    document.getElementById('inventory-summary').style.display = 'block';

    // Update table
    const tbody = document.getElementById('inventory-report-tbody');
    tbody.innerHTML = '';

    if (inventory.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="9" class="text-center text-muted">No inventory data found</td>
            </tr>
        `;
        return;
    }

    inventory.forEach(product => {
        const stockClass = product.is_low_stock ? 'text-danger fw-bold' : '';
        const statusClass = product.is_low_stock ? 'bg-danger' : 'bg-success';

        const row = `
            <tr class="${product.is_low_stock ? 'table-warning' : ''}">
                <td>${product.sku}</td>
                <td>${product.name}</td>
                <td>${product.category}</td>
                <td class="${stockClass}">${product.current_stock} ${product.unit}</td>
                <td>${product.min_stock_level}</td>
                <td>PKR ${product.cost_price.toFixed(2)}</td>
                <td>PKR ${product.selling_price.toFixed(2)}</td>
                <td>PKR ${product.stock_value.toLocaleString()}</td>
                <td>
                    <span class="badge ${statusClass}">
                        ${product.is_low_stock ? 'Low Stock' : 'In Stock'}
                    </span>
                </td>
            </tr>
        `;
        tbody.innerHTML += row;
    });
}

// Top Products Report Functions
function setupTopProductsFilters() {
    // Default settings are already in HTML
}

function loadTopProductsReport() {
    const startDate = document.getElementById('top-products-start-date').value;
    const endDate = document.getElementById('top-products-end-date').value;
    const limit = document.getElementById('top-products-limit').value;

    const url = `/reports/api/top-selling-products?start_date=${startDate}&end_date=${endDate}&limit=${limit}`;

    showLoading();

    fetch(url)
        .then(response => response.json())
        .then(products => {
            displayTopProductsReport(products);
            hideLoading();
        })
        .catch(error => {
            console.error('Error loading top products report:', error);
            showToast('Error loading top products report', 'error');
            hideLoading();
        });
}

function displayTopProductsReport(products) {
    const tbody = document.getElementById('top-products-tbody');
    tbody.innerHTML = '';

    if (products.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="5" class="text-center text-muted">No sales data found for the selected period</td>
            </tr>
        `;
        return;
    }

    products.forEach((product, index) => {
        const rankClass = index < 3 ? 'fw-bold' : '';
        const rankIcon = index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : '';

        const row = `
            <tr>
                <td class="${rankClass}">${rankIcon} ${index + 1}</td>
                <td>${product.sku}</td>
                <td>${product.name}</td>
                <td class="fw-bold">${product.quantity_sold}</td>
                <td class="text-success fw-bold">PKR ${product.revenue.toLocaleString()}</td>
            </tr>
        `;
        tbody.innerHTML += row;
    });
}

// Export Functions
function exportReport(format) {
    const activeTab = document.querySelector('#reportTabs .nav-link.active');
    if (!activeTab) return;

    const reportType = activeTab.getAttribute('href').replace('#', '').replace('-report', '');

    if (format === 'pdf') {
        exportToPDF(reportType);
    } else if (format === 'excel') {
        exportToExcel(reportType);
    }
}

function exportToPDF(reportType) {
    // For now, use the browser's print functionality
    // In a real implementation, you might want to generate a proper PDF
    showToast('PDF export functionality would be implemented here', 'info');
    window.print();
}

function exportToExcel(reportType) {
    const tableId = `${reportType}-report-table`;
    const table = document.getElementById(tableId);

    if (!table) {
        showToast('No data to export', 'error');
        return;
    }

    // Get table data
    const rows = Array.from(table.querySelectorAll('tbody tr'));
    const headers = Array.from(table.querySelectorAll('thead th')).map(th => th.textContent.trim());

    const data = rows.map(row => {
        const cells = Array.from(row.querySelectorAll('td'));
        const rowData = {};

        cells.forEach((cell, index) => {
            if (headers[index]) {
                // Clean up cell content (remove HTML tags, extra spaces)
                const cellText = cell.textContent.trim().replace(/\s+/g, ' ');
                rowData[headers[index]] = cellText;
            }
        });

        return rowData;
    }).filter(row => Object.keys(row).length > 0); // Filter out empty rows

    if (data.length === 0) {
        showToast('No data to export', 'error');
        return;
    }

    // Generate filename with current date
    const today = new Date().toISOString().split('T')[0];
    const filename = `${reportType}_report_${today}`;

    // Export to CSV (Excel can open CSV files)
    exportToCSV(data, filename);

    showToast(`${reportType.charAt(0).toUpperCase() + reportType.slice(1)} report exported successfully`, 'success');
}

// Print specific report
function printReport() {
    const activeTabPane = document.querySelector('.tab-pane.active');
    if (!activeTabPane) return;

    // Create a new window with only the active report content
    const printWindow = window.open('', '_blank');
    const reportTitle = document.querySelector('#reportTabs .nav-link.active').textContent.trim();

    printWindow.document.write(`
        <html>
            <head>
                <title>${reportTitle} - AHAD AUTOZ</title>
                <style>
                    body { font-family: Arial, sans-serif; margin: 20px; }
                    .report-header { text-align: center; margin-bottom: 30px; border-bottom: 2px solid #333; padding-bottom: 10px; }
                    .company-name { font-size: 24px; font-weight: bold; margin-bottom: 5px; }
                    .report-title { font-size: 18px; color: #666; }
                    .summary-cards { display: flex; gap: 20px; margin-bottom: 20px; flex-wrap: wrap; }
                    .summary-card { border: 1px solid #ddd; padding: 15px; border-radius: 5px; flex: 1; min-width: 200px; }
                    .summary-card h6 { margin: 0 0 5px 0; color: #666; font-size: 12px; text-transform: uppercase; }
                    .summary-card h4 { margin: 0; font-size: 18px; }
                    table { width: 100%; border-collapse: collapse; margin-top: 20px; }
                    th, td { border: 1px solid #ddd; padding: 8px; text-align: left; font-size: 12px; }
                    th { background-color: #f2f2f2; font-weight: bold; }
                    .text-danger { color: #dc3545; }
                    .text-success { color: #28a745; }
                    .text-warning { color: #ffc107; }
                    .fw-bold { font-weight: bold; }
                    @media print { body { margin: 0; } .no-print { display: none; } }
                </style>
            </head>
            <body>
                <div class="report-header">
                    <div class="company-name">AHAD AUTOZ</div>
                    <div class="report-title">${reportTitle}</div>
                    <div style="font-size: 12px; color: #999;">Generated on: ${new Date().toLocaleDateString()}</div>
                </div>
                ${activeTabPane.innerHTML}
                <div style="text-align: center; margin-top: 30px; font-size: 10px; color: #666;">
                    SDH-SOFTWARE : Faraz Ali Tunio Contact 0345-3853040
                </div>
            </body>
        </html>
    `);

    printWindow.document.close();
    printWindow.focus();

    // Print after a short delay to ensure content is loaded
    setTimeout(() => {
        printWindow.print();
        printWindow.close();
    }, 500);
}

// Date range shortcuts
function setDateRange(range) {
    const today = new Date();
    let startDate, endDate = today;

    switch (range) {
        case 'today':
            startDate = today;
            break;
        case 'yesterday':
            startDate = new Date(today.getTime() - (1 * 24 * 60 * 60 * 1000));
            endDate = startDate;
            break;
        case 'week':
            startDate = new Date(today.getTime() - (7 * 24 * 60 * 60 * 1000));
            break;
        case 'month':
            startDate = new Date(today.getFullYear(), today.getMonth(), 1);
            break;
        case 'quarter':
            const quarter = Math.floor(today.getMonth() / 3);
            startDate = new Date(today.getFullYear(), quarter * 3, 1);
            break;
        case 'year':
            startDate = new Date(today.getFullYear(), 0, 1);
            break;
        default:
            return;
    }

    const startDateStr = startDate.toISOString().split('T')[0];
    const endDateStr = endDate.toISOString().split('T')[0];

    // Update all relevant date inputs
    const activeTab = document.querySelector('#reportTabs .nav-link.active');
    if (activeTab) {
        const tabId = activeTab.getAttribute('href').replace('#', '');
        const prefix = tabId.replace('-report', '');

        const startInput = document.getElementById(`${prefix}-start-date`);
        const endInput = document.getElementById(`${prefix}-end-date`);

        if (startInput) startInput.value = startDateStr;
        if (endInput) endInput.value = endDateStr;

        // Reload the current report
        switch (prefix) {
            case 'sales':
                loadSalesReport();
                break;
            case 'purchases':
                loadPurchasesReport();
                break;
            case 'profit':
                loadProfitReport();
                break;
            case 'top-products':
                loadTopProductsReport();
                break;
        }
    }
}

// Keyboard shortcuts for reports
function setupReportKeyboardShortcuts() {
    document.addEventListener('keydown', function (e) {
        if (e.ctrlKey) {
            switch (e.key) {
                case 'p':
                    e.preventDefault();
                    printReport();
                    break;

                case 'e':
                    e.preventDefault();
                    exportReport('excel');
                    break;

                case 'r':
                    e.preventDefault();
                    // Reload current report
                    const activeTab = document.querySelector('#reportTabs .nav-link.active');
                    if (activeTab) {
                        const tabId = activeTab.getAttribute('href').replace('#', '').replace('-report', '');
                        switch (tabId) {
                            case 'sales':
                                loadSalesReport();
                                break;
                            case 'purchases':
                                loadPurchasesReport();
                                break;
                            case 'profit':
                                loadProfitReport();
                                break;
                            case 'inventory':
                                loadInventoryReport();
                                break;
                            case 'top-products':
                                loadTopProductsReport();
                                break;
                        }
                    }
                    break;
            }
        }

        // Number keys for quick date ranges
        if (e.altKey) {
            switch (e.key) {
                case '1':
                    e.preventDefault();
                    setDateRange('today');
                    break;
                case '2':
                    e.preventDefault();
                    setDateRange('yesterday');
                    break;
                case '3':
                    e.preventDefault();
                    setDateRange('week');
                    break;
                case '4':
                    e.preventDefault();
                    setDateRange('month');
                    break;
                case '5':
                    e.preventDefault();
                    setDateRange('quarter');
                    break;
                case '6':
                    e.preventDefault();
                    setDateRange('year');
                    break;
            }
        }
    });
}

// Auto-refresh reports every 5 minutes
function setupAutoRefresh() {
    setInterval(() => {
        const activeTab = document.querySelector('#reportTabs .nav-link.active');
        if (activeTab && document.visibilityState === 'visible') {
            const tabId = activeTab.getAttribute('href').replace('#', '').replace('-report', '');

            // Only auto-refresh real-time reports (sales, purchases)
            switch (tabId) {
                case 'sales':
                    loadSalesReport();
                    break;
                case 'purchases':
                    loadPurchasesReport();
                    break;
            }
        }
    }, 300000); // 5 minutes
}

// Helper function to format currency
function formatCurrency(amount) {
    if (amount === undefined || amount === null) return 'PKR 0.00';
    return `PKR ${parseFloat(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Add date range buttons to reports
function addDateRangeButtons() {
    const dateRangeHTML = `
        <div class="btn-group ms-2">
            <button type="button" class="btn btn-outline-secondary" onclick="setDateRange('today')" title="Alt+1">Today</button>
            <button type="button" class="btn btn-outline-secondary" onclick="setDateRange('yesterday')" title="Alt+2">Yesterday</button>
            <button type="button" class="btn btn-outline-secondary" onclick="setDateRange('week')" title="Alt+3">Week</button>
            <button type="button" class="btn btn-outline-secondary" onclick="setDateRange('month')" title="Alt+4">Month</button>
        </div>
    `;

    // Add to each report section
    const reportSections = ['sales-report', 'purchases-report', 'profit-report', 'top-products-report'];
    reportSections.forEach(sectionId => {
        const section = document.getElementById(sectionId);
        if (!section) return;

        const firstRow = section.querySelector('.row');
        if (!firstRow) return;

        // Find the last column in the first row
        const lastCol = firstRow.querySelector('.col-md-3:last-child, .col-md-4:last-child');
        if (!lastCol || lastCol.querySelector('.btn-group')) return;

        // Add the date range buttons
        lastCol.insertAdjacentHTML('beforeend', dateRangeHTML);
    });
}

// Initialize additional features
document.addEventListener('DOMContentLoaded', function () {
    if (window.location.pathname.includes('/reports')) {
        setupAutoRefresh();
        addDateRangeButtons();
    }
});

// Helper function to format table data for export
function formatSuggestionItem(item) {
    if (item.name) {
        return `<strong>${item.name}</strong><br><small>${item.phone || item.sku || ''}</small>`;
    }
    return item.toString();
}
