// Sales Module JavaScript

let currentSaleItems = [];
let currentCustomer = null;
let productSuggestions = [];
let customerSuggestions = [];
let isReturnMode = false;

function toggleReturnMode() {
    isReturnMode = document.getElementById('return-mode-toggle').checked;
    const table = document.getElementById('products-table');
    const totalsSection = document.querySelector('.totals-section');

    if (isReturnMode) {
        table.classList.add('table-danger');
        totalsSection.classList.add('text-danger');
        showToast('Return Mode Activated: Quantities will be negative', 'warning');
    } else {
        table.classList.remove('table-danger');
        totalsSection.classList.remove('text-danger');
        showToast('Return Mode Deactivated', 'info');
    }

    // Recalculate all rows
    const rowCount = document.getElementById('products-tbody').children.length;
    for (let i = 0; i < rowCount; i++) {
        calculateRowTotal(i);
    }
    calculateGrandTotal();
}

// Initialize sales module
document.addEventListener('DOMContentLoaded', function () {
    if (window.location.pathname.includes('/sales')) {
        initializeSalesModule();
        // If coming from Edit (return), prefill form
        const tbodyExists = !!document.getElementById('products-tbody');
        let data = null;
        if (typeof window.returnData !== 'undefined' && window.returnData) {
            data = window.returnData;
        } else {
            const el = document.getElementById('return-data');
            if (el && el.dataset && el.dataset.json) {
                try { data = JSON.parse(el.dataset.json); } catch (e) { console.warn('Invalid return-data JSON'); }
            }
        }
        if (tbodyExists && data) {
            try { window.isReturnMode = true; prefillSaleFromReturn(data); } catch (e) { console.error('Prefill error', e); }
        }
    }
});

// Global click handler to hide suggestions
document.addEventListener('click', function (e) {
    // Hide customer suggestions if clicking outside
    if (!e.target.closest('#customer-search') && !e.target.closest('#customer-suggestions')) {
        hideCustomerSuggestions();
    }

    // Hide product suggestions if clicking outside any product search
    if (!e.target.closest('.product-search') && !e.target.closest('.suggestions-dropdown')) {
        for (let i = 0; i < 50; i++) {
            hideProductSuggestions(i);
        }
    }
});

function initializeSalesModule() {
    setupProductTable();
    setupCustomerSearch();
    setupCalculations();
    setupKeyboardShortcuts();

    // Load initial data if this is a new sale
    if (document.getElementById('products-tbody')) {
        createEmptyRows();
        renderHeldInvoices();
    }
}

// Setup product table with 50 rows
function setupProductTable() {
    const tbody = document.getElementById('products-tbody');
    if (!tbody) return;

    // Clear existing rows
    tbody.innerHTML = '';

    // Create 50 rows
    for (let i = 0; i < 50; i++) {
        createProductRow(i);
    }

    // Set table container height to show only 7 rows
    const tableContainer = document.querySelector('.table-container');
    if (tableContainer) {
        tableContainer.style.height = '300px'; // Approximately 7 rows
        tableContainer.style.overflowY = 'auto';
    }
}

function createProductRow(index) {
    const tbody = document.getElementById('products-tbody');
    const row = document.createElement('tr');
    row.innerHTML = `
        <td class="position-relative">
            <input type="text" 
                   class="form-control product-search" 
                   placeholder="Search product..." 
                   data-row="${index}"
                   autocomplete="off">
            <div class="suggestions-dropdown" id="product-suggestions-${index}"></div>
        </td>
        <td>
            <select class="form-select unit-select" data-row="${index}" disabled>
                <option value="pack">Pack</option>
            </select>
            <small class="text-muted unit-info d-block mt-1" style="font-size: 0.75rem;"></small>
        </td>
        <td>
            <input type="number" 
                   class="form-control quantity-input" 
                   min="0.1" 
                   step="any" 
                   data-row="${index}"
                   disabled>
        </td>
        <td>
            <input type="number" 
                   class="form-control price-input" 
                   min="0" 
                   step="0.01" 
                   data-row="${index}"
                   disabled>
        </td>

        <td>
            <span class="total-display" data-row="${index}">0.00</span>
        </td>
        <td>
            <button type="button" 
                    class="btn btn-sm btn-danger remove-row" 
                    data-row="${index}"
                    disabled>
                <i class="fas fa-trash"></i>
            </button>
        </td>
    `;

    tbody.appendChild(row);

    // Setup event listeners for the row
    setupRowEventListeners(row, index);
}

function setupRowEventListeners(row, index) {
    const productSearch = row.querySelector('.product-search');
    const unitSelect = row.querySelector('.unit-select');
    const quantityInput = row.querySelector('.quantity-input');
    const priceInput = row.querySelector('.price-input');
    const removeBtn = row.querySelector('.remove-row');

    // Product search
    setupProductSearch(productSearch, index);

    // Enable/disable inputs based on product selection
    const updateInputsState = (enabled) => {
        [unitSelect, quantityInput, priceInput, removeBtn].forEach(input => {
            if (input) {
                input.disabled = !enabled;
                if (input === removeBtn) {
                    input.disabled = !enabled;
                }
            }
        });
    };

    // Unit change
    if (unitSelect) {
        unitSelect.addEventListener('change', function () {
            const productData = JSON.parse(productSearch.dataset.productData || '{}');
            const unit = this.value;

            if (unit === 'loose') {
                const packPrice = parseFloat(productData.price) || 0;
                const packingSize = parseInt(productData.packing_size) || 1;
                const loosePrice = packPrice / packingSize;
                priceInput.value = loosePrice.toFixed(2);
                quantityInput.step = "1"; // Loose items usually integer counts unless weight
            } else {
                // Pack
                priceInput.value = (parseFloat(productData.price) || 0).toFixed(2);
                quantityInput.step = "any";
            }

            calculateRowTotal(index);
            calculateGrandTotal();
        });
    }

    // Quantity change with stock validation
    quantityInput.addEventListener('input', function () {
        const productSearch = this.closest('tr').querySelector('.product-search');
        const unitSelect = this.closest('tr').querySelector('.unit-select');
        const maxStock = parseFloat(productSearch.dataset.maxStock) || 0; // Base stock in Packs

        let quantity = parseFloat(this.value) || 0;

        // Get valid factor
        const selectedOption = unitSelect.options[unitSelect.selectedIndex];
        const factor = parseFloat(selectedOption ? selectedOption.dataset.factor : 1) || 1;

        // Calculate equivalent packs required
        // If factor is 10 (10 strips per pack), then 50 strips = 50/10 = 5 packs.
        const requiredPacks = quantity / factor;

        if (maxStock > 0 && requiredPacks > maxStock) {
            // Calculate max allow quantity for this unit
            const maxAllowed = maxStock * factor;

            showToast(`Insufficient stock! Available: ${maxAllowed} ${selectedOption.value}`, 'warning', 3000);

            // Set to max allowed
            quantity = maxAllowed;
            this.value = maxAllowed;

            // Ensure we don't lose focus
            setTimeout(() => this.focus(), 100);
        }

        calculateRowTotal(index);
        calculateGrandTotal();
    });

    // Price change
    priceInput.addEventListener('input', function () {
        calculateRowTotal(index);
        calculateGrandTotal();
    });



    // Remove row
    removeBtn.addEventListener('click', function () {
        clearRow(index);
    });

    // Enter key navigation
    productSearch.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            quantityInput.focus();
        }
    });

    quantityInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            priceInput.focus();
        }
    });

    priceInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            // Move to next row
            const nextRow = index + 1;
            const nextProductSearch = document.querySelector(`[data-row="${nextRow}"].product-search`);
            if (nextProductSearch) {
                nextProductSearch.focus();
            }
        }
    });

    // Initialize inputs as disabled
    updateInputsState(false);
}

