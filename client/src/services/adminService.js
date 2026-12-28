import api from './api';

export const adminService = {
  async launchSale(id, settings) {
    const response = await api.post('/admin/flash-sales/' + id, settings);
    return response.data;
  },

  async endSale(id, saleId) {
    const response = await api.delete('/admin/flash-sales/' + id + '/' + saleId);
    return response.data;
  },

  async getMonitoring({ signal } = {}) {
    return (await api.get('/admin/monitoring', { signal })).data;
  },

  async getBackgroundJobs({ signal } = {}) {
    return (await api.get('/admin/background-jobs', { signal })).data;
  },
  async enableJobRecovery() {
    return (await api.post('/admin/background-jobs/recovery', {})).data;
  },

  /**
   * Fetch admin summary dashboard statistics
   */
  async getStats({ signal } = {}) {
    const response = await api.get('/admin/stats', { signal });
    return response.data;
  },

  /**
   * Fetch all orders with customer details
   * @param {Object} params - { orderStatus, paymentStatus, page, limit }
   */
  async getAllOrders(params = {}, { signal } = {}) {
    const response = await api.get('/admin/orders', { params, signal });
    return response.data;
  },

  // Use the existing authenticated preview storefront catalogue route for
  // archived as well as active products. No public catalogue query fallback.
  async getInventory(params = {}, { signal } = {}) {
    const response = await api.get('/products', { params: { ...params, includeInactive: true }, signal });
    return response.data;
  },

  /**
   * Update order fulfillment status with state machine validation
   * @param {string} orderId
   * @param {string} status - 'placed' | 'processing' | 'shipped' | 'delivered' | 'cancelled'
   */
  async updateOrderStatus(orderId, status) {
    const response = await api.patch(`/admin/orders/${orderId}/status`, { status });
    return response.data;
  },

  /**
   * Create a new product (Admin)
   * @param {Object} productData
   */
  async createProduct(productData) {
    const response = await api.post('/products', productData);
    return response.data;
  },

  /**
   * Update an existing product (Admin)
   * @param {string} productId
   * @param {Object} updateData
   */
  async updateProduct(productId, updateData) {
    const response = await api.patch(`/products/${productId}`, updateData);
    return response.data;
  },

  /**
   * Delete a product (Admin)
   * @param {string} productId
   */
  async deleteProduct(productId) {
    const response = await api.delete(`/products/${productId}`);
    return response.data;
  },
};

export default adminService;
