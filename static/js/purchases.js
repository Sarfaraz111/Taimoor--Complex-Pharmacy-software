// Purchases Module JavaScript

let currentPurchaseItems = [];
let currentSupplier = null;

// Initialize purchases module
document.addEventListener('DOMContentLoaded', function () {
    if (window.location.pathname.includes('/purchases')) {
        initializePurchasesModule();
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
            try { window.isReturnMode = true; prefillPurchaseFromReturn(data); } catch (e) { console.error('Prefill error', e); }
        }
    }
});

// Navigate to new purchase page
function newPurchase() {
    window.location.href = '/purchases/new';
}

// Print purchase receipt function
function printLastPurchase() {
    if (window.lastPurchaseId) {
        printPurchaseReceipt(window.lastPurchaseId);
    } else {
        showToast('No purchase to print', 'error');
    }
}

function printPurchaseReceipt(purchaseId) {
    const printWindow = window.open(`/purchases/receipt/${purchaseId}?auto-print=true`, '_blank', 'width=400,height=600');
    if (!printWindow) {
        showToast('Please allow popups for printing', 'error');
    }
}

// Show print options modal
function showPrintOptions() {
    const modal = new bootstrap.Modal(document.getElementById('printOptionsModal'));
    modal.show();
}

// Save and print purchase
function saveAndPrint(printType = 'thermal') {
    const purchaseData = collectPurchaseData();
    if (!validatePurchaseData(purchaseData)) return;

    // Close print options modal if open
    const printModal = bootstrap.Modal.getInstance(document.getElementById('printOptionsModal'));
    if (printModal) printModal.hide();

    showLoading();

    fetch('/purchases/api/save', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(purchaseData)
    })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                showToast('Purchase saved successfully', 'success');

                // Open receipt based on print type
                let receiptUrl, windowSpecs;
                if (printType === 'a4') {
                    receiptUrl = `/purchases/receipt/${data.purchase_id}?format=a4`;
                    windowSpecs = 'width=800,height=1000';
                } else {
                    receiptUrl = `/purchases/receipt/${data.purchase_id}?format=thermal&auto-print=true`;
                    windowSpecs = 'width=400,height=600';
                }

                window.open(receiptUrl, '_blank', windowSpecs);

                // Redirect after short delay
                setTimeout(() => {
                    window.location.href = '/purchases/';
                }, 1500);
            } else {
                showToast(data.error || 'Error saving purchase', 'error');
            }
            hideLoading();
        })
        .catch(error => {
            console.error('Error saving purchase:', error);
            showToast('Error saving purchase', 'error');
            hideLoading();
        });
}

// Global click handler to hide suggestions
document.addEventListener('click', function (e) {
    // Hide supplier suggestions if clicking outside
    if (!e.target.closest('#supplier-search') && !e.target.closest('#supplier-suggestions')) {
        hideSupplierSuggestions();
    }

    // Hide product suggestions if clicking outside any product search
    if (!e.target.closest('.product-search') && !e.target.closest('.suggestions-dropdown')) {
        for (let i = 0; i < 50; i++) {
            hidePurchaseProductSuggestions(i);
        }
    }
});

function initializePurchasesModule() {
    setupPurchaseProductTable();
    setupSupplierSearch();
    setupPurchaseCalculations();
    setupPurchaseKeyboardShortcuts();

    // Load initial data if this is a new purchase
    if (document.getElementById('products-tbody')) {
        createEmptyPurchaseRows();
    }
}

// Setup product table for purchases
function setupPurchaseProductTable() {
    const tbody = document.getElementById('products-tbody');
    if (!tbody) return;

    // Clear existing rows
    tbody.innerHTML = '';

    // Create 50 rows
    for (let i = 0; i < 50; i++) {
        createPurchaseProductRow(i);
    }

    // Set table container height to show only 7 rows
    const tableContainer = document.querySelector('.table-container');
    if (tableContainer) {
        tableContainer.style.height = '300px';
        tableContainer.style.overflowY = 'auto';
    }
}