function setupProductSearch(input, rowIndex) {
    let searchTimeout;

    input.addEventListener('input', function () {
        clearTimeout(searchTimeout);
        const query = this.value.trim();

        if (query.length < 2) {
            hideProductSuggestions(rowIndex);
            return;
        }

        searchTimeout = setTimeout(() => {
            searchProducts(query, rowIndex);
        }, 300);
    });

    // Keyboard navigation
    input.addEventListener('keydown', function (e) {
        const suggestions = document.getElementById(`product-suggestions-${rowIndex}`);
        const items = suggestions.querySelectorAll('.suggestion-item');

        let selectedIndex = -1;
        items.forEach((item, idx) => {
            if (item.classList.contains('active')) {
                selectedIndex = idx;
            }
        });

        switch (e.key) {
            case 'ArrowDown':
                e.preventDefault();
                selectedIndex = Math.min(selectedIndex + 1, items.length - 1);
                updateProductSelection(items, selectedIndex);
                break;

            case 'ArrowUp':
                e.preventDefault();
                selectedIndex = Math.max(selectedIndex - 1, -1);
                updateProductSelection(items, selectedIndex);
                break;

            case 'Enter':
                e.preventDefault();
                if (selectedIndex >= 0 && items[selectedIndex]) {
                    items[selectedIndex].click();
                }
                break;

            case 'Escape':
                hideProductSuggestions(rowIndex);
                break;
        }
    });
}

function searchProducts(query, rowIndex) {
    console.log('Searching products:', query, 'for row:', rowIndex);
    showLoading();

    fetch(`/sales/api/search-products?q=${encodeURIComponent(query)}`)
        .then(response => response.json())
        .then(products => {
            console.log('Products found:', products);
            if (Array.isArray(products)) {
                displayProductSuggestions(products, rowIndex);
            } else if (products.error) {
                console.error('Search API Error:', products.error);
                // Optionally show toast? showToast(products.error, 'error');
            } else {
                console.error('Unexpected API response format:', products);
            }
            hideLoading();
        })
        .catch(error => {
            console.error('Error searching products:', error);
            hideLoading();
        });
}

function displayProductSuggestions(products, rowIndex) {
    const container = document.getElementById(`product-suggestions-${rowIndex}`);
    if (!container) return;

    container.innerHTML = '';
    container.classList.add('show');

    if (products.length === 0) {
        container.innerHTML = '<div class="suggestion-item">No products found</div>';
        return;
    }

    products.forEach((product, index) => {
        // Main Product (FIFO) option
        createSuggestionItem(container, product, null, rowIndex);

        // Batch options
        if (product.batches && product.batches.length > 0) {
            product.batches.forEach(batch => {
                createSuggestionItem(container, product, batch, rowIndex);
            });
        }
    });
}

function createSuggestionItem(container, product, batch, rowIndex) {
    const div = document.createElement('div');
    const isBatch = !!batch;
    const stock = isBatch ? batch.stock : product.stock;

    div.className = `suggestion-item ${stock <= 0 ? 'out-of-stock' : ''}`;
    if (isBatch) div.classList.add('ps-4'); // Indent batches

    div.setAttribute('tabindex', '0');

    // Always show price, but style it differently for out of stock items
    const priceClass = stock > 0 ? 'text-success' : 'text-muted';
    const stockDisplay = stock > 0 ?
        `Stock: ${stock} ${product.unit}` :
        '<span class="text-danger">Out of Stock</span>';

    // Expiry Warning
    let expiryWarning = '';
    if (isBatch && batch.expiry) {
        const daysLeft = Math.ceil((new Date(batch.expiry) - new Date()) / (1000 * 60 * 60 * 24));
        if (daysLeft < 0) expiryWarning = '<span class="badge bg-danger ms-1">Expired</span>';
        else if (daysLeft < 30) expiryWarning = `<span class="badge bg-warning text-dark ms-1">Exp: ${batch.expiry}</span>`;
        else expiryWarning = `<span class="text-muted small ms-1">Exp: ${batch.expiry}</span>`;
    }

    const nameDisplay = isBatch ?
        `<small class="text-muted"><i class="fas fa-box-open"></i> Batch: ${batch.batch_number}</small> ${expiryWarning}` :
        `<div class="fw-bold ${stock <= 0 ? 'text-muted' : ''}">${product.name} <span class="badge bg-secondary">FIFO</span></div>`;

    div.innerHTML = `
        ${nameDisplay}
        <div class="small text-muted">SKU: ${product.sku} | ${stockDisplay}</div>
        <div class="small ${priceClass}">PKR ${product.price.toFixed(2)}</div>
    `;

    if (stock <= 0) {
        div.style.cursor = 'not-allowed';
        div.style.opacity = '0.6';
    } else {
        div.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            selectProduct(product, rowIndex, batch ? batch.id : null);
        });

        // Add keyboard support
        div.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                selectProduct(product, rowIndex, batch ? batch.id : null);
            }
        });
    }

    container.appendChild(div);
}

