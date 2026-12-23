import { cartQuote } from '../utils/flashSale';
import { mergeKit } from '../utils/kit';
import React, { createContext, useContext, useState, useEffect } from 'react';

const CartContext = createContext(null);

export const CartProvider = ({ children }) => {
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

  const refreshCart = catalog => setCartItems(items => cartQuote(items, catalog));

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
          const updated = [...prevItems];
          updated[existingIndex] = { ...updated[existingIndex], quantity: product.stock };
          return updated;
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

    return { success, message };
  };

  /**
   * Update quantity of an item in the cart
   */
  const updateQuantity = (productId, newQuantity) => {
    if (newQuantity <= 0) {
      removeFromCart(productId);
      return;
    }

    setCartItems((prevItems) =>
      prevItems.map((item) => {
        if (item.product._id === productId) {
          const clampedQty = Math.min(newQuantity, item.product.stock);
          return { ...item, quantity: clampedQty };
        }
        return item;
      })
    );
  };

  /**
   * Remove an item from the cart
   */
  const removeFromCart = (productId) => {
    setCartItems((prevItems) =>
      prevItems.filter((item) => item.product._id !== productId)
    );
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
    refreshCart,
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
