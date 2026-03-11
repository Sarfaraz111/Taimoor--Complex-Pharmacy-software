// Inventory Module JavaScript

let currentProductId = null;
let categoriesCache = [];

// Initialize inventory module
document.addEventListener('DOMContentLoaded', function () {
    if (window.location.pathname.includes('/inventory')) {
        initializeInventoryModule();
    }
});

function initializeInventoryModule() {
    loadProducts();
    loadCategories();
    setupInventorySearch();
    setupInventoryKeyboardShortcuts();
}

// Load products with pagination and filters
function loadProducts(page = 1) {
    const search = document.getElementById('search-products').value;
    const categoryId = document.getElementById('category-filter').value;
    const stockFilter = document.getElementById('stock-filter').value;

    let url = `/inventory/api/products?page=${page}`;
    if (search) url += `&search=${encodeURIComponent(search)}`;
    if (categoryId) url += `&category_id=${categoryId}`;
    if (stockFilter) url += `&stock_filter=${stockFilter}`;

    showLoading();

    fetch(url)
        .then(response => response.json())
        .then(data => {
            displayProducts(data.products);
            updatePagination(data.current_page, data.pages, loadProducts);
            hideLoading();
        })
        .catch(error => {
            console.error('Error loading products:', error);
            showToast('Error loading products', 'error');
            hideLoading();
        });
}