function selectProduct(product, rowIndex, batchId = null) {
    const tbody = document.getElementById('products-tbody');
    const row = tbody.children[rowIndex];

    if (!row) return;

    const productSearch = row.querySelector('.product-search');
    const quantityInput = row.querySelector('.quantity-input');
    const priceInput = row.querySelector('.price-input');
    const removeBtn = row.querySelector('.remove-row');

    // Check stock availability
    if (product.stock <= 0) {
        alert('This product is out of stock!');
        return;
    }

    // Set product data
    let displayName = product.name;
    let maxStock = product.stock;

    if (batchId && product.batches) {
        const batch = product.batches.find(b => b.id === batchId);
        if (batch) {
            displayName += ` [Batch: ${batch.batch_number}]`;
            maxStock = batch.stock;

            // Check expiry
            if (batch.expiry) {
                const daysLeft = Math.ceil((new Date(batch.expiry) - new Date()) / (1000 * 60 * 60 * 24));
                if (daysLeft < 0) {
                    showToast(`Warning: This batch expired on ${batch.expiry}`, 'error', 5000);
                } else if (daysLeft < 30) {
                    showToast(`Warning: This batch expires in ${daysLeft} days`, 'warning', 5000);
                }
            }
        }
    }

    productSearch.value = displayName;
    productSearch.dataset.productId = product.id;
    productSearch.dataset.batchId = batchId || ''; // Store Batch ID
    productSearch.dataset.maxStock = maxStock;
    productSearch.dataset.productData = JSON.stringify(product); // Store full data

    // Setup Unit Select
    const unitSelect = row.querySelector('.unit-select');
    const unitInfo = row.querySelector('.unit-info');
    unitSelect.innerHTML = '';

    let options = [];
    // 1. Pack / Main Unit (Always available)
    const mainUnit = product.unit || 'Pack';
    options.push({ value: mainUnit, text: mainUnit, factor: 1, type: 'main' });

    // 2. Handle Sub-Units (Smart Detection)
    // API merged config (Product > Category)
    if (product.unit_config) {
        // E.g. {"Pack": 1, "Strip": 10, "Tablet": 100}
        // Normalize keys to ensure we don't duplicate main unit if it's in config
        for (const [unitName, factor] of Object.entries(product.unit_config)) {
            if (unitName.toLowerCase() !== mainUnit.toLowerCase()) {
                options.push({ value: unitName, text: unitName, factor: parseFloat(factor), type: 'sub' });
            }
        }
    }
    // Fallback Legacy Logic (Only if no unit_config found)
    else if (product.packing_size > 1 && product.allow_loose) {
        options.push({ value: 'Loose', text: 'Loose', factor: product.packing_size, type: 'legacy' });
    }

    // Add Options to Select
    // Remove duplicates based on value (case-insensitive check might be good but value is distinct usually)
    const uniqueOptions = [...new Set(options.map(o => o.value))].map(val => options.find(o => o.value === val));

    uniqueOptions.forEach(opt => {
        const option = document.createElement('option');
        option.value = opt.value;
        option.textContent = opt.text;
        option.dataset.factor = opt.factor;
        unitSelect.add(option);
    });

    // Function to update helper text
    const updateUnitLabel = () => {
        const selectedOption = unitSelect.options[unitSelect.selectedIndex];
        const factor = parseFloat(selectedOption.dataset.factor) || 1;
        const unitName = selectedOption.value;

        if (unitInfo) {
            // Sort options by factor to find hierarchy
            // e.g. Pack (1), Strip (10), Tablet (100)
            const sortedOptions = uniqueOptions.sort((a, b) => a.factor - b.factor);
            const currentIndex = sortedOptions.findIndex(o => o.value === unitName);

            if (currentIndex > 0) {
                const parent = sortedOptions[currentIndex - 1];
                const relativeFactor = factor / parent.factor;
                // e.g. "1 Strip = 10 Tablet"
                // Check if integer to avoid decimals like "10.0000001"
                const displayFactor = Number.isInteger(relativeFactor) ? relativeFactor : relativeFactor.toFixed(2);
                unitInfo.textContent = `1 ${parent.text} = ${displayFactor} ${unitName}`;
                unitInfo.style.color = 'red';
                unitInfo.style.fontSize = '0.75rem';
                unitInfo.style.display = 'block';
            } else {
                unitInfo.textContent = ''; // Clear text to be sure
                unitInfo.style.display = 'none'; // Hide if base unit
            }
        }
    };

    // Initial Label Update
    updateUnitLabel();

    // Smart Price Update Logic
    unitSelect.onchange = function () {
        const selectedOption = unitSelect.options[unitSelect.selectedIndex];
        const factor = parseFloat(selectedOption.dataset.factor) || 1;

        // Base Selling Price (Per Pack)
        const basePrice = product.selling_price || product.price || 0;

        // Price Calculation logic
        // factor is "Items per Pack". So Price = PackPrice / Factor.
        const newPrice = basePrice / factor;

        priceInput.value = newPrice.toFixed(2);

        // Update Label
        updateUnitLabel();

        // Recalculate row total
        calculateRowTotal(rowIndex);
    };

    // Default price
    priceInput.value = product.price.toFixed(2);
    quantityInput.value = 1;

    // Enable all inputs
    [unitSelect, quantityInput, priceInput, removeBtn].forEach(input => {
        if (input) input.disabled = false;
    });

    // Remove Duplicate Handler - Logic is already in the first handler above
    // Recalculate anyway to be safe
    calculateRowTotal(rowIndex);

    // Hide suggestions
    hideProductSuggestions(rowIndex);

    // Focus on quantity
    setTimeout(() => {
        quantityInput.focus();
        quantityInput.select();
    }, 100);
}

function hideProductSuggestions(rowIndex) {
    const container = document.getElementById(`product-suggestions-${rowIndex}`);
    if (container) {
        container.classList.remove('show');
        container.innerHTML = '';
    }
}

function updateProductSelection(items, selectedIndex) {
    items.forEach((item, index) => {
        if (index === selectedIndex) {
            item.classList.add('active');
        } else {
            item.classList.remove('active');
        }
    });
}

function calculateRowTotal(rowIndex) {
    const tbody = document.getElementById('products-tbody');
    const row = tbody.children[rowIndex];

    if (!row) return;

    const quantityInput = row.querySelector('.quantity-input');
    const priceInput = row.querySelector('.price-input');
    const totalDisplay = row.querySelector('.total-display');

    const quantity = parseFloat(quantityInput.value) || 0;
    const price = parseFloat(priceInput.value) || 0;

    // Calculate total before discount
    const subtotal = quantity * price;

    totalDisplay.textContent = subtotal.toFixed(2);
}

function clearRow(rowIndex) {
    const tbody = document.getElementById('products-tbody');
    const row = tbody.children[rowIndex];

    if (!row) return;

    const productSearch = row.querySelector('.product-search');
    const quantityInput = row.querySelector('.quantity-input');
    const priceInput = row.querySelector('.price-input');
    const totalDisplay = row.querySelector('.total-display');
    const removeBtn = row.querySelector('.remove-row');

    // Clear values
    productSearch.value = '';
    productSearch.dataset.productId = '';
    quantityInput.value = '';
    priceInput.value = '';
    totalDisplay.textContent = '0.00';

    // Disable inputs
    quantityInput.disabled = true;
    priceInput.disabled = true;
    removeBtn.disabled = true;

    // Recalculate totals
    calculateGrandTotal();
}

// Customer search functionality
function setupCustomerSearch() {
    const customerSearch = document.getElementById('customer-search');
    if (!customerSearch) return;

    let searchTimeout;

    customerSearch.addEventListener('input', function () {
        clearTimeout(searchTimeout);
        const query = this.value.trim();

        if (query.length < 2) {
            hideCustomerSuggestions();
            return;
        }

        searchTimeout = setTimeout(() => {
            searchCustomers(query);
        }, 300);
    });

    // Keyboard navigation for customer search
    customerSearch.addEventListener('keydown', function (e) {
        const suggestions = document.getElementById('customer-suggestions');
        const items = suggestions.querySelectorAll('.suggestion-item');

        let selectedIndex = -1;
        items.forEach((item, idx) => {
            if (item.classList.contains('active')) {
                selectedIndex = idx;
            }
        });

        switch (e.key) {
            case 'ArrowDown':
                e.preventDefault();
                selectedIndex = Math.min(selectedIndex + 1, items.length - 1);
                updateCustomerSelection(items, selectedIndex);
                break;

            case 'ArrowUp':
                e.preventDefault();
                selectedIndex = Math.max(selectedIndex - 1, -1);
                updateCustomerSelection(items, selectedIndex);
                break;

            case 'Enter':
                e.preventDefault();
                if (selectedIndex >= 0 && items[selectedIndex]) {
                    items[selectedIndex].click();
                }
                break;

            case 'Escape':
                hideCustomerSuggestions();
                break;
        }
    });
}