function createPurchaseProductRow(index) {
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
            <input type="text" 
                   class="form-control batch-input" 
                   placeholder="Batch #" 
                   data-row="${index}"
                   disabled>
        </td>
        <td>
            <input type="date" 
                   class="form-control expiry-input" 
                   data-row="${index}"
                   disabled>
        </td>
        <td>
             <select class="form-select unit-input" 
                     data-row="${index}"
                     style="background-color: #fff;" 
                     disabled>
                <option value="">Unit</option>
             </select>
        </td>
        <td>
            <input type="number" 
                   class="form-control quantity-input" 
                   min="1" 
                   step="1" 
                   data-row="${index}"
                   disabled>
        </td>
        <td>
            <input type="number" 
                   class="form-control cost-input" 
                   min="0" 
                   step="0.01" 
                   data-row="${index}"
                   disabled>
        </td>
        <td>
            <input type="number" 
                   class="form-control discount-percent-input" 
                   min="0" 
                   max="100" 
                   step="0.01" 
                   data-row="${index}"
                   disabled>
        </td>
        <td>
            <input type="number" 
                   class="form-control discount-amount-input" 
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
    setupPurchaseRowEventListeners(row, index);
}

function setupPurchaseRowEventListeners(row, index) {
    const productSearch = row.querySelector('.product-search');
    const quantityInput = row.querySelector('.quantity-input');
    const costInput = row.querySelector('.cost-input');
    const removeBtn = row.querySelector('.remove-row');

    // Product search
    setupPurchaseProductSearch(productSearch, index);

    // Quantity change
    quantityInput.addEventListener('input', function () {
        calculatePurchaseRowTotal(index);
    });

    // Cost change
    costInput.addEventListener('input', function () {
        calculatePurchaseRowTotal(index);
    });

    // Discount percent change
    const discountPercentInput = row.querySelector('.discount-percent-input');
    const discountAmountInput = row.querySelector('.discount-amount-input');

    discountPercentInput.addEventListener('input', function () {
        // Clear discount amount when percentage is changed
        discountAmountInput.value = '0.00';
        calculatePurchaseRowTotal(index);
    });

    // Discount amount change
    discountAmountInput.addEventListener('input', function () {
        // Clear discount percentage when amount is changed
        discountPercentInput.value = '0.00';
        calculatePurchaseRowTotal(index);
    });

    // Remove row
    removeBtn.addEventListener('click', function () {
        clearPurchaseRow(index);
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
            costInput.focus();
        }
    });

    costInput.addEventListener('keydown', function (e) {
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
}

function setupPurchaseProductSearch(input, rowIndex) {
    let searchTimeout;

    input.addEventListener('input', function () {
        clearTimeout(searchTimeout);
        const query = this.value.trim();

        if (query.length < 2) {
            hidePurchaseProductSuggestions(rowIndex);
            return;
        }

        searchTimeout = setTimeout(() => {
            searchPurchaseProducts(query, rowIndex);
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
                updatePurchaseProductSelection(items, selectedIndex);
                break;

            case 'ArrowUp':
                e.preventDefault();
                selectedIndex = Math.max(selectedIndex - 1, -1);
                updatePurchaseProductSelection(items, selectedIndex);
                break;

            case 'Enter':
                e.preventDefault();
                if (selectedIndex >= 0 && items[selectedIndex]) {
                    items[selectedIndex].click();
                }
                break;

            case 'Escape':
                hidePurchaseProductSuggestions(rowIndex);
                break;
        }
    });
}

function searchPurchaseProducts(query, rowIndex) {
    showLoading();

    fetch(`/purchases/api/search-products-for-purchase?q=${encodeURIComponent(query)}`)
        .then(response => response.json())
        .then(products => {
            displayPurchaseProductSuggestions(products, rowIndex);
            hideLoading();
        })
        .catch(error => {
            console.error('Error searching products:', error);
            hideLoading();
        });
}

function displayPurchaseProductSuggestions(products, rowIndex) {
    const container = document.getElementById(`product-suggestions-${rowIndex}`);
    if (!container) return;

    container.innerHTML = '';
    container.classList.add('show');

    if (products.length === 0) {
        container.innerHTML = '<div class="suggestion-item">No products found</div>';
        return;
    }

    products.forEach((product, index) => {
        const div = document.createElement('div');
        div.className = 'suggestion-item';
        div.setAttribute('tabindex', '0');
        div.innerHTML = `
            <div class="fw-bold">${product.name}</div>
            <div class="small text-muted">SKU: ${product.sku} | Stock: ${product.stock} ${product.unit}</div>
            <div class="small text-info">Cost: PKR ${product.cost_price.toFixed(2)} | Selling: PKR ${product.selling_price.toFixed(2)}</div>
        `;

        div.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            selectPurchaseProduct(product, rowIndex);
        });

        // Add keyboard support
        div.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                selectPurchaseProduct(product, rowIndex);
            }
        });

        container.appendChild(div);
    });
}

