import { setPaymentDiscount } from './paymentFetch';
import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { fbTrack, generateEventId } from './fbPixel';
import { getSessionId } from './session';
import { getIdentity } from './identity';
import { trackExpStep } from './experiments';
import { checkoutDiscountCents, chooseCheckoutDiscount } from './checkoutDiscount';
import { bogoDiscount, bogoIsActive, BOGO_NO_STACK } from './promos';

const CartContext = createContext(null);
const STORAGE_KEY = 'veil-cart';
const LEGACY_DISCOUNT_STORAGE_KEY = 'veil-discount';

export function CartProvider({ children, automaticCheckoutDiscount = null }) {
  const [cart, setCart] = useState([]);
  const [open, setOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  // Applied discount code lives here (not in the cart drawer or checkout
  // page individually) so applying it in one place carries through to the
  // other — previously the cart drawer's "Apply" button had no handler at
  // all and the checkout page tracked its own separate, disconnected copy.
  // Keep shopper codes in memory only; the saved bag is independent.
  const [selectedDiscount, setSelectedDiscount] = useState(null);
  const [automaticRemoved, setAutomaticRemoved] = useState(false);
  const [bogoActive, setBogoActive] = useState(false);
  useEffect(() => {
    const refresh = () => setBogoActive(bogoIsActive());
    refresh();
    const timer = setInterval(refresh, 10_000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, []);
  const total = cart.reduce((s, i) => s + i.price * i.quantity, 0);
  const automatic = automaticRemoved ? null : automaticCheckoutDiscount;
  const bogo = bogoActive ? bogoDiscount(cart) : null;
  const appliedDiscount = bogo || chooseCheckoutDiscount(total, selectedDiscount, automatic);
  setPaymentDiscount(appliedDiscount);

  useEffect(() => {
    if (!cart.length) setAutomaticRemoved(false);
  }, [cart.length]);

  useEffect(() => {
    try { window.localStorage.removeItem(LEGACY_DISCOUNT_STORAGE_KEY); } catch {}
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) setCart(JSON.parse(saved));
    } catch (e) {
      // ignore malformed/inaccessible storage
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
    } catch (e) {
      // ignore storage write failures (e.g. private browsing quota)
    }
  }, [cart, hydrated]);

  // silent: the item is being placed in the cart by the site rather than by
  // the shopper — currently only the free Tassel, which the checkout pages
  // inject on arrival. A silent add skips the two things that only make
  // sense as a reaction to a real click:
  //   - opening the cart drawer. The checkout pages don't render the drawer,
  //     so opening it there looks like nothing happens; the flag stays set on
  //     the shared provider and the drawer then slides open by itself on the
  //     next page that does render it, showing a gift the shopper never added.
  //   - the AddToCart pixel/funnel event, which would otherwise fire once per
  //     checkout visit for a $0 item nobody chose, inflating add-to-cart
  //     counts against real ones.
  const add = useCallback((product, quantity = 1, { silent = false } = {}) => {
    setCart((prev) => {
      const found = prev.find((i) => i.id === product.id);
      if (found) return prev.map((i) => (i.id === product.id ? { ...i, quantity: i.quantity + quantity } : i));
      return [...prev, { ...product, quantity }];
    });
    if (silent) return;
    setOpen(true);

    const eventId = generateEventId();
    fbTrack('AddToCart', {
      content_ids: [product.id],
      content_name: product.name,
      content_type: 'product',
      value: product.price * quantity,
      currency: 'USD',
    }, eventId);
    trackExpStep('added');
    fetch('/api/track/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'addtocart',
        productName: product.name,
        eventId,
        contentId: product.id,
        value: product.price * quantity,
        url: window.location.href,
        sessionId: getSessionId(),
        ...getIdentity(),
      }),
      keepalive: true,
    }).catch(() => {});
  }, []);

  const remove = useCallback((id) => setCart((prev) => prev.filter((i) => i.id !== id)), []);

  const setQty = useCallback((id, quantity) => {
    setCart((prev) =>
      quantity <= 0 ? prev.filter((i) => i.id !== id) : prev.map((i) => (i.id === id ? { ...i, quantity } : i))
    );
  }, []);

  // A cleared cart (post-purchase) shouldn't leave a stale applied code
  // sitting around for the next shopping session.
  const clear = useCallback(() => {
    setCart([]);
    setSelectedDiscount(null);
    setAutomaticRemoved(false);
  }, []);

  const applyDiscount = useCallback(async (code, { checkout = false } = {}) => {
    const trimmed = (code || '').trim();
    if (!trimmed) return { valid: false };
    if (bogoDiscount(cart)) return { valid: false, blockedByBogo: true, message: BOGO_NO_STACK };
    try {
      const res = await fetch('/api/validate-discount', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: trimmed, checkout, cart: cart.map(i => ({ id: i.id, quantity: i.quantity })) }),
      });
      const data = await res.json();
      if (!data.valid) return data;
      const next = { code: data.code, type: data.type, value: data.value, fallback: data.fallback === true };
      const currentSavings = checkoutDiscountCents(total, appliedDiscount);
      const nextSavings = checkoutDiscountCents(total, next);
      const preferred = appliedDiscount && (((checkout || automatic) && currentSavings > nextSavings) ||
        next.fallback && currentSavings === nextSavings) ? appliedDiscount : null;
      if (preferred) return { ...data, retainedCode: preferred.code, retainedFallback: preferred.fallback === true,
        retainedEqual: currentSavings === nextSavings };
      setSelectedDiscount(next);
      return data;
    } catch {
      return { valid: false, error: true };
    }
  }, [automatic, appliedDiscount, total, cart]);

  const clearDiscount = useCallback(() => {
    setSelectedDiscount(null);
    setAutomaticRemoved(true);
  }, []);

  const count = cart.reduce((s, i) => s + i.quantity, 0);
  const codeDiscountAmount = checkoutDiscountCents(total, appliedDiscount) / 100;
  const discountedTotal = Math.max(total - codeDiscountAmount, 0);

  const value = {
    cart, open, setOpen, add, remove, setQty, clear, count, total, hydrated,
    appliedDiscount, selectedDiscount, bogoActive, applyDiscount, clearDiscount, codeDiscountAmount, discountedTotal,
  };
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
}