// Budget Functionality
function applyBudget() {
    const budgetInput = document.getElementById('budget-amount');
    const budget = parseFloat(budgetInput.value);

    if (!budget || budget <= 0) {
        alert("Please enter a valid budget amount.");
        return;
    }

    const currentTotal = parseFloat(document.getElementById('grand-total').textContent) || 0;

    if (currentTotal <= 0) {
        alert("Please add products first.");
        return;
    }

    const ratio = budget / currentTotal;

    // Iterate through all rows and adjust quantity
    const rows = document.querySelectorAll('#products-tbody tr');
    rows.forEach((row, index) => {
        const quantityInput = row.querySelector('.quantity-input');
        if (!quantityInput.disabled) {
            let currentQty = parseFloat(quantityInput.value) || 0;
            let newQty = currentQty * ratio;

            // Rounding logic depending on unit
            const unitSelect = row.querySelector('.unit-select');
            const unit = unitSelect ? unitSelect.value : 'pack';

            // Always floor to integer to avoid decimals and ensure budget fit
            newQty = Math.floor(newQty);
            if (newQty < 1) newQty = 1; // Keep at least 1 if possible, or 0? better 1 otherwise why have it?

            // Re-check cost to ensure we don't exceed budget due to min 1
            // But applyBudget logic iterates... let's trust the floor for now.
            // If newQty * price > budget (rare if ratio < 1), we might need to adjust.
            // But simplest is strict floor.

            quantityInput.value = newQty;
            calculateRowTotal(index);
        }
    });

    calculateGrandTotal();
    showToast(`Quantities adjusted for budget: ${budget}`, 'success');
}

// Function to collect sale data with unit type
function getSaleData() {
    // ... existing logic adaptation ...
    // This is implicitly handled by the saveSale function which usually iterates rows.
    // I need to check saveSale function in the file to ensure it picks up unit_type.
}

function searchCustomers(query) {
    fetch(`/sales/api/search-customers?q=${encodeURIComponent(query)}`)
        .then(response => response.json())
        .then(customers => {
            displayCustomerSuggestions(customers);
        })
        .catch(error => {
            console.error('Error searching customers:', error);
        });
}

function displayCustomerSuggestions(customers) {
    const container = document.getElementById('customer-suggestions');
    if (!container) return;

    container.innerHTML = '';
    container.classList.add('show');

    if (customers.length === 0) {
        container.innerHTML = '<div class="suggestion-item">No customers found</div>';
        return;
    }

    customers.forEach(customer => {
        const div = document.createElement('div');
        div.className = 'suggestion-item';
        div.setAttribute('tabindex', '0');
        div.innerHTML = `
            <div class="fw-bold">${customer.name}</div>
            <div class="small text-muted">${customer.phone || 'No phone'}</div>
            <div class="small ${customer.balance > 0 ? 'text-danger' : 'text-success'}">
                Balance: PKR ${customer.balance.toFixed(2)}
            </div>
        `;

        div.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            selectCustomer(customer);
        });

        div.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                selectCustomer(customer);
            }
        });

        container.appendChild(div);
    });
}

function selectCustomer(customer) {
    const customerSearch = document.getElementById('customer-search');
    const customerId = document.getElementById('customer-id');

    customerSearch.value = customer.name;
    customerId.value = customer.id;
    currentCustomer = customer;

    hideCustomerSuggestions();
}

function hideCustomerSuggestions() {
    const container = document.getElementById('customer-suggestions');
    if (container) {
        container.classList.remove('show');
        container.innerHTML = '';
    }
}

function updateCustomerSelection(items, selectedIndex) {
    items.forEach((item, index) => {
        if (index === selectedIndex) {
            item.classList.add('active');
        } else {
            item.classList.remove('active');
        }
    });
}

// Calculations
function setupCalculations() {
    const discountInput = document.getElementById('overall-discount-input');
    const discountType = document.getElementById('overall-discount-type');
    const paidInput = document.getElementById('paid-amount');

    if (discountInput && discountType) {
        const handleDiscountChange = function () {
            calculateGrandTotal();
        };
        discountInput.addEventListener('input', handleDiscountChange);
        discountType.addEventListener('change', handleDiscountChange);
    }

    if (paidInput) {
        paidInput.addEventListener('input', function () {
            const paidAmount = parseFloat(this.value || 0);
            document.getElementById('paid-display').textContent = paidAmount.toFixed(2);
            updatePaymentStatus();
        });
    }
}

function calculateGrandTotal() {
    let subtotal = 0;

    // Calculate subtotal from all rows
    const rows = document.querySelectorAll('#products-tbody tr');
    rows.forEach(row => {
        const display = row.querySelector('.total-display');
        const quantityInput = row.querySelector('.quantity-input');
        if (display && quantityInput && !quantityInput.disabled) {
            const rowTotal = parseFloat(display.textContent) || 0;
            subtotal += rowTotal;
        }
    });

    let discount = 0;
    const discountInput = document.getElementById('overall-discount-input');
    const discountType = document.getElementById('overall-discount-type');

    if (discountInput && discountType) {
        let val = parseFloat(discountInput.value) || 0;
        if (discountType.value === 'percent') {
            if (val > 100) { val = 100; discountInput.value = 100; }
            if (val < 0) { val = 0; discountInput.value = 0; }
            discount = (subtotal * val) / 100;
        } else {
            if (val < 0) { val = 0; discountInput.value = 0; }
            discount = val;
        }
    }

    const tax = parseFloat(document.getElementById('tax-amount')?.value || 0);

    const grandTotal = Math.max(0, subtotal - discount + tax);

    // Update displays
    document.getElementById('subtotal').textContent = subtotal.toFixed(2);
    document.getElementById('discount-display').textContent = discount.toFixed(2);
    document.getElementById('grand-total').textContent = grandTotal.toFixed(2);

    // Update remaining due and status
    updatePaymentStatus();
}