function selectPurchaseProduct(product, rowIndex) {
    const tbody = document.getElementById('products-tbody');
    const row = tbody.children[rowIndex];

    if (!row) return;

    const productSearch = row.querySelector('.product-search');
    const unitInput = row.querySelector('.unit-input');
    const quantityInput = row.querySelector('.quantity-input');
    const costInput = row.querySelector('.cost-input');
    const discountPercentInput = row.querySelector('.discount-percent-input');
    const discountAmountInput = row.querySelector('.discount-amount-input');
    const removeBtn = row.querySelector('.remove-row');

    // Set product data
    productSearch.value = product.name;
    productSearch.dataset.productId = product.id;

    // Populate Unit Dropdown
    // Populate Unit Dropdown
    if (unitInput) {
        unitInput.innerHTML = '';
        unitInput.disabled = false;

        let options = [];
        // Default Option: Main Unit
        options.push({ value: product.unit, text: product.unit, factor: 1 });

        // Handle Sub-Units (Smart Detection)
        if (product.unit_config) {
            for (const [unitName, factor] of Object.entries(product.unit_config)) {
                if (unitName !== product.unit) {
                    options.push({ value: unitName, text: unitName, factor: parseFloat(factor) });
                }
            }
        }
        // Legacy Fallback
        else if (product.packing_size > 1 && product.allow_loose) {
            options.push({ value: 'Loose', text: 'Loose', factor: product.packing_size });
        }

        // Add options to select
        const uniqueOptions = [...new Set(options.map(o => o.value))].map(val => options.find(o => o.value === val));

        uniqueOptions.forEach(opt => {
            const option = document.createElement('option');
            option.value = opt.value;
            option.textContent = opt.text;
            option.dataset.factor = opt.factor;
            unitInput.appendChild(option);
        });

        // Default select
        unitInput.value = product.unit || 'pcs';

        // Add Change Listener for Price Update
        unitInput.onchange = function () {
            const selectedOption = unitInput.options[unitInput.selectedIndex];
            const factor = parseFloat(selectedOption.dataset.factor) || 1;
            const basePrice = product.cost_price;
            const newPrice = basePrice / factor;

            costInput.value = newPrice.toFixed(2);
            calculatePurchaseRowTotal(rowIndex);
            calculatePurchaseGrandTotal();
        };
    }
    costInput.value = product.cost_price.toFixed(2);
    quantityInput.value = 1;
    discountPercentInput.value = '0.00';
    discountAmountInput.value = '0.00';

    // Enable inputs
    discountPercentInput.disabled = false;
    discountAmountInput.disabled = false;

    // Enable Batch & Expiry inputs
    const batchInput = row.querySelector('.batch-input');
    const expiryInput = row.querySelector('.expiry-input');
    if (batchInput) {
        batchInput.disabled = false;
        if (product.batches && product.batches.length > 0) {
            // Optional: Prefill with first batch? Or let user choose? 
            // User asked for "editable", so just enabling is key.
            // If the user selected a specific batch from the dropdown, we should populate it.
            // But currently selectPurchaseProduct receives 'product' or 'product with batch info'?
            // The suggestion item click handler passes 'product'. 
            // If it was a batch suggestion, we need to handle that.

            // Wait, looking at displayPurchaseProductSuggestions:
            /*
            products.forEach((product, index) => {
                 // ... create div ...
                 selectPurchaseProduct(product, rowIndex);
            });
            */
            // The search API returns products. It includes 'batches' list?
            // Let's check admin/purchases.py search_products_for_purchase.
            // It currently returns basic product info. It does NOT return batches.
            // Purchases usually involve ADDING new stock (new batch) or adding to existing.
            // So enabling the fields is the right move for New Purchase.
        }
    }
    if (expiryInput) expiryInput.disabled = false;

    // Enable inputs
    quantityInput.disabled = false;
    costInput.disabled = false;
    removeBtn.disabled = false;

    // Hide suggestions
    hidePurchaseProductSuggestions(rowIndex);

    // Calculate total
    calculatePurchaseRowTotal(rowIndex);
    calculatePurchaseGrandTotal();

    // Focus on quantity
    setTimeout(() => {
        quantityInput.focus();
        quantityInput.select();
    }, 100);
}

