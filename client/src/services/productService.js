import { saleTimes } from '../utils/flashSale';
import axios from 'axios';
import api from './api';
import { isPreview } from '../utils/previewMode';
import { singleFlight } from '../utils/singleFlight';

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
    return saleTimes(response.data);
  },

  // Kit recommendations require all pages, including categories with no stock.
  async getKitCatalog({ signal } = {}) {
    const products = new Map();
    let totalPages = 1;
    let expectedTotal;
    for (let page = 1; page <= totalPages; page++) {
      const data = await productService.getProducts({ page, limit: 50, sort: 'name-asc' }, { signal });
      if (!Array.isArray(data.products) || !Number.isInteger(data.totalPages) ||
          data.totalPages < 0 || !Number.isSafeInteger(data.totalProducts) || data.totalProducts < 0 ||
          (page > 1 && (data.totalPages !== totalPages || data.totalProducts !== expectedTotal))) {
        throw new Error('The catalog changed while loading.');
      }
      totalPages = data.totalPages;
      expectedTotal = data.totalProducts;
      for (const p of data.products) {
        if (!p?._id || products.has(p._id)) throw new Error('The catalog changed while loading.');
        products.set(p._id, p);
      }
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
    return saleTimes(response.data);
  },

  /**
   * Fetch distinct product categories
   */
  getCategories: singleFlight(async () => {
    const response = await catalogGet('/products/categories');
    return saleTimes(response.data);
  }),
};

export default productService;