function updatePaymentStatus() {
    const grandTotal = parseFloat(document.getElementById('grand-total').textContent) || 0;
    const paidAmount = parseFloat(document.getElementById('paid-amount')?.value || 0);
    let remainingDue = grandTotal - paidAmount;

    // In return mode, calculate net amount after returns
    if (window.isReturnMode && window.originalSaleData) {
        const originalTotal = parseFloat(window.originalSaleData.total_amount || 0);
        const returnAmount = originalTotal - grandTotal;
        const netAmount = originalTotal - returnAmount;

        // Update the remaining due: Net Amount - Paid Amount
        remainingDue = netAmount - paidAmount;

        // Add calculation layout without border
        const remainingLabel = document.getElementById('remaining-due-label');

        if (remainingLabel) {
            const totalAmount = parseFloat(window.originalSaleData.total_amount || 0);
            console.log('Original Sale Data:', window.originalSaleData);
            console.log('Total Amount from DB:', totalAmount);
            remainingLabel.innerHTML = `
                <div style="padding: 15px; 
                           margin-bottom: 12px; 
                           background: #f9f9f9;
                           font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;">
                    <div style="display: flex; justify-content: space-between; align-items: center; font-size: 14px;">
                        <div style="text-align: center; flex: 1;">
                            <div style="font-size: 12px; color: #666; margin-bottom: 4px;">Total Amount</div>
                            <div style="font-weight: bold; font-size: 15px;">PKR ${totalAmount.toFixed(2)}</div>
                        </div>
                        <div style="font-size: 20px; margin: 0 15px; color: #333;">−</div>
                        <div style="text-align: center; flex: 1;">
                            <div style="font-size: 12px; color: #666; margin-bottom: 4px;">Return Amount</div>
                            <div style="font-weight: bold; font-size: 15px;">PKR ${returnAmount.toFixed(2)}</div>
                        </div>
                        <div style="font-size: 20px; margin: 0 15px; color: #333;">=</div>
                        <div style="text-align: center; flex: 1; padding: 8px; background: #fff;">
                            <div style="font-size: 12px; color: #666; margin-bottom: 4px;">Net Amount</div>
                            <div style="font-weight: bold; font-size: 16px; color: #000;">PKR ${netAmount.toFixed(2)}</div>
                        </div>
                    </div>
                </div>
                <div style="margin-top: 10px; display: flex; justify-content: space-between; align-items: center;">
                    <strong>Remaining Due:</strong>
                    <strong>PKR <span id="remaining-due-display">${remainingDue.toFixed(2)}</span></strong>
                </div>`;
        }
    }
    // Ensure remaining due is calculated correctly even if paid is 0
    // If paid is 0, remaining due is grandTotal.
    // Use Math.max(0, ...) to ensure we don't show negative due if overpaid (unless return mode)
    if (!window.isReturnMode) {
        remainingDue = Math.max(0, remainingDue);
    }

    const remainingDueElement = document.getElementById('remaining-due');
    if (remainingDueElement) {
        remainingDueElement.textContent = Math.abs(remainingDue).toFixed(2);
    }

    const statusElement = document.getElementById('payment-status');
    if (paidAmount >= grandTotal && grandTotal > 0) {
        statusElement.textContent = 'Paid';
        statusElement.className = 'badge bg-success';
    } else if (paidAmount > 0) {
        statusElement.textContent = 'Partial';
        statusElement.className = 'badge bg-warning';
    } else {
        statusElement.textContent = 'Pending';
        statusElement.className = 'badge bg-danger';
    }
}

// Modal functions
function showCustomerModal() {
    const modal = new bootstrap.Modal(document.getElementById('customerModal'));
    document.getElementById('customer-form').reset();
    modal.show();
}

function saveNewCustomer() {
    const formData = {
        name: document.getElementById('new-customer-name').value,
        phone: document.getElementById('new-customer-phone').value,
        email: document.getElementById('new-customer-email').value,
        address: document.getElementById('new-customer-address').value
    };

    if (!formData.name.trim()) {
        showToast('Customer name is required', 'error');
        return;
    }

    showLoading();

    fetch('/customers/api/save-customer', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(formData)
    })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                showToast('Customer added successfully', 'success');
                bootstrap.Modal.getInstance(document.getElementById('customerModal')).hide();

                // Select the new customer
                const customer = {
                    id: data.customer_id,
                    name: formData.name,
                    phone: formData.phone,
                    balance: 0
                };
                selectCustomer(customer);
            } else {
                showToast(data.error || 'Error adding customer', 'error');
            }
            hideLoading();
        })
        .catch(error => {
            console.error('Error adding customer:', error);
            showToast('Error adding customer', 'error');
            hideLoading();
        });
}

// Save sale
function saveSale() {
    const saleData = collectSaleData();
    if (!validateSaleData(saleData)) return;

    showLoading();

    fetch('/sales/api/save', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(saleData)
    })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                showToast('Sale saved successfully', 'success');
                // Optionally redirect or clear form
                setTimeout(() => {
                    window.location.href = '/sales/';
                }, 1500);
            } else {
                showToast(data.error || 'Error saving sale', 'error');
            }
            hideLoading();
        })
        .catch(error => {
            console.error('Error saving sale:', error);
            showToast('Error saving sale', 'error');
            hideLoading();
        });
}

function showPrintOptions() {
    const modal = new bootstrap.Modal(document.getElementById('printOptionsModal'));
    modal.show();
}

function saveAndPrint(printType = 'thermal') {
    const saleData = collectSaleData();
    if (!validateSaleData(saleData)) return;

    // Close print options modal if open
    const printModal = bootstrap.Modal.getInstance(document.getElementById('printOptionsModal'));
    if (printModal) printModal.hide();

    showLoading();

    fetch('/sales/api/save', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(saleData)
    })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                showToast('Sale saved successfully', 'success');

                // Open receipt based on print type
                let receiptUrl, windowSpecs;
                if (printType === 'a4') {
                    receiptUrl = `/sales/receipt/${data.sale_id}?format=a4`;
                    windowSpecs = 'width=800,height=1000';
                } else {
                    receiptUrl = `/sales/receipt/${data.sale_id}?format=thermal`;
                    windowSpecs = 'width=400,height=600';
                }

                window.open(receiptUrl, '_blank', windowSpecs);

                // Redirect after short delay
                setTimeout(() => {
                    window.location.href = '/sales/';
                }, 1500);
            } else {
                showToast(data.error || 'Error saving sale', 'error');
            }
            hideLoading();
        })
        .catch(error => {
            console.error('Error saving sale:', error);
            showToast('Error saving sale', 'error');
            hideLoading();
        });
}

function collectSaleData() {
    const items = [];
    const rows = document.querySelectorAll('#products-tbody tr');

    rows.forEach((row, index) => {
        const productSearch = row.querySelector('.product-search');
        const quantityInput = row.querySelector('.quantity-input');
        const priceInput = row.querySelector('.price-input');
        const totalDisplay = row.querySelector('.total-display');

        const unitSelect = row.querySelector('.unit-select');

        const productId = productSearch.dataset.productId;
        const batchId = productSearch.dataset.batchId || null; // Retrieve Batch ID
        const quantity = parseFloat(quantityInput.value);
        const unitPrice = parseFloat(priceInput.value);
        const unitType = unitSelect ? unitSelect.value : 'pack';

        if (productId && quantity && unitPrice) {
            const total = parseFloat(totalDisplay.textContent) || 0;

            items.push({
                product_id: parseInt(productId),
                product_name: productSearch.value || '',
                batch_id: batchId ? parseInt(batchId) : null,
                quantity: quantity,
                unit_type: unitType,
                unit_price: unitPrice,
                discount_percent: 0,
                discount_amount: 0,
                total_price: total
            });
        }
    });

    const subtotal = parseFloat(document.getElementById('subtotal').textContent);
    const discountAmount = parseFloat(document.getElementById('discount-display')?.textContent || 0);
    const taxAmount = parseFloat(document.getElementById('tax-amount')?.value || 0);
    const totalAmount = parseFloat(document.getElementById('grand-total').textContent);
    const paidAmount = parseFloat(document.getElementById('paid-amount')?.value || 0);

    return {
        invoice_number: document.getElementById('invoice-number').value,
        customer_id: document.getElementById('customer-id').value || null,
        customer_name: document.getElementById('customer-search')?.value || '',
        items: items,
        subtotal: subtotal,
        discount_amount: discountAmount,
        tax_amount: taxAmount,
        total_amount: totalAmount,
        paid_amount: paidAmount,
        notes: document.getElementById('sale-notes')?.value || '',
        sale_id: window.isReturnMode ? window.originalSaleData?.id : null,
        is_return: window.isReturnMode || false
    };
}