function hidePurchaseProductSuggestions(rowIndex) {
    const container = document.getElementById(`product-suggestions-${rowIndex}`);
    if (container) {
        container.classList.remove('show');
        container.innerHTML = '';
    }
}

function updatePurchaseProductSelection(items, selectedIndex) {
    items.forEach((item, index) => {
        if (index === selectedIndex) {
            item.classList.add('active');
        } else {
            item.classList.remove('active');
        }
    });
}

function calculatePurchaseRowTotal(rowIndex) {
    const tbody = document.getElementById('products-tbody');
    const row = tbody.children[rowIndex];

    if (!row) return;

    const quantityInput = row.querySelector('.quantity-input');
    const costInput = row.querySelector('.cost-input');
    const discountPercentInput = row.querySelector('.discount-percent-input');
    const discountAmountInput = row.querySelector('.discount-amount-input');
    const totalDisplay = row.querySelector('.total-display');

    const quantity = parseFloat(quantityInput.value) || 0;
    const cost = parseFloat(costInput.value) || 0;
    const discountPercent = parseFloat(discountPercentInput.value) || 0;
    let discountAmount = parseFloat(discountAmountInput.value) || 0;

    // Calculate total before discount
    const subtotal = quantity * cost;

    // If discount percent is provided, calculate the discount amount
    if (discountPercent > 0 && discountAmount === 0) {
        discountAmount = subtotal * (discountPercent / 100);
        discountAmountInput.value = discountAmount.toFixed(2);
    }

    // Calculate total after discount, always positive
    const total = Math.max(0, subtotal - discountAmount);

    totalDisplay.textContent = total.toFixed(2);

    // Recalculate grand total
    calculatePurchaseGrandTotal();
}

function clearPurchaseRow(rowIndex) {
    const tbody = document.getElementById('products-tbody');
    const row = tbody.children[rowIndex];

    if (!row) return;

    const productSearch = row.querySelector('.product-search');
    const quantityInput = row.querySelector('.quantity-input');
    const costInput = row.querySelector('.cost-input');
    const discountPercentInput = row.querySelector('.discount-percent-input');
    const discountAmountInput = row.querySelector('.discount-amount-input');
    const totalDisplay = row.querySelector('.total-display');
    const removeBtn = row.querySelector('.remove-row');

    // Clear values
    productSearch.value = '';
    productSearch.dataset.productId = '';
    const unitInput = row.querySelector('.unit-input');
    if (unitInput) unitInput.value = '';
    quantityInput.value = '';
    costInput.value = '';
    discountPercentInput.value = '0.00';
    discountAmountInput.value = '0.00';
    totalDisplay.textContent = '0.00';

    // Disable inputs
    quantityInput.disabled = true;
    costInput.disabled = true;
    discountPercentInput.disabled = true;
    discountAmountInput.disabled = true;
    removeBtn.disabled = true;

    // Recalculate totals
    calculatePurchaseGrandTotal();
}

// Supplier search functionality
function setupSupplierSearch() {
    const supplierSearch = document.getElementById('supplier-search');
    if (!supplierSearch) return;

    let searchTimeout;

    supplierSearch.addEventListener('input', function () {
        clearTimeout(searchTimeout);
        const query = this.value.trim();

        if (query.length < 2) {
            hideSupplierSuggestions();
            return;
        }

        searchTimeout = setTimeout(() => {
            searchSuppliers(query);
        }, 300);
    });

    // Keyboard navigation for supplier search
    supplierSearch.addEventListener('keydown', function (e) {
        const suggestions = document.getElementById('supplier-suggestions');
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
                updateSupplierSelection(items, selectedIndex);
                break;

            case 'ArrowUp':
                e.preventDefault();
                selectedIndex = Math.max(selectedIndex - 1, -1);
                updateSupplierSelection(items, selectedIndex);
                break;

            case 'Enter':
                e.preventDefault();
                if (selectedIndex >= 0 && items[selectedIndex]) {
                    items[selectedIndex].click();
                }
                break;

            case 'Escape':
                hideSupplierSuggestions();
                break;
        }
    });
}

