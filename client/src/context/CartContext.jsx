import { mergeKit } from '../utils/kit';
import { applyCartQuantity } from '../utils/cartCheckout';
import { useOptionalRecommendations } from './RecommendationContext';
import React, { createContext, useContext, useState, useEffect } from 'react';

const CartContext = createContext(null);

export const CartProvider = ({ children }) => {
  const recommendations = useOptionalRecommendations();
  // A checkout attempt belongs to the cart, not to a single button click.
  // Persist both together so reloads and a lost HTTP response reuse the key.
  const [cart, setCart] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('shopsphere_cart') || '[]');
      if (Array.isArray(saved)) {
        return { items: saved, checkoutKey: saved.length ? crypto.randomUUID() : null };
      }
      if (Array.isArray(saved?.items) && (!saved.items.length || saved.checkoutKey)) return saved;
    } catch (e) {
      console.warn('Failed to read saved cart:', e);
    }
    return { items: [], checkoutKey: null };
  });
  const { items: cartItems, checkoutKey } = cart;

  const setCartItems = (update) => {
    const nextKey = crypto.randomUUID();
    setCart(previous => {
      const items = typeof update === 'function' ? update(previous.items) : update;
      return { items, checkoutKey: items.length ? previous.checkoutKey || nextKey : null };
    });
  };


  const addKit = (picks, catalog) => {
    const updated = mergeKit(cartItems, picks, catalog);
    if (!updated) return false;
    setCartItems(updated);
    return true;
  };

  // Sync cart to localStorage whenever it changes
  useEffect(() => {
    try {
      localStorage.setItem('shopsphere_cart', JSON.stringify(cart));
    } catch (e) {
      console.error('Failed to save cart to localStorage:', e);
    }
  }, [cart]);

  /**
   * Add a product to the cart
   * @param {Object} product - Product object
   * @param {number} quantity - Quantity to add
   */
  const addToCart = (product, quantity = 1) => {
    if (!product || product.stock <= 0) {
      return { success: false, message: 'Product is out of stock.' };
    }

    let message = 'Added to cart';
    let success = true;

    setCartItems((prevItems) => {
      const existingIndex = prevItems.findIndex(
        (item) => item.product._id === product._id
      );

      if (existingIndex > -1) {
        const currentQty = prevItems[existingIndex].quantity;
        const targetQty = currentQty + quantity;

        if (targetQty > product.stock) {
          message = `Cannot add more. Maximum available stock is ${product.stock}.`;
          success = false;
          return prevItems;
        }

        const updated = [...prevItems];
        updated[existingIndex] = {
          ...updated[existingIndex],
          product: { ...updated[existingIndex].product, stock: product.stock,
            pricePaise: product.pricePaise, flashSale: product.flashSale },
          quantity: targetQty,
        };
        return updated;
      } else {
        const safeQty = Math.min(quantity, product.stock);
        return [
          ...prevItems,
          {
            product: {
              _id: product._id,
              name: product.name,
              imageUrl: product.imageUrl,
              pricePaise: product.pricePaise,
              stock: product.stock,
              slug: product.slug,
              flashSale: product.flashSale,
              category: product.category,
            },
            quantity: safeQty,
          },
        ];
      }
    });

    if (recommendations?.trackEvent && product._id) {
      recommendations.trackEvent({ eventType: 'add_to_cart', productId: product._id });
    }

    return { success, message };
  };

  /**
   * Update quantity of an item in the cart
   */
  const updateQuantity = (productId, newQuantity, liveProduct) => {
    if (newQuantity <= 0) {
      removeFromCart(productId);
      return;
    }
    setCartItems((prevItems) => applyCartQuantity(prevItems, productId, newQuantity, liveProduct));
  };

  /**
   * Remove an item from the cart
   */
  const removeFromCart = (productId, { track = true } = {}) => {
    setCartItems((prevItems) =>
      prevItems.filter((item) => item.product._id !== productId)
    );
    if (track && recommendations?.trackEvent && productId) {
      recommendations.trackEvent({ eventType: 'remove_from_cart', productId });
    }
  };

  /**
   * Clear all items in the cart
   */
  const clearCart = () => {
    setCartItems([]);
  };

  // Calculations in integer paise
  const totalItemsCount = cartItems.reduce((acc, item) => acc + item.quantity, 0);

  const subtotalPaise = cartItems.reduce(
    (acc, item) => acc + item.product.pricePaise * item.quantity,
    0
  );

  // Free delivery for testing mode (0 additional charges)
  const shippingPaise = 0;

  const totalAmountPaise = subtotalPaise + shippingPaise;

  const value = {
    cartItems,
    checkoutKey,
    totalItemsCount,
    subtotalPaise,
    shippingPaise,
    totalAmountPaise,
    addToCart,
    addKit,
    updateQuantity,
    removeFromCart,
    clearCart,
  };

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
};

export const useCart = () => {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
};

export default CartContext;