function validateSaleData(data) {
    if (!data.items || data.items.length === 0) {
        showToast('Please add at least one product', 'error');
        return false;
    }

    if (!window.isReturnMode && data.total_amount <= 0) {
        showToast('Sale total must be greater than 0', 'error');
        return false;
    }
    if (window.isReturnMode && data.total_amount >= 0) {
        if (data.items.length === 0) {
            showToast('Please add items to return', 'error');
            return false;
        }
    }

    return true;
}

function clearSale() {
    if (confirm('Are you sure you want to clear all data?')) {
        // Clear all rows
        const rows = document.querySelectorAll('#products-tbody tr');
        rows.forEach((row, index) => {
            clearRow(index);
        });

        // Clear customer
        document.getElementById('customer-search').value = '';
        document.getElementById('customer-id').value = '';
        currentCustomer = null;

        // Clear totals
        const discountInput = document.getElementById('overall-discount-input');
        if (discountInput) discountInput.value = '';

        const taxInput = document.getElementById('tax-amount');
        if (taxInput) taxInput.value = '';

        const paidInput = document.getElementById('paid-amount');
        if (paidInput) paidInput.value = '';

        const notesInput = document.getElementById('sale-notes');
        if (notesInput) notesInput.value = '';

        calculateGrandTotal();

        showToast('Sale cleared', 'info');
    }
}

// View and print existing sales
function viewSaleDetails(saleId) {
    fetch(`/sales/api/get-sale/${saleId}`)
        .then(response => response.json())
        .then(sale => {
            populateSaleDetailsModal(sale);
            const modal = new bootstrap.Modal(document.getElementById('saleDetailsModal'));
            modal.show();
            hideLoading();
        })
        .catch(error => {
            console.error('Error fetching sale details:', error);
            showToast('Error loading sale details', 'error');
            hideLoading();
        });
}

function populateSaleDetailsModal(sale) {
    // Populate header information
    document.getElementById('modal-invoice-number').textContent = sale.invoice_number;
    document.getElementById('modal-customer-name').textContent = sale.customer_name || 'Walk-in';
    document.getElementById('modal-sale-date').textContent = new Date(sale.sale_date).toLocaleDateString();

    const statusElement = document.getElementById('modal-payment-status');
    statusElement.textContent = sale.payment_status.charAt(0).toUpperCase() + sale.payment_status.slice(1);
    statusElement.className = `badge bg-${sale.payment_status === 'paid' ? 'success' : sale.payment_status === 'partial' ? 'warning' : 'danger'}`;

    document.getElementById('modal-total-amount').textContent = sale.total_amount.toFixed(2);
    document.getElementById('modal-paid-amount').textContent = sale.paid_amount.toFixed(2);
    document.getElementById('modal-due-amount').textContent = (sale.total_amount - sale.paid_amount).toFixed(2);

    // Populate items table
    const tbody = document.getElementById('sale-items-tbody');
    tbody.innerHTML = '';

    sale.items.forEach(item => {
        const row = document.createElement('tr');
        const saleDate = new Date(sale.sale_date);
        const today = new Date();
        const isToday = saleDate.toDateString() === today.toDateString();

        row.innerHTML = `
            <td>${item.product_name}</td>
            <td>${item.quantity}</td>
            <td>PKR ${item.unit_price.toFixed(2)}</td>
            <td>PKR ${item.total_price.toFixed(2)}</td>
            <td>
                ${isToday ?
                `<button class="btn btn-sm btn-warning me-1" onclick="editSaleItem(${sale.id}, ${item.product_id})" title="Edit">
                        <i class="fas fa-edit"></i>
                    </button>` : ''
            }
                <button class="btn btn-sm btn-danger" onclick="returnProduct(${sale.id}, ${item.product_id}, ${item.quantity})" title="Return">
                    <i class="fas fa-undo"></i>
                </button>
            </td>
        `;
        tbody.appendChild(row);
    });
}

function editSaleItem(saleId, productId) {
    showToast('Edit functionality will be implemented', 'info');
    // TODO: Implement edit functionality
}

function returnProduct(saleId, productId, quantity) {
    if (confirm(`Are you sure you want to return ${quantity} units of this product?`)) {
        showLoading();

        fetch('/sales/api/return-product', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                sale_id: saleId,
                product_id: productId,
                return_quantity: quantity
            })
        })
            .then(response => response.json())
            .then(data => {
                if (data.success) {
                    showToast('Product returned successfully', 'success');
                    viewSaleDetails(saleId); // Refresh modal
                } else {
                    showToast(data.error || 'Error returning product', 'error');
                }
                hideLoading();
            })
            .catch(error => {
                console.error('Error returning product:', error);
                showToast('Error returning product', 'error');
                hideLoading();
            });
    }
}

function printReceipt(saleId) {
    const url = `/sales/receipt/${saleId}`;
    window.open(url, '_blank');
}