function searchSuppliers(query) {
    fetch(`/purchases/api/search-suppliers?q=${encodeURIComponent(query)}`)
        .then(response => response.json())
        .then(suppliers => {
            displaySupplierSuggestions(suppliers);
        })
        .catch(error => {
            console.error('Error searching suppliers:', error);
        });
}

function displaySupplierSuggestions(suppliers) {
    const container = document.getElementById('supplier-suggestions');
    if (!container) return;

    container.innerHTML = '';
    container.classList.add('show');

    if (suppliers.length === 0) {
        container.innerHTML = '<div class="suggestion-item">No suppliers found</div>';
        return;
    }

    suppliers.forEach(supplier => {
        const div = document.createElement('div');
        div.className = 'suggestion-item';
        div.setAttribute('tabindex', '0');
        div.innerHTML = `
            <div class="fw-bold">${supplier.name}</div>
            <div class="small text-muted">${supplier.phone || 'No phone'}</div>
            <div class="small ${supplier.balance > 0 ? 'text-danger' : 'text-success'}">
                Balance: PKR ${supplier.balance.toFixed(2)}
            </div>
        `;

        div.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            selectSupplier(supplier);
        });

        div.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                selectSupplier(supplier);
            }
        });

        container.appendChild(div);
    });
}

function selectSupplier(supplier) {
    const supplierSearch = document.getElementById('supplier-search');
    const supplierId = document.getElementById('supplier-id');

    supplierSearch.value = supplier.name;
    supplierId.value = supplier.id;
    currentSupplier = supplier;

    hideSupplierSuggestions();
}

function hideSupplierSuggestions() {
    const container = document.getElementById('supplier-suggestions');
    if (container) {
        container.classList.remove('show');
        container.innerHTML = '';
    }
}

function showSupplierModal() {
    const supplierModal = new bootstrap.Modal(document.getElementById('supplierModal'));
    supplierModal.show();
}

function updateSupplierSelection(items, selectedIndex) {
    items.forEach((item, index) => {
        if (index === selectedIndex) {
            item.classList.add('active');
        } else {
            item.classList.remove('active');
        }
    });
}

// Purchase calculations
function setupPurchaseCalculations() {
    const taxPercentInput = document.getElementById('tax-percent');
    const paidInput = document.getElementById('paid-amount');

    if (taxPercentInput) {
        taxPercentInput.addEventListener('input', calculatePurchaseGrandTotal);
    }

    if (paidInput) {
        paidInput.addEventListener('input', calculatePurchaseGrandTotal);
    }
}