function displayProducts(products) {
    const tbody = document.getElementById('products-tbody');
    tbody.innerHTML = '';

    if (!products || products.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="9" class="text-center text-muted">No products found</td>
            </tr>
        `;
        return;
    }

    products.forEach(product => {
        const row = document.createElement('tr');
        row.className = product.low_stock ? 'table-warning' : '';

        row.innerHTML = `
            <td>${product.sku}</td>
            <td>${product.name}</td>
            <td>${product.category}</td>
            <td>PKR ${product.cost_price.toFixed(2)}</td>
            <td>PKR ${product.selling_price.toFixed(2)}</td>
            <td class="${product.low_stock ? 'text-danger fw-bold' : ''}">
                ${product.stock_quantity} ${product.unit}
            </td>
            <td>${product.min_stock_level}</td>
            <td>
                <span class="badge bg-${product.low_stock ? 'danger' : 'success'}">
                    ${product.low_stock ? 'Low Stock' : 'In Stock'}
                </span>
            </td>
            <td>
                <div class="btn-group" role="group">
                    <button class="btn btn-sm btn-info me-1" onclick="viewBatches(${product.id})" title="View Stock Batches">
                        <i class="fas fa-layer-group"></i>
                    </button>
                    <button class="btn btn-sm btn-outline-primary" onclick="editProduct(${product.id})" title="Edit">
                        <i class="fas fa-edit"></i>
                    </button>
                    <button class="btn btn-sm btn-outline-warning" onclick="showStockAdjustment(${product.id}, '${product.name}', ${product.stock_quantity})" title="Adjust Stock">
                        <i class="fas fa-exchange-alt"></i>
                    </button>
                    <button class="btn btn-sm btn-outline-info" onclick="viewStockMovements(${product.id})" title="Stock History">
                        <i class="fas fa-history"></i>
                    </button>
                </div>
            </td>
        `;

        tbody.appendChild(row);
    });
}

// Product modal functions
function showProductModal(id = null) {
    currentProductId = id;
    const modalElement = document.getElementById('productModal');
    const modal = new bootstrap.Modal(modalElement);
    const title = document.getElementById('productModalTitle');

    // Load generics and categories before showing modal to ensure dropdowns and dynamic fields work
    Promise.all([
        loadGenerics(),
        loadCategories()
    ]).then(() => {
        // Success loading generics
    }).catch(err => {
        console.error("Generics failed to load", err);
    }).finally(() => {
        if (id) {
            title.textContent = 'Edit Product';
            loadProductData(id);
        } else {
            title.textContent = 'Add New Product';
            document.getElementById('product-form').reset();
            document.getElementById('product-id').value = '';
            generateSKU();
            document.getElementById('product-category').value = '';
            // Reset dynamic fields
            const dynamicFields = document.getElementById('dynamic-unit-fields');
            if (dynamicFields) dynamicFields.innerHTML = '';
            document.getElementById('dynamic-unit-config').style.display = 'none';
            document.getElementById('legacy-unit-config').style.display = 'block';
        }
        modal.show();
    });
}

function loadProductData(id) {
    showLoading();

    fetch(`/inventory/api/product/${id}`)
        .then(response => {
            if (!response.ok) throw new Error("Failed to fetch product");
            return response.json();
        })
        .then(product => {
            document.getElementById('product-id').value = product.id;
            document.getElementById('product-name').value = product.name;
            document.getElementById('product-sku').value = product.sku;
            document.getElementById('product-category').value = product.category_id || '';
            document.getElementById('product-unit').value = product.unit;
            document.getElementById('product-cost-price').value = product.cost_price;
            document.getElementById('product-selling-price').value = product.selling_price;
            document.getElementById('product-min-stock').value = product.min_stock_level;
            document.getElementById('product-description').value = product.description || '';

            // Pharmacy Fields
            document.getElementById('product-generic-name').value = product.generic_name || '';
            document.getElementById('product-manufacturer').value = product.manufacturer || '';
            document.getElementById('product-rack').value = product.rack_location || '';
            document.getElementById('product-packing-size').value = product.packing_size || 1;
            document.getElementById('product-allow-loose').checked = product.allow_loose !== false;

            // Trigger category change to set up fields
            handleCategoryChange();

            setTimeout(() => {
                if (product.unit_config) {
                    const fields = document.getElementById('dynamic-unit-fields').querySelectorAll('.dynamic-unit-input');
                    let subFactor = 1;
                    fields.forEach(f => {
                        const type = f.dataset.unitType;
                        const unitName = f.dataset.unitName;
                        if (type === 'sub' && unitName && product.unit_config[unitName]) {
                            subFactor = product.unit_config[unitName];
                            f.value = subFactor;
                        } else if (type === 'base' && unitName && product.unit_config[unitName]) {
                            const absoluteFactor = product.unit_config[unitName];
                            const relativeFactor = subFactor > 0 ? (absoluteFactor / subFactor) : 0;
                            f.value = relativeFactor;
                        }
                    });
                } else {
                    document.getElementById('product-packing-size').value = product.packing_size || 1;
                }
                document.getElementById('product-allow-loose').checked = product.allow_loose !== false;
            }, 200);

            hideLoading();
        })
        .catch(error => {
            console.error('Error loading product:', error);
            showToast('Error loading product data', 'error');
            hideLoading();
        });
}




// Construct unit_config from dynamic fields
let unitConfig = null;
function saveProduct() {
    // Construct unit_config from dynamic fields
    let unitConfig = null;
    const dynamicFields = document.getElementById('dynamic-unit-fields').querySelectorAll('.dynamic-unit-input');

    if (dynamicFields.length > 0) {
        unitConfig = {};
        let subFactor = 1;

        // 1. Find Sub Unit Factor (relative to Main)
        const subInput = Array.from(dynamicFields).find(f => f.dataset.unitType === 'sub');
        if (subInput) {
            subFactor = parseFloat(subInput.value) || 1;
            const unitName = subInput.dataset.unitName;
            if (unitName) unitConfig[unitName] = subFactor;
        }

        // 2. Find Base Unit Factor (relative to Sub, so relative to Main = sub * base)
        const baseInput = Array.from(dynamicFields).find(f => f.dataset.unitType === 'base');
        if (baseInput) {
            const relativeBaseFactor = parseFloat(baseInput.value) || 1;
            const absoluteBaseFactor = subFactor * relativeBaseFactor;
            const unitName = baseInput.dataset.unitName;
            if (unitName) unitConfig[unitName] = absoluteBaseFactor;
        }
    }

    const formData = {
        id: document.getElementById('product-id').value || null,
        name: document.getElementById('product-name').value,
        sku: document.getElementById('product-sku').value,
        category_id: document.getElementById('product-category').value || null,
        unit: document.getElementById('product-unit').value,
        cost_price: parseFloat(document.getElementById('product-cost-price').value),
        selling_price: parseFloat(document.getElementById('product-selling-price').value),
        min_stock_level: parseInt(document.getElementById('product-min-stock').value),
        description: document.getElementById('product-description').value,
        // Pharmacy Fields
        generic_name: document.getElementById('product-generic-name').value,
        manufacturer: document.getElementById('product-manufacturer').value,
        rack_location: document.getElementById('product-rack').value,
        packing_size: parseInt(document.getElementById('product-packing-size').value) || 1,
        allow_loose: document.getElementById('product-allow-loose').checked,
        unit_config: unitConfig
    };

    // Validation
    if (!formData.name || !formData.sku || !formData.cost_price || !formData.selling_price) {
        showToast('Please fill in all required fields', 'error');
        return;
    }

    if (formData.cost_price < 0 || formData.selling_price < 0) {
        showToast('Prices cannot be negative', 'error');
        return;
    }

    if (formData.selling_price < formData.cost_price) {
        if (!confirm('Selling price is less than cost price. Continue?')) {
            return;
        }
    }

    showLoading();

    fetch('/inventory/api/save-product', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(formData)
    })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                showToast(data.message, 'success');
                bootstrap.Modal.getInstance(document.getElementById('productModal')).hide();
                loadProducts();
            } else {
                showToast(data.error || 'Error saving product', 'error');
            }
            hideLoading();
        })
        .catch(error => {
            console.error('Error saving product:', error);
            showToast('Error saving product', 'error');
            hideLoading();
        });
}

function editProduct(id) {
    showProductModal(id);
}

function deleteProduct(id) {
    if (!confirm('Are you sure you want to delete this product? This action cannot be undone.')) {
        return;
    }

    showLoading();
    fetch(`/inventory/api/product/${id}`, { method: 'DELETE' })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                showToast(data.message, 'success');
                loadProducts();
            } else {
                showToast(data.error || 'Error deleting product', 'error');
            }
            hideLoading();
        })
        .catch(error => {
            console.error('Error deleting product:', error);
            showToast('Error deleting product', 'error');
            hideLoading();
        });
}

function generateSKU() {
    // Generate a simple SKU based on timestamp
    const timestamp = Date.now().toString().slice(-6);
    document.getElementById('product-sku').value = 'SKU' + timestamp;
}

// Stock adjustment functions
function showStockAdjustment(productId, productName, currentStock) {
    document.getElementById('adjustment-product-id').value = productId;
    document.getElementById('adjustment-product-name').value = productName;
    document.getElementById('adjustment-current-stock').value = currentStock;
    document.getElementById('adjustment-quantity').value = '';
    document.getElementById('adjustment-notes').value = '';

    const modal = new bootstrap.Modal(document.getElementById('stockAdjustmentModal'));
    modal.show();
}

function adjustStock() {
    const productId = document.getElementById('adjustment-product-id').value;
    const adjustmentQuantity = parseInt(document.getElementById('adjustment-quantity').value);
    const notes = document.getElementById('adjustment-notes').value;

    if (!adjustmentQuantity || adjustmentQuantity === 0) {
        showToast('Please enter a valid adjustment quantity', 'error');
        return;
    }

    const adjustmentData = {
        product_id: parseInt(productId),
        adjustment_quantity: adjustmentQuantity,
        notes: notes
    };

    showLoading();

    fetch('/inventory/api/adjust-stock', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(adjustmentData)
    })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                showToast(data.message, 'success');
                bootstrap.Modal.getInstance(document.getElementById('stockAdjustmentModal')).hide();
                loadProducts(); // Refresh the products list
            } else {
                showToast(data.error || 'Error adjusting stock', 'error');
            }
            hideLoading();
        })
        .catch(error => {
            console.error('Error adjusting stock:', error);
            showToast('Error adjusting stock', 'error');
            hideLoading();
        });
}

// Stock movements history
function viewStockMovements(productId) {
    fetch(`/inventory/api/stock-movements/${productId}`)
        .then(response => response.json())
        .then(movements => {
            displayStockMovements(movements);
        })
        .catch(error => {
            console.error('Error loading stock movements:', error);
            showToast('Error loading stock movements', 'error');
        });
}

function displayStockMovements(movements) {
    let modalHTML = `
        <div class="modal fade" id="stockMovementsModal" tabindex="-1">
            <div class="modal-dialog modal-lg">
                <div class="modal-content">
                    <div class="modal-header">
                        <h5 class="modal-title">Stock Movement History</h5>
                        <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                    </div>
                    <div class="modal-body">
                        <div class="table-responsive">
                            <table class="table table-sm">
                                <thead>
                                    <tr>
                                        <th>Date</th>
                                        <th>Type</th>
                                        <th>Quantity</th>
                                        <th>Reference</th>
                                        <th>User</th>
                                        <th>Notes</th>
                                    </tr>
                                </thead>
                                <tbody>
    `;

    if (movements.length === 0) {
        modalHTML += '<tr><td colspan="6" class="text-center text-muted">No movements found</td></tr>';
    } else {
        movements.forEach(movement => {
            const typeClass = movement.movement_type === 'in' ? 'text-success' :
                movement.movement_type === 'out' ? 'text-danger' : 'text-warning';

            modalHTML += `
                <tr>
                    <td>${formatDateTime(movement.created_at)}</td>
                    <td><span class="${typeClass}">${movement.movement_type.toUpperCase()}</span></td>
                    <td>${movement.quantity}</td>
                    <td>${movement.reference_type || '-'}</td>
                    <td>${movement.user}</td>
                    <td>${movement.notes || '-'}</td>
                </tr>
            `;
        });
    }

    modalHTML += `
                                </tbody>
                            </table>
                        </div>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Close</button>
                    </div>
                </div>
            </div>
        </div>
    `;

    // Remove existing modal if any
    const existingModal = document.getElementById('stockMovementsModal');
    if (existingModal) {
        existingModal.remove();
    }

    // Add new modal to body
    document.body.insertAdjacentHTML('beforeend', modalHTML);

    // Show modal
    const modal = new bootstrap.Modal(document.getElementById('stockMovementsModal'));
    modal.show();

    // Remove modal from DOM when hidden
    document.getElementById('stockMovementsModal').addEventListener('hidden.bs.modal', function () {
        this.remove();
    });
}

// Low stock alerts
function showLowStockAlert() {
    fetch('/inventory/api/low-stock-alerts')
        .then(response => response.json())
        .then(alerts => {
            displayLowStockAlerts(alerts);
        })
        .catch(error => {
            console.error('Error loading low stock alerts:', error);
            showToast('Error loading low stock alerts', 'error');
        });
}

function displayLowStockAlerts(alerts) {
    const tbody = document.getElementById('low-stock-tbody');
    tbody.innerHTML = '';

    if (alerts.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="5" class="text-center text-success">
                    <i class="fas fa-check-circle"></i> All products are well stocked!
                </td>
            </tr>
        `;
    } else {
        alerts.forEach(product => {
            const shortfall = product.min_stock_level - product.current_stock;
            const row = `
                <tr>
                    <td>${product.name}</td>
                    <td>${product.sku}</td>
                    <td class="text-danger fw-bold">${product.current_stock} ${product.unit}</td>
                    <td>${product.min_stock_level} ${product.unit}</td>
                    <td class="text-warning fw-bold">${shortfall} ${product.unit}</td>
                </tr>
            `;
            tbody.innerHTML += row;
        });
    }

    const modal = new bootstrap.Modal(document.getElementById('lowStockModal'));
    modal.show();
}

