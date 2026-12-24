import axios from 'axios';
import api from './api';
import { isPreview } from '../utils/previewMode';

function catalogGet(path, params = {}, { signal } = {}) {
  if (isPreview && !params.includeInactive) {
    return axios.get('/api/preview-catalog', { params: { ...params, path }, timeout: 12000, signal });
  }
  return api.get(path, { params, signal });
}

export const productService = {
  /**
   * Fetch paginated and filtered products
   * @param {Object} params - Query parameters { search, category, sort, inStockOnly, page, limit }
   */
  async getProducts(params = {}, options = {}) {
    const response = await catalogGet('/products', params, options);
    return response.data;
  },

  // Kit recommendations require all pages, including categories with no stock.
  async getKitCatalog() {
    const products = new Map();
    let totalPages = 1;
    for (let page = 1; page <= totalPages; page++) {
      const data = await productService.getProducts({ page, limit: 50, sort: 'name-asc' });
      if (!Array.isArray(data.products) || !Number.isInteger(data.totalPages) ||
          (page > 1 && data.totalPages !== totalPages)) {
        throw new Error('The catalog changed while loading.');
      }
      totalPages = data.totalPages;
      for (const p of data.products) products.set(p._id, p);
      if (page >= totalPages && products.size !== data.totalProducts) {
        throw new Error('The catalog changed while loading.');
      }
    }
    return Array.from(products.values());
  },

  /**
   * Fetch single product by ID or slug
   * @param {string} idOrSlug - MongoDB ObjectId or product slug
   */
  async getProductById(idOrSlug, options = {}) {
    const response = await catalogGet(`/products/${encodeURIComponent(idOrSlug)}`, {}, options);
    return response.data;
  },

  /**
   * Fetch distinct product categories
   */
  async getCategories() {
    const response = await catalogGet('/products/categories');
    return response.data;
  },
};

export default productService;