function calculatePurchaseGrandTotal() {
    const rows = document.querySelectorAll('#products-tbody tr');
    let subtotal = 0;
    let totalAfterRowDiscounts = 0;

    rows.forEach(row => {
        const quantity = parseFloat(row.querySelector('.quantity-input').value) || 0;
        const cost = parseFloat(row.querySelector('.cost-input').value) || 0;
        const display = row.querySelector('.total-display');
        const rowTotal = parseFloat(display.textContent) || 0;

        if (quantity > 0 && cost > 0) {
            subtotal += (quantity * cost);
            totalAfterRowDiscounts += rowTotal;
        }
    });

    const itemLevelDiscount = subtotal - totalAfterRowDiscounts;

    const taxPercent = parseFloat(document.getElementById('tax-percent').value) || 0;
    const taxAmount = (totalAfterRowDiscounts * taxPercent) / 100;

    const grandTotal = totalAfterRowDiscounts + taxAmount;

    const paidAmount = parseFloat(document.getElementById('paid-amount').value) || 0;
    let remainingDues = grandTotal - paidAmount;

    // In return mode, adjust calculations
    if (window.isReturnMode && window.originalPurchaseData) {
        const originalTotal = parseFloat(window.originalPurchaseData.total_amount || 0);
        const returnAmount = originalTotal - grandTotal; // Amount being returned to supplier
        const netAmount = grandTotal; // The new total of the purchase

        remainingDues = netAmount - paidAmount;

        const remainingLabel = document.getElementById('remaining-dues-label');
        if (remainingLabel) {
            remainingLabel.innerHTML = `
                <div style="padding: 15px; margin-bottom: 12px; background: #f9f9f9; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;">
                    <div style="display: flex; justify-content: space-between; align-items: center; font-size: 14px;">
                        <div style="text-align: center; flex: 1;">
                            <div style="font-size: 12px; color: #666; margin-bottom: 4px;">Original Total</div>
                            <div style="font-weight: bold; font-size: 15px;">PKR ${originalTotal.toFixed(2)}</div>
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
                    <strong>PKR <span id="remaining-dues-display">${remainingDues.toFixed(2)}</span></strong>
                </div>`;
        }
    } else {
        remainingDues = Math.max(0, remainingDues);
    }

    document.getElementById('subtotal').textContent = subtotal.toFixed(2);
    document.getElementById('total-discount-display').textContent = itemLevelDiscount.toFixed(2);
    document.getElementById('tax-amount-display').textContent = taxAmount.toFixed(2);
    document.getElementById('grand-total').textContent = grandTotal.toFixed(2);
    document.getElementById('paid-display').textContent = paidAmount.toFixed(2);
    document.getElementById('remaining-dues').textContent = remainingDues.toFixed(2);

    return grandTotal;
}


function saveNewSupplier() {
    const formData = {
        name: document.getElementById('new-supplier-name').value,
        phone: document.getElementById('new-supplier-phone').value,
        email: document.getElementById('new-supplier-email').value,
        address: document.getElementById('new-supplier-address').value
    };

    if (!formData.name.trim()) {
        showToast('Supplier name is required', 'error');
        return;
    }

    showLoading();

    fetch('/suppliers/api/save-supplier', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(formData)
    })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                showToast('Supplier added successfully', 'success');
                bootstrap.Modal.getInstance(document.getElementById('supplierModal')).hide();

                // Select the new supplier
                const supplier = {
                    id: data.supplier_id,
                    name: formData.name,
                    phone: formData.phone,
                    balance: 0
                };
                selectSupplier(supplier);
            } else {
                showToast(data.error || 'Error adding supplier', 'error');
            }
            hideLoading();
        })
        .catch(error => {
            console.error('Error adding supplier:', error);
            showToast('Error adding supplier', 'error');
            hideLoading();
        });
}

// Save purchase
function savePurchase() {
    const purchaseData = collectPurchaseData();
    if (!validatePurchaseData(purchaseData)) return;

    showLoading();

    fetch('/purchases/api/save', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(purchaseData)
    })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                showToast('Purchase saved successfully', 'success');

                // Show print button and store purchase ID
                const printBtn = document.getElementById('print-purchase-btn');
                if (printBtn) {
                    printBtn.style.display = 'inline-block';
                    window.lastPurchaseId = data.purchase_id;
                }

                setTimeout(() => clearPurchase(), 2000);
            } else {
                showToast(data.error || 'Error saving purchase', 'error');
            }
            hideLoading();
        })
        .catch(error => {
            console.error('Error saving purchase:', error);
            showToast('Error saving purchase', 'error');
            hideLoading();
        });
}