// Expiry Alerts
function showExpiryAlerts() {
    fetch('/inventory/api/expiry-alerts?days=30')
        .then(response => response.json())
        .then(alerts => {
            displayExpiryAlerts(alerts);
        })
        .catch(error => {
            console.error('Error loading expiry alerts:', error);
            showToast('Error loading expiry alerts', 'error');
        });
}

function displayExpiryAlerts(alerts) {
    const tbody = document.getElementById('expiry-alert-tbody');
    tbody.innerHTML = '';

    if (!Array.isArray(alerts)) {
        console.error("Expiry alerts response is not an array:", alerts);
        tbody.innerHTML = `<tr><td colspan="5" class="text-center text-danger">Error loading alerts: ${alerts.error || 'Unknown error'}</td></tr>`;
        const modal = new bootstrap.Modal(document.getElementById('expiryAlertModal'));
        modal.show();
        return;
    }

    if (alerts.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="5" class="text-center text-success">
                    <i class="fas fa-check-circle"></i> No items expiring soon!
                </td>
            </tr>
        `;
    } else {
        alerts.forEach(item => {
            const row = `
                <tr>
                    <td>${item.product_name}</td>
                    <td>${item.batch_number}</td>
                    <td>${item.expiry_date}</td>
                    <td class="fw-bold ${item.days_left < 10 ? 'text-danger' : 'text-warning'}">${item.days_left} days</td>
                    <td>${item.stock}</td>
                </tr>
            `;
            tbody.innerHTML += row;
        });
    }

    const modal = new bootstrap.Modal(document.getElementById('expiryAlertModal'));
    modal.show();
}

// Categories management
function loadCategories() {
    return fetch('/inventory/api/categories')
        .then(response => response.json())
        .then(categories => {
            categoriesCache = categories; // Update cache
            const categorySelect = document.getElementById('product-category');
            const categoryFilter = document.getElementById('category-filter');
            const categoryList = document.getElementById('category-list'); // For Manage Categories Modal

            // Clear existing options
            if (categorySelect) categorySelect.innerHTML = '<option value="">Select Category</option>';
            if (categoryFilter) categoryFilter.innerHTML = '<option value="">All Categories</option>';
            if (categoryList) categoryList.innerHTML = '';

            categories.forEach(category => {
                if (categorySelect) categorySelect.appendChild(new Option(category.name, category.id));
                if (categoryFilter) categoryFilter.appendChild(new Option(category.name, category.id));

                // Populate Manage Categories list
                if (categoryList) {
                    const li = document.createElement('li');
                    li.className = 'list-group-item d-flex justify-content-between align-items-center';
                    li.innerHTML = `
                        <span>${category.name}</span>
                        <button class="btn btn-sm btn-outline-primary" onclick='editCategory(${JSON.stringify(category)})'>
                            <i class="fas fa-edit"></i>
                        </button>
                    `;
                    categoryList.appendChild(li);
                }
            });
        })
        .catch(error => {
            console.error('Error loading categories:', error);
        });
}

function handleCategoryChange() {
    const categoryId = parseInt(document.getElementById('product-category').value);
    const category = categoriesCache.find(c => c.id === categoryId);

    const dynamicContainer = document.getElementById('dynamic-unit-config');
    const legacyContainer = document.getElementById('legacy-unit-config');
    const dynamicFields = document.getElementById('dynamic-unit-fields');

    // Clear previous fields
    dynamicFields.innerHTML = '';

    if (category && category.unit_config) {
        // Show dynamic config
        dynamicContainer.style.display = 'block';
        legacyContainer.style.display = 'none';

        const config = category.unit_config;

        // Example Config: { main: "Box", sub: "Strip", base: "Tablet" }
        // We need inputs for: Strips per Box, Tablets per Strip

        if (config.main && config.sub) {
            addField(config.main, config.sub, 'sub');
        }

        if (config.sub && config.base) {
            addField(config.sub, config.base, 'base');
        }

        // Helper to add input field
        function addField(parentUnit, childUnit, type) {
            const col = document.createElement('div');
            col.className = 'col-md-6 mb-2';
            col.innerHTML = `
                <label class="small text-muted">${childUnit}s per ${parentUnit}</label>
                <input type="number" class="form-control form-control-sm dynamic-unit-input" 
                       data-unit-type="${type}"
                       data-unit-name="${childUnit}"
                       data-parent-unit="${parentUnit}"
                       placeholder="Qty" value="1" min="1" required
                       onchange="calculateUnitPrices()">
            `;
            dynamicFields.appendChild(col);
        }

        // Update unit label
        document.getElementById('product-unit').value = config.main;

    } else {
        // Fallback to legacy
        dynamicContainer.style.display = 'none';
        legacyContainer.style.display = 'block';
        document.getElementById('product-unit').value = 'Pack';
    }

    calculateUnitPrices();
}

function editCategory(category) {
    document.getElementById('cat-id').value = category.id;
    document.getElementById('cat-name').value = category.name;
    document.getElementById('cat-mode-title').textContent = 'Edit Category';

    if (category.unit_config) {
        document.getElementById('cat-main-unit').value = category.unit_config.main || '';
        document.getElementById('cat-sub-unit').value = category.unit_config.sub || '';
        document.getElementById('cat-base-unit').value = category.unit_config.base || '';
    } else {
        document.getElementById('category-form').reset();
        document.getElementById('cat-name').value = category.name;
        document.getElementById('cat-id').value = category.id;
    }
}

// Add event listener for category form submission
document.getElementById('category-form')?.addEventListener('submit', function (e) {
    e.preventDefault();
    const id = document.getElementById('cat-id').value;
    const name = document.getElementById('cat-name').value;

    const mainUnit = document.getElementById('cat-main-unit').value;
    const subUnit = document.getElementById('cat-sub-unit').value;
    const baseUnit = document.getElementById('cat-base-unit').value;

    let unitConfig = null;
    if (mainUnit || subUnit || baseUnit) {
        unitConfig = {
            main: mainUnit,
            sub: subUnit,
            base: baseUnit
        };
    }

    fetch('/inventory/api/save-category', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, name, unit_config: unitConfig })
    })
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                showToast('Category saved', 'success');
                loadCategories();
                document.getElementById('category-form').reset();
                document.getElementById('cat-id').value = '';
                document.getElementById('cat-mode-title').textContent = 'New Category';
            } else {
                showToast(data.error, 'error');
            }
        });
});

// Search functionality
function setupInventorySearch() {
    const searchInput = document.getElementById('search-products');
    if (searchInput) {
        let searchTimeout;

        searchInput.addEventListener('input', function () {
            clearTimeout(searchTimeout);
            searchTimeout = setTimeout(() => {
                loadProducts(1);
            }, 500);
        });

        searchInput.addEventListener('keypress', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                loadProducts(1);
            }
        });
    }

    // Category filter
    const categoryFilter = document.getElementById('category-filter');
    if (categoryFilter) {
        categoryFilter.addEventListener('change', function () {
            loadProducts(1);
        });
    }

    // Stock filter
    const stockFilter = document.getElementById('stock-filter');
    if (stockFilter) {
        stockFilter.addEventListener('change', function () {
            loadProducts(1);
        });
    }
}

function printInventory() {
    const search = document.getElementById('search-products').value;
    const categoryId = document.getElementById('category-filter').value;
    const stockFilter = document.getElementById('stock-filter').value;

    let url = `/inventory/print?t=${Date.now()}`;
    if (search) url += `&search=${encodeURIComponent(search)}`;
    if (categoryId) url += `&category_id=${categoryId}`;
    if (stockFilter) url += `&stock_filter=${stockFilter}`;

    window.open(url, '_blank');
}

// Auto-calculate profit margin
document.addEventListener('DOMContentLoaded', function () {
    const packingSizeInput = document.getElementById('product-packing-size');
    const costPriceInput = document.getElementById('product-cost-price');
    const sellingPriceInput = document.getElementById('product-selling-price');

    function calculateProfitMargin() {
        const costPrice = parseFloat(costPriceInput?.value || 0);
        const sellingPrice = parseFloat(sellingPriceInput?.value || 0);

        if (costPrice > 0 && sellingPrice > 0) {
            const profit = sellingPrice - costPrice;
            const margin = (profit / sellingPrice) * 100;
            console.log(`Profit: PKR ${profit.toFixed(2)}, Margin: ${margin.toFixed(2)}%`);
        }
        calculateUnitPrices();
    }

    if (costPriceInput) costPriceInput.addEventListener('input', calculateProfitMargin);
    if (sellingPriceInput) sellingPriceInput.addEventListener('input', calculateProfitMargin);
    if (packingSizeInput) packingSizeInput.addEventListener('input', calculateUnitPrices);
});

function calculateUnitPrices() {
    const costPrice = parseFloat(document.getElementById('product-cost-price')?.value || 0);
    const sellingPrice = parseFloat(document.getElementById('product-selling-price')?.value || 0);
    const packingSize = parseInt(document.getElementById('product-packing-size')?.value || 1);

    const unitCostDisplay = document.getElementById('unit-cost-display');
    const unitPriceDisplay = document.getElementById('unit-price-display');

    if (packingSize > 1) {
        if (costPrice > 0) {
            const unitCost = costPrice / packingSize;
            if (unitCostDisplay) unitCostDisplay.textContent = `(Per Unit: PKR ${unitCost.toFixed(2)})`;
        } else {
            if (unitCostDisplay) unitCostDisplay.textContent = '';
        }

        if (sellingPrice > 0) {
            const unitPrice = sellingPrice / packingSize;
            if (unitPriceDisplay) unitPriceDisplay.textContent = `(Per Unit: PKR ${unitPrice.toFixed(2)})`;
        } else {
            if (unitPriceDisplay) unitPriceDisplay.textContent = '';
        }
    } else {
        if (unitCostDisplay) unitCostDisplay.textContent = '';
        if (unitPriceDisplay) unitPriceDisplay.textContent = '';
    }
}

// Keyboard shortcuts for inventory
function setupInventoryKeyboardShortcuts() {
    document.addEventListener('keydown', function (e) {
        if (e.ctrlKey) {
            switch (e.key) {
                case 'n':
                    e.preventDefault();
                    if (window.location.pathname.includes('/inventory')) {
                        showProductModal();
                    }
                    break;

                case 'f':
                    e.preventDefault();
                    const searchInput = document.getElementById('search-products');
                    if (searchInput) {
                        searchInput.focus();
                        searchInput.select();
                    }
                    break;
            }
        }

        // F-key shortcuts
        switch (e.key) {
            case 'F5':
                e.preventDefault();
                loadProducts();
                break;

            case 'F11':
                e.preventDefault();
                showLowStockAlert();
                break;
        }
    });
}

// Cost price suggestion based on selling price and desired margin
function suggestCostPrice() {
    const sellingPrice = parseFloat(document.getElementById('product-selling-price').value);
    const desiredMargin = 30; // 30% default margin

    if (sellingPrice > 0) {
        const suggestedCostPrice = sellingPrice * (1 - desiredMargin / 100);
        document.getElementById('product-cost-price').value = suggestedCostPrice.toFixed(2);

        showToast(`Suggested cost price for ${desiredMargin}% margin: PKR ${suggestedCostPrice.toFixed(2)}`, 'info');
    }
}

// Export inventory data
function exportInventory() {
    fetch('/inventory/api/products?all=true')
        .then(response => response.json())
        .then(data => {
            const exportData = data.products.map(product => ({
                SKU: product.sku,
                Name: product.name,
                Category: product.category,
                'Cost Price': product.cost_price,
                'Selling Price': product.selling_price,
                'Stock Quantity': product.stock_quantity,
                'Min Stock Level': product.min_stock_level,
                Unit: product.unit,
                Status: product.low_stock ? 'Low Stock' : 'In Stock'
            }));

            exportToCSV(exportData, 'inventory_' + new Date().toISOString().split('T')[0]);
        })
        .catch(error => {
            console.error('Error exporting inventory:', error);
            showToast('Error exporting inventory', 'error');
        });
}

// FIFO batch viewing function
function viewBatches(productId) {
    fetch(`/inventory/api/product/${productId}/batches`)
        .then(response => response.json())
        .then(data => {
            document.getElementById('batchProductName').textContent = data.product.name;
            document.getElementById('batchProductSku').textContent = data.product.sku;
            document.getElementById('batchSellingPrice').textContent = data.product.selling_price.toFixed(2);

            const tbody = document.getElementById('batchesTableBody');
            tbody.innerHTML = '';

            data.batches.forEach(batch => {
                const row = tbody.insertRow();
                const ageClass = batch.days_old > 180 ? 'text-warning' : batch.days_old > 365 ? 'text-danger' : '';
                const profitClass = batch.profit_per_unit > 0 ? 'text-success' : 'text-danger';

                row.innerHTML = `
                    <td class="${ageClass}">${batch.purchase_date}</td>
                    <td class="${ageClass}">${batch.days_old} days</td>
                    <td>PKR ${batch.cost_price.toFixed(2)}</td>
                    <td>${batch.quantity_purchased}</td>
                    <td><strong>${batch.quantity_remaining}</strong></td>
                    <td>PKR ${batch.total_value.toFixed(2)}</td>
                    <td class="${profitClass}">PKR ${batch.profit_per_unit.toFixed(2)}</td>
                    <td>
                        <button class="btn btn-sm btn-outline-danger" onclick="deleteBatch(${batch.id}, ${productId})" title="Delete Batch">
                            <i class="fas fa-trash"></i>
                        </button>
                    </td>
                `;
            });

            new bootstrap.Modal(document.getElementById('batchesModal')).show();
        })
        .catch(error => {
            console.error('Error loading batches:', error);
            showToast('Error loading batches', 'error');
        });
}

function deleteBatch(batchId, productId) {
    if (!confirm('Are you sure you want to delete this stock batch? This will adjust the product stock quantity and cannot be undone.')) {
        return;
    }

    showLoading();
    fetch(`/inventory/api/batch/${batchId}`, { method: 'DELETE' })
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                showToast(data.message, 'success');
                // Refresh batches view and product list
                viewBatches(productId);
                loadProducts(); // To update stock quantity on the main page
            } else {
                showToast(data.error || 'Error deleting batch', 'error');
            }
            hideLoading();
        })
        .catch(error => {
            console.error('Error deleting batch:', error);
            showToast('Error deleting batch', 'error');
            hideLoading();
        });
}

// Inventory Summary View
function showInventorySummary() {
    fetch('/inventory/api/inventory-summary')
        .then(response => response.json())
        .then(data => {
            // Update summary cards
            document.getElementById('totalInvestment').textContent = `PKR ${data.summary.total_investment.toLocaleString()}`;
            document.getElementById('potentialRevenue').textContent = `PKR ${data.summary.potential_revenue.toLocaleString()}`;
            document.getElementById('potentialProfit').textContent = `PKR ${data.summary.potential_profit.toLocaleString()}`;
            document.getElementById('profitMargin').textContent = `${data.summary.profit_margin.toFixed(1)}%`;

            // Update inventory table
            const tbody = document.getElementById('inventorySummaryBody');
            tbody.innerHTML = '';

            data.inventory.forEach(item => {
                const row = tbody.insertRow();
                const marginClass = item.profit_margin > 20 ? 'text-success' : item.profit_margin > 10 ? 'text-warning' : 'text-danger';
                const stockClass = item.low_stock ? 'text-danger fw-bold' : '';

                row.innerHTML = `
                    <td>
                        <strong>${item.name}</strong><br>
                        <small class="text-muted">${item.sku}</small>
                    </td>
                    <td class="${stockClass}">${item.stock_quantity}</td>
                    <td>PKR ${item.avg_cost_price.toFixed(2)}</td>
                    <td>PKR ${item.selling_price.toFixed(2)}</td>
                    <td>PKR ${item.total_cost_value.toLocaleString()}</td>
                    <td>PKR ${item.potential_revenue.toLocaleString()}</td>
                    <td class="${item.potential_profit > 0 ? 'text-success' : 'text-danger'}">PKR ${item.potential_profit.toLocaleString()}</td>
                    <td class="${marginClass}"><strong>${item.profit_margin.toFixed(1)}%</strong></td>
                    <td>
                        <span class="badge bg-info">${item.batch_count} batches</span>
                    </td>
                `;
            });

            new bootstrap.Modal(document.getElementById('inventorySummaryModal')).show();
        })
        .catch(error => {
            console.error('Error loading inventory summary:', error);
        });
}

// Category Management Functions
window.showCategoryModal = function () {
    document.getElementById('category-form').reset();
    document.getElementById('cat-id').value = '';
    document.getElementById('cat-mode-title').textContent = 'New Category';
    loadCategories();
    new bootstrap.Modal(document.getElementById('categoryModal')).show();
};

window.resetCategoryForm = function () {
    document.getElementById('category-form').reset();
    document.getElementById('cat-id').value = '';
    document.getElementById('cat-mode-title').textContent = 'New Category';
};

// Generic Name Management Functions
window.showGenericModal = function () {
    document.getElementById('generic-form').reset();
    document.getElementById('gen-id').value = '';
    loadGenerics();
    new bootstrap.Modal(document.getElementById('genericModal')).show();
};

// Add this helper function if it doesn't exist, as it's needed for the generic modal
function loadGenerics() {
    const genericList = document.getElementById('generic-list');
    if (!genericList) return;

    genericList.innerHTML = '<li class="list-group-item text-center"><i class="fas fa-spinner fa-spin"></i> Loading...</li>';

    return fetch('/inventory/api/generics')
        .then(response => response.json())
        .then(generics => {
            genericList.innerHTML = '';
            if (generics.length === 0) {
                if (genericList) genericList.innerHTML = '<li class="list-group-item text-center text-muted">No generic names found</li>';
                return;
            }

            // Populate Select for Product Form
            const select = document.getElementById('product-generic-name');
            if (select) {
                // Keep the first "Select..." option or specific value if selected
                const currentValue = select.value;
                select.innerHTML = '<option value="">Select Generic Name...</option>';

                generics.forEach(g => {
                    const option = document.createElement('option');
                    option.value = g.name;
                    option.textContent = g.name;
                    select.appendChild(option);
                });

                if (currentValue) select.value = currentValue;
            }

            // Populate List for Manage Generics Modal
            if (genericList) {
                generics.forEach(generic => {
                    const li = document.createElement('li');
                    li.className = 'list-group-item d-flex justify-content-between align-items-center';
                    li.innerHTML = `
                        <span>${generic.name}</span>
                        <button class="btn btn-sm btn-outline-primary" onclick="selectGeneric('${generic.name}')">
                            <i class="fas fa-check"></i>
                        </button>
                    `;
                    genericList.appendChild(li);
                });
            }
        })
        .catch(error => {
            console.error('Error loading generics:', error);
            genericList.innerHTML = '<li class="list-group-item text-danger">Error loading generics</li>';
        });
}

// Function to select generic from manager to product form (if open)
window.selectGeneric = function (name) {
    const productGenericInput = document.getElementById('product-generic-name');
    if (productGenericInput) {
        productGenericInput.value = name;
    }
    // Close generic modal if open
    const modalEl = document.getElementById('genericModal');
    const modal = bootstrap.Modal.getInstance(modalEl);
    if (modal) {
        modal.hide();
    }
};

// Add event listener for generic form submission
document.getElementById('generic-form')?.addEventListener('submit', function (e) {
    e.preventDefault();
    const name = document.getElementById('gen-name').value;

    if (!name) return;

    fetch('/inventory/api/save-generic', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name })
    })
        .then(res => res.json())
        .then(data => {
            if (data.success) {
                showToast('Generic name saved', 'success');
                loadGenerics();
                document.getElementById('generic-form').reset();
            } else {
                showToast(data.error || 'Error saving generic', 'error');
            }
        })
        .catch(error => {
            console.error('Error saving generic:', error);
            showToast('Error saving generic', 'error');
        });
});