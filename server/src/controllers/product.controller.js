import mongoose from 'mongoose';
import { quoteProduct, noRunningSale } from '../services/flashSale.service.js';
import { releaseExpired } from '../services/orderLifecycle.service.js';
import Order from '../models/Order.js';
import Product from '../models/Product.js';
import { catalogueCache, searchMetadata } from '../services/catalogueCache.service.js';
import { SEARCH_CORPUS_LIMIT, rankProducts, escapeRegex, legacyLiteral } from '../services/intelligentSearch.service.js';


const loadSearchRows = query => Product.find(query).select('_id name brand category tags description')
  .limit(SEARCH_CORPUS_LIMIT + 1).lean();

async function searchCandidates(query) {
  // Flash campaigns are dynamic; their exact predicate is never cached.
  if (query['flashSale.endsAt']) return { value: await loadSearchRows(query), status: 'bypass' };

  const filtered = Boolean(query.category || query.stock);
  const snapshot = await catalogueCache.read('search',
    async () => searchMetadata(await loadSearchRows({ isActive: true })),
    async () => null);
  if (!snapshot.value || (filtered && snapshot.value.length > SEARCH_CORPUS_LIMIT)) {
    return { value: await loadSearchRows(query), status: 'bypass' };
  }
  if (!filtered) return snapshot;

  // Even autocomplete must rank only currently eligible products. Read IDs
  // live, then join with cached public metadata, falling back for new IDs.
  const ids = await Product.find(query).select('_id').limit(SEARCH_CORPUS_LIMIT + 1).lean();
  const metadata = new Map(snapshot.value.map(row => [row._id, row]));
  if (ids.length > SEARCH_CORPUS_LIMIT || ids.some(row => !metadata.has(String(row._id)))) {
    return { value: await loadSearchRows(query), status: 'bypass' };
  }
  return { value: ids.map(row => metadata.get(String(row._id))), status: snapshot.status };
}

/**
 * @route   GET /api/v1/products
 * @desc    Get paginated, filtered, and sorted products
 * @access  Public
 */