function collectPurchaseData() {
    const items = [];
    const rows = document.querySelectorAll('#products-tbody tr');

    rows.forEach((row, index) => {
        const productSearch = row.querySelector('.product-search');
        const quantityInput = row.querySelector('.quantity-input');
        const costInput = row.querySelector('.cost-input');
        const discountPercentInput = row.querySelector('.discount-percent-input');
        const discountAmountInput = row.querySelector('.discount-amount-input');
        const totalDisplay = row.querySelector('.total-display');

        const productId = productSearch.dataset.productId;
        const quantity = parseInt(quantityInput.value);
        const unitCost = parseFloat(costInput.value);

        if (productId && quantity && !isNaN(unitCost)) {
            const discountPercent = parseFloat(discountPercentInput.value) || 0;
            const discountAmount = parseFloat(discountAmountInput.value) || 0; // Fix: Get value from input, not self
            const total = parseFloat(totalDisplay.textContent) || 0;
            const batchNumber = row.querySelector('.batch-input').value;
            const expiryDate = row.querySelector('.expiry-input').value;
            const selectedUnit = row.querySelector('.unit-input') ? row.querySelector('.unit-input').value : 'pcs';

            items.push({
                product_id: parseInt(productId),
                quantity: quantity,
                unit_cost: unitCost,
                discount_percent: discountPercent,
                discount_amount: discountAmount,
                total_cost: total,
                batch_number: batchNumber,
                expiry_date: expiryDate,
                unit: selectedUnit
            });
        }
    });

    const subtotal = parseFloat(document.getElementById('subtotal').textContent);
    const discountAmount = parseFloat(document.getElementById('total-discount-display').textContent || 0);
    const taxAmount = parseFloat(document.getElementById('tax-amount-display').textContent || 0);
    const totalAmount = parseFloat(document.getElementById('grand-total').textContent);
    const paidAmount = parseFloat(document.getElementById('paid-amount')?.value || 0);

    return {
        invoice_number: document.getElementById('invoice-number').value,
        supplier_id: document.getElementById('supplier-id').value || null,
        items: items,
        subtotal: subtotal,
        discount_amount: discountAmount,
        tax_amount: taxAmount,
        total_amount: totalAmount,
        paid_amount: paidAmount,
        notes: document.getElementById('purchase-notes')?.value || '',
        purchase_id: window.isReturnMode ? window.originalPurchaseData?.id : null
    };
}

function validatePurchaseData(data) {
    if (!data.items || data.items.length === 0) {
        showToast('Please add at least one product', 'error');
        return false;
    }

    if (data.total_amount <= 0) {
        showToast('Purchase total must be greater than 0', 'error');
        return false;
    }

    return true;
}

function clearPurchase() {
    if (confirm('Are you sure you want to clear all data?')) {
        // Clear all rows
        const rows = document.querySelectorAll('#products-tbody tr');
        rows.forEach((row, index) => {
            clearPurchaseRow(index);
        });

        // Clear supplier
        document.getElementById('supplier-search').value = '';
        document.getElementById('supplier-id').value = '';
        currentSupplier = null;

        // Clear totals
        document.getElementById('discount-amount').value = '';
        document.getElementById('tax-amount').value = '';
        document.getElementById('paid-amount').value = '';
        document.getElementById('purchase-notes').value = '';

        calculatePurchaseGrandTotal();

        showToast('Purchase cleared', 'info');
    }
}