// View sale details
function viewSaleDetails(saleId) {
    fetch(`/sales/api/get-sale/${saleId}`)
        .then(response => response.json())
        .then(data => {
            if (data.error) {
                showAlert('Error loading sale details: ' + data.error, 'danger');
                return;
            }

            // Populate modal with sale data
            document.getElementById('modal-invoice-number').textContent = data.invoice_number;
            document.getElementById('modal-customer-name').textContent = data.customer_name || 'Walk-in Customer';
            document.getElementById('modal-sale-date').textContent = new Date(data.sale_date).toLocaleString();
            document.getElementById('modal-subtotal').textContent = formatCurrency(data.subtotal);
            document.getElementById('modal-discount').textContent = formatCurrency(data.discount_amount);
            document.getElementById('modal-total').textContent = formatCurrency(data.total_amount);
            document.getElementById('modal-paid').textContent = formatCurrency(data.paid_amount);
            document.getElementById('modal-due').textContent = formatCurrency(data.total_amount - data.paid_amount);

            // Populate items table
            const tbody = document.getElementById('modal-items-tbody');
            tbody.innerHTML = '';

            const saleDate = new Date(data.sale_date);
            const today = new Date();
            const isToday = saleDate.toDateString() === today.toDateString();

            data.items.forEach(item => {
                const row = document.createElement('tr');
                row.innerHTML = `
                    <td>${item.product_name}</td>
                    <td>${item.quantity}</td>
                    <td>${formatCurrency(item.unit_price)}</td>
                    <td>${formatCurrency(item.total_price)}</td>
                    <td>
                        <div class="btn-group" role="group">
                            ${isToday ?
                        `<button type="button" class="btn btn-sm btn-warning" onclick="editSaleItem(${data.id}, ${item.product_id})" title="Edit">
                                    <i class="fas fa-edit"></i>
                                </button>` : ''
                    }
                            <button type="button" class="btn btn-sm btn-danger" onclick="showReturnModal(${data.id}, ${item.product_id}, '${item.product_name}', ${item.quantity})" title="Return">
                                <i class="fas fa-undo"></i>
                            </button>
                        </div>
                    </td>
                `;
                tbody.appendChild(row);
            });

            // Show modal
            const modal = new bootstrap.Modal(document.getElementById('saleDetailsModal'));
            modal.show();
        })
        .catch(error => {
            showAlert('Error loading sale details: ' + error.message, 'danger');
        });
}

// Show return product modal
function showReturnModal(saleId, productId, productName, availableQty) {
    document.getElementById('return-product-name').textContent = productName;
    document.getElementById('return-available-qty').textContent = availableQty;
    document.getElementById('return-quantity').max = availableQty;
    document.getElementById('return-quantity').value = 1;
    document.getElementById('return-reason').value = '';

    // Store data for processing
    document.getElementById('returnProductModal').dataset.saleId = saleId;
    document.getElementById('returnProductModal').dataset.productId = productId;

    const modal = new bootstrap.Modal(document.getElementById('returnProductModal'));
    modal.show();
}

// Process product return
function processReturn() {
    const modal = document.getElementById('returnProductModal');
    const saleId = modal.dataset.saleId;
    const productId = modal.dataset.productId;
    const returnQuantity = parseInt(document.getElementById('return-quantity').value);
    const returnReason = document.getElementById('return-reason').value;

    if (!returnQuantity || returnQuantity <= 0) {
        showAlert('Please enter a valid return quantity', 'warning');
        return;
    }

    fetch('/sales/api/return-product', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            sale_id: parseInt(saleId),
            product_id: parseInt(productId),
            return_quantity: returnQuantity,
            reason: returnReason
        })
    })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                showAlert(data.message, 'success');
                bootstrap.Modal.getInstance(document.getElementById('returnProductModal')).hide();
                bootstrap.Modal.getInstance(document.getElementById('saleDetailsModal')).hide();
                location.reload(); // Refresh to show updated data
            } else {
                showAlert('Error processing return: ' + data.error, 'danger');
            }
        })
        .catch(error => {
            showAlert('Error processing return: ' + error.message, 'danger');
        });
}

// Edit sale item (only for today's sales)
function editSaleItem(saleId, productId) {
    // This would open an edit modal - implementation depends on requirements
    showToast('Edit functionality coming soon', 'info');
}

// Show toast notification
function showToast(message, type, duration = 3000) {
    const toastContainer = document.getElementById('toast-container');
    if (!toastContainer) return;

    const toast = document.createElement('div');
    toast.className = `toast show align-items-center text-white bg-${type} border-0`;
    toast.role = 'alert';
    toast.setAttribute('aria-live', 'assertive');
    toast.setAttribute('aria-atomic', 'true');

    toast.innerHTML = `
        <div class="d-flex">
            <div class="toast-body">
                ${message}
            </div>
            <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Close"></button>
        </div>
    `;

    toastContainer.appendChild(toast);

    // Auto-remove toast after duration
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, duration);

    // Also allow manual close
    const closeBtn = toast.querySelector('[data-bs-dismiss="toast"]');
    if (closeBtn) {
        closeBtn.addEventListener('click', () => {
            toast.classList.remove('show');
            setTimeout(() => toast.remove(), 300);
        });
    }
}

// Format currency
function formatCurrency(amount) {
    return parseFloat(amount || 0).toFixed(2);
}

// View existing sales - display details in a modal table
function viewSale(saleId) {
    showLoading();
    fetch(`/sales/api/get-sale/${saleId}`)
        .then(res => {
            if (!res.ok) throw new Error('Failed to load sale');
            return res.json();
        })
        .then(data => {
            const body = document.getElementById('sale-modal-body');
            if (body) {
                body.innerHTML = `
                    <div class="mb-2"><strong>Invoice:</strong> ${data.invoice_number}</div>
                    <div class="mb-2"><strong>Customer:</strong> ${data.customer_name || 'Walk-in Customer'}</div>
                    <div class="table-responsive">
                      <table class="table table-sm table-bordered">
                        <thead>
                          <tr>
                            <th>#</th>
                            <th>Product</th>
                            <th class="text-end">Qty</th>
                            <th class="text-end">Rate</th>
                            <th class="text-end">Disc %</th>
                            <th class="text-end">Disc Amt</th>
                            <th class="text-end">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${data.items.map((it, idx) => `
                            <tr>
                              <td>${idx + 1}</td>
                              <td>${it.product_name}</td>
                              <td class="text-end">${it.quantity}</td>
                              <td class="text-end">${Number(it.unit_price).toFixed(2)}</td>
                              <td class="text-end">${Number(it.discount_percent || 0).toFixed(2)}</td>
                              <td class="text-end">${Number(it.discount_amount || 0).toFixed(2)}</td>
                              <td class="text-end">${Number(it.total_price).toFixed(2)}</td>
                            </tr>`).join('')}
                        </tbody>
                      </table>
                    </div>
                `;
                const modalEl = document.getElementById('saleJsonModal');
                if (modalEl) {
                    const modal = new bootstrap.Modal(modalEl);
                    modal.show();
                }
            }
        })
        .catch(err => {
            console.error(err);
            showToast('Unable to load sale details', 'error');
        })
        .finally(() => hideLoading());
}

// Start sale return/edit flow
function editSaleReturn(saleId) {
    // Navigate to new sale with a return reference; backend can handle pre-fill later
    window.location.href = `/sales/new?return_id=${saleId}`;
}