export const getProducts = async (req, res, next) => {
  try {
    const {
      search,
      category,
      sort,
      inStockOnly,
      page = 1,
      limit = 12,
      includeInactive,
    } = req.query;

    if ((search !== undefined && (typeof search !== 'string' || search.length > 240)) ||
        (category !== undefined && (typeof category !== 'string' || category.length > 400))) {
      return res.status(400).json({ success:false, message:'Invalid search or category.' });
    }
    await releaseExpired();
    const now = new Date();
    const query = {};
    if (req.query.flashOnly === 'true') {
      query['flashSale.endsAt'] = { $gt: now };
      query['flashSale.remaining'] = { $gt: 0 };
      query.stock = { $gt: 0 };
    }

    // Only active products by default unless explicitly permitted
    if (!includeInactive) {
      query.isActive = true;
    }

    const smart = req.query.searchMode === 'smart' && !includeInactive && Boolean(search?.trim());
    let rankedIds = null;
    let cacheStatus = 'bypass';
    // Legacy clients retain literal substring search.
    if (!smart && search && search.trim() !== '') {
      const sanitizedSearch = escapeRegex(legacyLiteral(search.trim()));
      query.$or = [
        { name: { $regex: sanitizedSearch, $options: 'i' } },
        { description: { $regex: sanitizedSearch, $options: 'i' } },
        { category: { $regex: sanitizedSearch, $options: 'i' } },
      ];
    }

    // Category filter
    if (category && category.toLowerCase() !== 'all') {
      query.category = { $regex: new RegExp(`^${escapeRegex(legacyLiteral(category.trim()))}$`, 'i') };
    }

    // Stock availability filter
    if (inStockOnly === 'true' || inStockOnly === true) {
      query.stock = { $gt: 0 };
    }

    if (smart) {
      const { value: candidates, status } = await searchCandidates(query);
      cacheStatus = status;
      if (candidates.length > SEARCH_CORPUS_LIMIT) {
        return res.status(422).json({ success:false, message:'Choose a category to narrow your search.' });
      }
      rankedIds = rankProducts(candidates, legacyLiteral(search.trim())).map(id => new mongoose.Types.ObjectId(id));
      query._id = { $in: rankedIds };
    }

    // Sorting
    let sortOptions = { createdAt: -1 }; // Default: Newest first
    if (sort === 'price-asc') {
      sortOptions = { pricePaise: 1 };
    } else if (sort === 'price-desc') {
      sortOptions = { pricePaise: -1 };
    } else if (sort === 'name-asc') {
      sortOptions = { name: 1 };
    } else if (sort === 'rating') {
      sortOptions = { rating: -1 };
    }

    // Pagination
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(50, Math.max(1, parseInt(limit, 10) || 12));
    const skip = (pageNum - 1) * limitNum;

    // Price sorting must use the discount before pagination. Keep the indexed
    // find path for all other sorts and for the admin inventory editor.
    const pageQuery = smart && (!sort || sort === 'relevance')
      ? Product.aggregate([
        { $match: query },
        { $set: { searchRank: { $indexOfArray: [rankedIds, '$_id'] } } },
        { $sort: { searchRank: 1, _id: 1 } }, { $skip: skip }, { $limit: limitNum },
        { $unset: 'searchRank' },
      ])
      : sortOptions.pricePaise && !includeInactive
      ? Product.aggregate([
        { $match: query },
        { $set: { saleSort: { $cond: [
          { $and: [
            { $gt: ['$flashSale.endsAt', now] }, { $gt: ['$flashSale.remaining', 0] },
            { $gt: ['$stock', 0] },
          ] }, '$flashSale.pricePaise', '$pricePaise',
        ] } } },
        { $sort: { saleSort: sortOptions.pricePaise, _id: 1 } },
        { $skip: skip }, { $limit: limitNum }, { $unset: 'saleSort' },
      ])
      : Product.find(query).sort({ ...sortOptions, _id: 1 }).skip(skip).limit(limitNum).lean();

    const [totalProducts, products] = await Promise.all([Product.countDocuments(query), pageQuery]);

    const totalPages = Math.ceil(totalProducts / limitNum) || 1;

    res.status(200).json({
      success: true,
      count: products.length,
      totalProducts,
      totalPages,
      currentPage: pageNum,
      limit: limitNum,
      serverTime: now,
      ...(smart ? { searchEngine: 'smart-v1', cacheStatus } : {}),
      products: includeInactive ? products : products.map(p => quoteProduct(p, now)),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   GET /api/v1/products/categories
 * @desc    Get list of unique product categories
 * @access  Public
 */
export const getCategories = async (req, res, next) => {
  try {
    const { value: categories, status: cacheStatus } = await catalogueCache.read('categories',
      () => Product.distinct('category', { isActive: true }));
    res.status(200).json({
      success: true,
      count: categories.length,
      categories: [...categories].sort(),
      cacheStatus,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   GET /api/v1/products/:id
 * @desc    Get single product by MongoDB ID or slug
 * @access  Public
 */
export const getProductById = async (req, res, next) => {
  try {
    const { id } = req.params;
    await releaseExpired();
    let product;

    if (mongoose.Types.ObjectId.isValid(id)) {
      product = await Product.findById(id).lean();
    } else {
      // If not a valid ObjectId, search by slug
      product = await Product.findOne({ slug: id }).lean();
    }

    if (!product || (!product.isActive && req.query.includeInactive !== 'true')) {
      return res.status(404).json({
        success: false,
        message: 'Product not found',
      });
    }

    const now = new Date();
    res.status(200).json({
      success: true, serverTime: now,
      product: quoteProduct(product, now),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   POST /api/v1/products
 * @desc    Create a new product (Admin)
 * @access  Private/Admin
 */
export const createProduct = async (req, res, next) => {
  try {
    const { name, description, category, pricePaise, imageUrl, stock, rating } = req.body;

    if (!name || !description || !category || pricePaise === undefined || !imageUrl || stock === undefined) {
      return res.status(400).json({
        success: false,
        message: 'Please provide all required fields: name, description, category, pricePaise, imageUrl, stock.',
      });
    }

    const product = await Product.create({
      name,
      description,
      category,
      pricePaise: Math.round(Number(pricePaise)),
      imageUrl,
      stock: Math.round(Number(stock)),
      rating: rating ? Number(rating) : 4.5,
    });

    await catalogueCache.invalidate();
    res.status(201).json({
      success: true,
      message: 'Product created successfully',
      product,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   PATCH /api/v1/products/:id
 * @desc    Update a product (Admin)
 * @access  Private/Admin
 */
export const updateProduct = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid product ID format' });
    }

    const allowedFields = [
      'name',
      'description',
      'category',
      'pricePaise',
      'imageUrl',
      'stock',
      'rating',
      'isActive',
    ];

    const submittedFields = Object.keys(req.body || {});
    const unsupportedFields = submittedFields.filter(
      (field) => !allowedFields.includes(field)
    );

    if (unsupportedFields.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Unsupported product fields.',
        fields: unsupportedFields,
      });
    }

    const updateData = {};

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updateData[field] = req.body[field];
      }
    }

    if (updateData.pricePaise !== undefined) {
      updateData.pricePaise = Number(updateData.pricePaise);

      if (
        !Number.isSafeInteger(updateData.pricePaise) ||
        updateData.pricePaise < 100
      ) {
        return res.status(400).json({
          success: false,
          message: 'Price must be a whole number of paise and at least 100.',
        });
      }
    }

    if (updateData.stock !== undefined) {
      updateData.stock = Number(updateData.stock);

      if (!Number.isSafeInteger(updateData.stock) || updateData.stock < 0) {
        return res.status(400).json({
          success: false,
          message: 'Stock must be a non-negative whole number.',
        });
      }
    }

    if (updateData.rating !== undefined) {
      updateData.rating = Number(updateData.rating);

      if (
        !Number.isFinite(updateData.rating) ||
        updateData.rating < 0 ||
        updateData.rating > 5
      ) {
        return res.status(400).json({
          success: false,
          message: 'Rating must be between 0 and 5.',
        });
      }
    }

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No supported product fields provided.',
      });
    }

    const product = await Product.findOneAndUpdate({ _id: id, ...noRunningSale(new Date()) }, updateData, {
      new: true,
      runValidators: true,
    });

    if (!product) {
      if (await Product.exists({ _id: id })) {
        return res.status(409).json({ success: false, message: 'End the flash sale before changing this product.' });
      }
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    if (['name', 'description', 'category', 'isActive'].some(key => key in updateData)) {
      await catalogueCache.invalidate();
    }
    res.status(200).json({
      success: true,
      message: 'Product updated successfully',
      product,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @route   DELETE /api/v1/products/:id
 * @desc    Delete a product (Admin)
 * @access  Private/Admin
 */
export const deleteProduct = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid product ID format' });
    }

    // Compete with checkout on the product write. If a checkout wins, the
    // transaction retries and sees the new order before deleting its stock.
    const product = await mongoose.connection.transaction(async session => {
      const open = await Order.exists({
        'orderItems.product': id, orderStatus: { $in: ['placed', 'processing'] },
      }).session(session);
      if (open) {
        throw Object.assign(new Error('Open orders still need this product. Mark it inactive instead.'), { statusCode: 409 });
      }
      return Product.findOneAndDelete({ _id: id, ...noRunningSale(new Date()) }).session(session);
    });

    if (!product) {
      if (await Product.exists({ _id: id })) {
        return res.status(409).json({ success: false, message: 'End the flash sale before changing this product.' });
      }
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    await catalogueCache.invalidate();
    res.status(200).json({
      success: true,
      message: 'Product deleted successfully',
      productId: id,
    });
  } catch (error) {
    next(error);
  }
};