// View existing purchases - display details in a modal table
function viewPurchase(purchaseId) {
    showLoading();
    fetch(`/purchases/api/get-purchase/${purchaseId}`)
        .then(res => {
            if (!res.ok) throw new Error('Failed to load purchase');
            return res.json();
        })
        .then(data => {
            const body = document.getElementById('purchase-modal-body');
            if (body) {
                body.innerHTML = `
                    <div class="mb-2"><strong>Invoice:</strong> ${data.invoice_number}</div>
                    <div class="mb-2"><strong>Supplier:</strong> ${data.supplier_name || 'Unknown'}</div>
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
                              <td class="text-end">${Number(it.unit_cost).toFixed(2)}</td>
                              <td class="text-end">${Number(it.discount_percent || 0).toFixed(2)}</td>
                              <td class="text-end">${Number(it.discount_amount || 0).toFixed(2)}</td>
                              <td class="text-end">${Number(it.total_cost).toFixed(2)}</td>
                            </tr>`).join('')}
                        </tbody>
                      </table>
                    </div>
                `;
                const modalEl = document.getElementById('purchaseJsonModal');
                if (modalEl) {
                    const modal = new bootstrap.Modal(modalEl);
                    modal.show();
                }
            }
        })
        .catch(err => {
            console.error(err);
            showToast('Unable to load purchase details', 'error');
        })
        .finally(() => hideLoading());
}

// Start purchase return/edit flow (placeholder route)
function editPurchaseReturn(purchaseId) {
    // Navigate to new purchase with a return reference; backend can handle pre-fill later
    window.location.href = `/purchases/new?return_id=${purchaseId}`;
}

// Navigation functions
function newPurchase() {
    window.location.href = '/purchases/new';
}

// Keyboard shortcuts specific to purchases
function setupPurchaseKeyboardShortcuts() {
    document.addEventListener('keydown', function (e) {
        if (e.ctrlKey) {
            switch (e.key) {
                case 's':
                    e.preventDefault();
                    if (window.location.pathname.includes('/purchases')) {
                        savePurchase();
                    }
                    break;

                case 'n':
                    e.preventDefault();
                    if (window.location.pathname.includes('/purchases') && !window.location.pathname.includes('/new')) {
                        newPurchase();
                    }
                    break;
            }
        }

        // F-key shortcuts
        switch (e.key) {
            case 'F10':
                e.preventDefault();
                showSupplierModal();
                break;
        }
    });
}

// Create empty rows for new purchase form
function createEmptyPurchaseRows() {
    const tbody = document.getElementById('products-tbody');
    if (tbody && tbody.children.length === 0) {
        setupPurchaseProductTable();
    }
}

// Prefill purchase form for return/edit flow
function prefillPurchaseFromReturn(data) {
    if (!data || !Array.isArray(data.items)) return;
    // Store original purchase data for return calculations
    window.originalPurchaseData = data;

    // Supplier
    if (data.supplier_name) {
        const sName = document.getElementById('supplier-search');
        if (sName) sName.value = data.supplier_name;
    }
    if (data.supplier_id) {
        const sId = document.getElementById('supplier-id');
        if (sId) sId.value = data.supplier_id;
    }
    // Fill rows
    const tbody = document.getElementById('products-tbody');
    if (!tbody) return;
    data.items.forEach((it, idx) => {
        const row = tbody.children[idx];
        if (!row) return;
        const productSearch = row.querySelector('.product-search');
        const quantityInput = row.querySelector('.quantity-input');
        const costInput = row.querySelector('.cost-input');
        const discountPercentInput = row.querySelector('.discount-percent-input');
        const discountAmountInput = row.querySelector('.discount-amount-input');
        const removeBtn = row.querySelector('.remove-row');

        // Populate options via the existing select tool with its product logic
        if (it.product_details) {
            selectPurchaseProduct(it.product_details, idx);
        }

        productSearch.value = it.product_name || '';
        productSearch.dataset.productId = it.product_id || '';
        productSearch.dataset.originalQuantity = it.quantity || 0;
        productSearch.dataset.originalUnitCost = it.unit_cost || 0;
        productSearch.dataset.originalDiscountPercent = it.discount_percent || 0;
        productSearch.dataset.originalDiscountAmount = it.discount_amount || 0;

        // Populate inputs
        quantityInput.value = Math.abs(it.quantity) || 0;
        costInput.value = Number(it.unit_cost || 0).toFixed(2);
        discountPercentInput.value = Number(it.discount_percent || 0).toFixed(2);
        discountAmountInput.value = Number(it.discount_amount || 0).toFixed(2);

        // Batch and Expiry
        const batchInput = row.querySelector('.batch-input');
        const expiryInput = row.querySelector('.expiry-input');

        if (batchInput) {
            batchInput.disabled = false;
            batchInput.value = it.batch_number || '';
        }

        if (expiryInput) {
            expiryInput.disabled = false;
            expiryInput.value = it.expiry_date || '';
        }

        // Set selected unit 
        const unitInput = row.querySelector('.unit-input');
        if (unitInput && it.unit_type) {
            let matched = false;
            for (let i = 0; i < unitInput.options.length; i++) {
                if (unitInput.options[i].value === it.unit_type || unitInput.options[i].value.toLowerCase() === it.unit_type.toLowerCase()) {
                    unitInput.selectedIndex = i;
                    matched = true;
                    break;
                }
            }
            // Trigger change to update labels, then reset costs overriden by it
            unitInput.dispatchEvent(new Event('change'));
            costInput.value = Number(it.unit_cost || 0).toFixed(2);
        }

        if (unitInput) {
            unitInput.disabled = false;
        }

        quantityInput.disabled = false;
        costInput.disabled = false;
        discountPercentInput.disabled = false;
        discountAmountInput.disabled = false;
        removeBtn.disabled = false;

        calculatePurchaseRowTotal(idx);
    });
    calculatePurchaseGrandTotal();
}