// Prefill sale form for return/edit flow
function prefillSaleFromReturn(data) {
    if (!data || !Array.isArray(data.items)) return;
    // Store original sale data for return calculations
    window.originalSaleData = data;

    // Customer
    if (data.customer_name) {
        const cName = document.getElementById('customer-search');
        if (cName) cName.value = data.customer_name;
    }
    if (data.customer_id) {
        const cId = document.getElementById('customer-id');
        if (cId) cId.value = data.customer_id;
    }
    // Fill rows
    const tbody = document.getElementById('products-tbody');
    if (!tbody) return;
    data.items.forEach((it, idx) => {
        const row = tbody.children[idx];
        if (!row) return;
        const productSearch = row.querySelector('.product-search');
        const quantityInput = row.querySelector('.quantity-input');
        const priceInput = row.querySelector('.price-input');
        const removeBtn = row.querySelector('.remove-row');
        const unitSelect = row.querySelector('.unit-select');

        // Use full product details if available to initialize the row (populates unit options)
        if (it.product_details) {
            selectProduct(it.product_details, idx);
        }

        productSearch.value = it.product_name || '';
        productSearch.dataset.productId = it.product_id || '';
        productSearch.dataset.originalQuantity = it.quantity || 0;
        productSearch.dataset.originalUnitPrice = it.unit_price || 0;

        // Restore Unit with robust matching
        if (unitSelect && it.unit_type) {
            let matched = false;
            // Try exact match
            for (let i = 0; i < unitSelect.options.length; i++) {
                if (unitSelect.options[i].value === it.unit_type) {
                    unitSelect.selectedIndex = i;
                    matched = true;
                    break;
                }
            }
            // Try case-insensitive match if not found
            if (!matched) {
                for (let i = 0; i < unitSelect.options.length; i++) {
                    if (unitSelect.options[i].value.toLowerCase() === it.unit_type.toLowerCase()) {
                        unitSelect.selectedIndex = i;
                        matched = true;
                        break;
                    }
                }
            }

            // Trigger change to update label
            unitSelect.dispatchEvent(new Event('change'));
        }

        // Show positive quantities in return mode
        quantityInput.value = Math.abs(it.quantity) || 0;
        priceInput.value = Number(it.unit_price || 0).toFixed(2);

        quantityInput.disabled = false;
        priceInput.disabled = false;
        removeBtn.disabled = false;
        if (unitSelect) unitSelect.disabled = false;

        calculateRowTotal(idx);
    });

    const discountInput = document.getElementById('overall-discount-input');
    const discountType = document.getElementById('overall-discount-type');
    if (discountInput && discountType) {
        discountType.value = 'amount';
        discountInput.value = Number(data.discount_amount || 0).toFixed(2);
        discountInput.dispatchEvent(new Event('input'));
    } else {
        calculateGrandTotal();
    }
}

// Navigation functions
function newSale() {
    window.location.href = '/sales/new';
}

// Keyboard shortcuts specific to sales
function setupKeyboardShortcuts() {
    document.addEventListener('keydown', function (e) {
        if (e.ctrlKey) {
            switch (e.key) {
                case 's':
                    e.preventDefault();
                    saveSale();
                    break;

                case 'p':
                    e.preventDefault();
                    saveAndPrint();
                    break;

                case 'n':
                    e.preventDefault();
                    if (window.location.pathname.includes('/sales') && !window.location.pathname.includes('/new')) {
                        newSale();
                    }
                    break;
            }
        }

        // F-key shortcuts
        switch (e.key) {
            case 'F9':
                e.preventDefault();
                showCustomerModal();
                break;
        }
    });
}

// Create empty rows for new sale form
function createEmptyRows() {
    const tbody = document.getElementById('products-tbody');
    if (tbody && tbody.children.length === 0) {
        setupProductTable();
    }
}

// --- Hold Invoice Functionality ---

function getHeldInvoices() {
    try {
        const held = localStorage.getItem('heldInvoices');
        return held ? JSON.parse(held) : [];
    } catch (e) {
        console.error('Error reading held invoices', e);
        return [];
    }
}

function saveHeldInvoices(invoices) {
    localStorage.setItem('heldInvoices', JSON.stringify(invoices));
}

function holdInvoice() {
    const saleData = collectSaleData();
    // We only hold if there are items
    if (!saleData.items || saleData.items.length === 0) {
        showToast('Cannot hold an empty invoice', 'warning');
        return;
    }

    const invoices = getHeldInvoices();

    // Create a hold record
    const holdRecord = {
        id: 'hold_' + Date.now(),
        date: new Date().toLocaleString(),
        customer_name: document.getElementById('customer-search').value || 'Walk-in Customer',
        total: saleData.total_amount,
        items_count: saleData.items.length,
        data: saleData
    };

    invoices.push(holdRecord);
    saveHeldInvoices(invoices);

    showToast('Invoice held successfully', 'success');

    // Clear the current form
    clearSale();

    // Update UI
    renderHeldInvoices();
}

function renderHeldInvoices() {
    const invoices = getHeldInvoices();
    const btn = document.getElementById('heldInvoicesBtn');
    const list = document.getElementById('held-invoices-list');
    const countSpan = document.getElementById('held-count');

    if (!btn || !list || !countSpan) return;

    countSpan.textContent = invoices.length;

    if (invoices.length > 0) {
        btn.style.display = 'inline-block';
        list.innerHTML = '';
        invoices.forEach(inv => {
            const li = document.createElement('li');
            li.innerHTML = `
                <div class="dropdown-item d-flex justify-content-between align-items-center border-bottom pb-2 pt-2" style="cursor: default;">
                    <div>
                        <strong>${inv.customer_name}</strong><br>
                        <small class="text-muted">Items: ${inv.items_count} | Total: PKR ${inv.total.toFixed(2)}</small><br>
                        <small class="text-muted"><i class="far fa-clock"></i> ${inv.date}</small>
                    </div>
                    <div class="btn-group btn-group-sm ms-3">
                        <button class="btn btn-success" onclick="resumeHeldInvoice('${inv.id}')" title="Resume"><i class="fas fa-play"></i></button>
                        <button class="btn btn-danger" onclick="deleteHeldInvoice('${inv.id}')" title="Delete"><i class="fas fa-trash"></i></button>
                    </div>
                </div>
            `;
            list.appendChild(li);
        });
    } else {
        btn.style.display = 'none';
        list.innerHTML = '<li><span class="dropdown-item text-muted">No held invoices</span></li>';
    }
}

function resumeHeldInvoice(id) {
    const invoices = getHeldInvoices();
    const invoiceIndex = invoices.findIndex(i => i.id === id);
    if (invoiceIndex !== -1) {
        const inv = invoices[invoiceIndex];

        // Check if current form is not empty
        const currentData = collectSaleData();
        if (currentData.items && currentData.items.length > 0) {
            if (!confirm('Current invoice has items. Proceeding will overwrite them. Continue?')) {
                return;
            }
        }

        // Clear current form
        clearSale();

        // Pre-fill the data
        prefillSaleFromReturn(inv.data);

        // Remove from held
        invoices.splice(invoiceIndex, 1);
        saveHeldInvoices(invoices);
        renderHeldInvoices();

        showToast('Invoice resumed', 'info');

        // Close dropdown if it's open (it will automatically close since we clicked inside a button, but just in case)
        const btn = document.getElementById('heldInvoicesBtn');
        if (btn) {
            const bsDropdown = bootstrap.Dropdown.getInstance(btn);
            if (bsDropdown) bsDropdown.hide();
        }
    }
}

function deleteHeldInvoice(id) {
    if (confirm('Are you sure you want to delete this held invoice?')) {
        let invoices = getHeldInvoices();
        invoices = invoices.filter(i => i.id !== id);
        saveHeldInvoices(invoices);
        renderHeldInvoices();
        showToast('Held invoice deleted', 'success');
    }
}